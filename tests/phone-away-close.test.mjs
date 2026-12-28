// An agent's question and a run closed from a phone: the bell's own close, which holds with Herdr closed, is taken into the
// bell's log by the window, is counted by herdr-ws-inbox, and ends when the agent asks again.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { demo, fill, phone, put, logLines, until, wait, P } from "./phone-away-world.mjs";
import { open } from "../scripts/drive.mjs";
import { AwayCalls } from "../mods/ws-switcher/phone/away.js";
import { didView } from "../mods/ws-settings/phonelists.js";
import { Did } from "../mods/ws-switcher/phone/did.js";
import { buildItems, emptyStore, parseStore, pruneStore, mergeStore, forgetEpisodes, dismissItem, takeCloses, stillAsked } from "../mods/ws-switcher/notif.js";
import { AlertItems } from "../mods/ws-switcher/phone/alertitems.js";

const INBOX = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-inbox", import.meta.url));
const agentsOf = (n) => n.waits.filter((w) => w.kind === "agent").map((w) => w.id);
// The window's bell with one agent that asks in its tab (or a run's row).
const rows = (store, { status = "blocked", runs = [], agents = null } = {}) => buildItems({ agents: agents ?? [{ address: "t1", status, tab: "acme-tab1", space: "s", program: { name: "Claude Code" } }], runs, defs: [{ id: "acme" }], assigned: { s: "acme" }, store, features: {} }).map((x) => x.id);

async function setup(t) {
  const d = demo();
  fill(d);
  const p = await phone(d, { engine: true });
  t.after(p.close);
  await p.ready();
  const agent = (labels = {}, parent = null) => p.e.add({ cwd: `${d.h}/work/acme`, argv: ["claude"], labels: { "herdr.space": "s-acme", ...labels }, parent });
  return { d, p, agent };
}

describe("an agent or a run closed from a phone", { skip: process.platform === "win32" }, () => {
  test("goes from the phone as the bell's close, isn't under Hidden, and is there again when it asks again", async (t) => {
    const { d, p, agent } = await setup(t);
    const a = agent({ "herdr.tab": "acme-tab1" });
    p.e.says(a, "blocked", "Which one?");
    const row = await until(async () => (await p.needs()).waits.find((w) => w.kind === "agent"));
    assert.deepEqual(row.how, ["later"]);
    assert.deepEqual(await p.ask("needs_put", { ws: "acme", key: row.key, was: "0000000000000000", how: "later" }), { is: "changed" });
    assert.deepEqual(await p.ask("needs_put", { ws: "acme", key: row.key, was: row.was, how: "archive" }), { error: "failed" });
    assert.deepEqual(await p.ask("needs_put", { ws: "acme", key: row.key, was: row.was, how: "later" }), { is: "in" });
    const line = logLines(d).at(-1);
    assert.deepEqual([line.act, line.ws, line.key], ["dismiss", "acme", `agent:${a.address}:acme-tab1:blocked`]);
    const n = await p.needs();
    assert.deepEqual([agentsOf(n), n.away.n], [[], 0]);
    assert.deepEqual((await p.ask("needs_hidden")).things, []);
    assert.deepEqual(await p.ask("needs_put", { ws: "acme", key: row.key, was: row.was, how: "later" }), { is: "gone" });
    await wait(50);
    p.e.says(a, "working");
    await wait(50);
    p.e.says(a, "blocked", "And now?");
    await until(async () => agentsOf(await p.needs()).includes(a.address));
  });

  test("a helper without a pane is closed by the bell's key for one", async (t) => {
    const { d, p, agent } = await setup(t);
    const parent = agent({ "herdr.tab": "acme-tab1" }), helper = agent({}, parent.address);
    p.e.says(helper, "error", "Gave up");
    const row = await until(async () => (await p.needs()).waits.find((w) => w.id === helper.address));
    assert.deepEqual(await p.ask("needs_put", { ws: "acme", key: row.key, was: row.was, how: "later" }), { is: "in" });
    assert.equal(logLines(d).at(-1).key, `sub:${helper.address}:error`);
    assert.deepEqual(agentsOf(await p.needs()), []);
  });

  test("a failed run goes, and a run's agent goes with the run's own row in the window", async (t) => {
    const { d, p, agent } = await setup(t);
    const a = agent({ "herdr.tab": "acme-tab1" });
    p.e.says(a, "blocked", "?");
    await until(async () => agentsOf(await p.needs()).includes(a.address));
    const state = JSON.parse(fs.readFileSync(`${d.h}/.herdr/runner/state.json`, "utf8"));
    state.runs.push({ id: "r9", ws: "acme", name: "nightly", status: "failed", check: true, at: Date.now(), what: "exit 1" });
    state.runs.push({ id: "r8", ws: "acme", name: "tidy", status: "started", terminal: a.address, at: Date.now(), kind: "claude" });
    put(`${d.h}/.herdr/runner/state.json`, state);
    const run = await until(async () => (await p.needs()).rest.runs.find((r) => r.title.startsWith("nightly")));
    assert.deepEqual(run.how, ["later"]);
    assert.deepEqual(await p.ask("needs_put", { ws: "acme", key: run.key, was: run.was, how: "later" }), { is: "in" });
    assert.deepEqual(await p.ask("needs_put", { ws: "acme", key: run.key, was: run.was, how: "later" }), { is: "gone" });
    const row = (await p.needs()).waits.find((w) => w.id === a.address);
    assert.deepEqual(await p.ask("needs_put", { ws: "acme", key: row.key, was: row.was, how: "later" }), { is: "in" });
    assert.deepEqual(logLines(d).map((l) => l.key).sort(), [`agent:${a.address}:acme-tab1:blocked`, "run:r8:needs", "run:r9"]);
    const n = await p.needs();
    assert.deepEqual([n.rest.runs.map((r) => r.title), agentsOf(n)], [[], []]);
  });

  test("the window takes each close once into the bell's log, which forgets it as one of its own", () => {
    const at = Date.now(), key = "agent:t1:acme-tab1:blocked", now = { since: at - 1000, turn: 3 };
    const facts = { terminal: () => now }, state = P.withLines(P.emptyState(), [P.closeLine({ ws: "acme", key, ...now }, at)]);
    assert.deepEqual(P.closes(state, at), { [key]: { at, since: at - 1000, turn: 3 } });
    let store = takeCloses(emptyStore(), P.closes(state, at), facts);
    assert.deepEqual(rows(store), []);
    assert.equal(takeCloses(store, P.closes(state, at), facts), store, "taken");
    // It outlives the file, the merge of two windows and a week like any other mark.
    assert.deepEqual(parseStore(JSON.stringify(store)).heard, store.heard);
    assert.deepEqual(mergeStore(store, emptyStore()).heard, store.heard);
    assert.deepEqual(pruneStore(store, at + 8 * 86400e3).heard, undefined);
    // The agent goes on: the bell forgets the mark, and the old line doesn't bring the close back.
    store = forgetEpisodes(store, [{ address: "t1", status: "working", tab: "acme-tab1" }]);
    assert.deepEqual(rows(store), [key]);
    assert.deepEqual(rows(takeCloses(store, P.closes(state, at), facts)), [key]);
    // A new close of it is a new one. One older than a week isn't taken.
    const again = P.withLines(state, [P.closeLine({ ws: "acme", key, ...now }, at + 1000)]);
    assert.deepEqual(rows(takeCloses(store, P.closes(again, at + 1000), facts)), []);
    assert.deepEqual(P.closes(state, at + 8 * 86400e3), {});
    // Pressed in the bell since the phone did: the later press stays, whatever is asked.
    const pressed = dismissItem(takeCloses(emptyStore(), P.closes(state, at), facts), key, at + 500);
    assert.equal(takeCloses(pressed, P.closes(state, at), { terminal: () => ({ since: at + 100, turn: 4 }) }), pressed);
    // Nothing listed yet: nothing to tell by, and nothing to hide.
    assert.equal(takeCloses(store, P.closes(again, at), { terminal: () => null }), store);
    assert.equal(P.parseLog(`${P.closeLine({ ws: "acme", key: "x" })}\n{"act":"later-act","ws":"a","at":1}\n`).broken, false);
  });

  test("which question is still asked: by its time where that's said, else by the agent's turns, else it shows", () => {
    const at = 5000, c = { at, since: 4000, turn: 3 };
    assert.equal(stillAsked(c, { since: 4000, turn: 3 }), true);
    assert.equal(stillAsked(c, { since: 6000, turn: 3 }), false, "asked again within the same turn");
    assert.equal(stillAsked(c, { since: null, turn: 3 }), true);
    assert.equal(stillAsked(c, { since: null, turn: 4 }), false);
    assert.equal(stillAsked(c, { since: undefined }), false, "nothing tells: it shows");
    // A line without the question's time: one that began before the press is the one.
    assert.equal(stillAsked({ at }, { since: 4000 }), true);
    assert.equal(stillAsked({ at }, { since: 6000 }), false);
  });

  test("closed, then asked anew with Herdr closed: the bell, Needs you, herdr-ws-inbox, the phone and the alerts all show it, and all leave it out before", async (t) => {
    const { d, p, agent } = await setup(t);
    const a = agent({ "herdr.tab": "acme-tab1" }), helper = agent({}, a.address), ran = agent({ "herdr.tab": "acme-tab1" });
    const state = JSON.parse(fs.readFileSync(`${d.h}/.herdr/runner/state.json`, "utf8"));
    state.runs.push({ id: "r8", ws: "acme", name: "tidy", status: "started", terminal: ran.address, at: Date.now(), kind: "claude" });
    put(`${d.h}/.herdr/runner/state.json`, state);
    const all = [a, helper, ran];
    const asks = async (msg) => {
      await wait(30);
      for (const x of all) { p.e.says(x, "working"); p.e.says(x, "blocked", msg); }
      await until(() => all.every((x) => p.m.reads.sessions.by.get("acme")?.find((r) => r.id === x.address)?.since === x.status_ms));
    };
    await asks("Which one?");
    await until(async () => (await p.needs()).waits.filter((w) => w.kind === "agent").length === 3);
    for (const x of all) {
      const row = (await p.needs()).waits.find((w) => w.id === x.address);
      assert.deepEqual(await p.ask("needs_put", { ws: "acme", key: row.key, was: row.was, how: "later" }), { is: "in" });
    }

    // The same facts as each of them hears them.
    const file = `${d.h}/.herdr/notifications.json`, log = () => fs.readFileSync(`${d.h}/${P.LOG_FILE}`, "utf8");
    const paned = () => [a, ran].map((x) => ({ address: x.address, status: x.status.state, tab: "acme-tab1", space: "s-acme", program: { name: "Claude Code", key: "claude" } }));
    const core = () => all.map((x) => ({ address: x.address, state: "live", status: x.status.state, status_ms: x.status_ms, turn: x.turn, parent: x.parent, labels: {}, cwd: x.cwd, program: { name: "Claude Code", key: "claude" } }));
    const hc = `${d.h}/bin/hc`;
    put(hc, `#!/bin/sh\nif [ "$1" = get ]; then cat "${d.h}/hc-$2.json"; else cat "${d.h}/hc.json"; fi\n`);
    fs.chmodSync(hc, 0o755);
    const inbox = () => {
      put(`${d.h}/hc.json`, { terminals: all.map((x) => ({ address: x.address, agent: "claude", cwd: x.cwd, state: "live", status: x.status.state, turn: x.turn, ...(x.parent ? { parent: x.parent } : { where: "acme / 1" }) })) });
      for (const x of core()) put(`${d.h}/hc-${x.address}.json`, x);
      const out = spawnSync(process.execPath, [INBOX, "--all", "--json"], { encoding: "utf8", cwd: d.h, env: { HOME: d.h, PATH: `${d.h}/bin:${process.env.PATH}`, HERDR_APP_HOME: `${d.h}/app` } });
      return JSON.parse(out.stdout).sections.blocked.length;
    };
    // The window's own code, just started: what it took into its log, and the bell's and Needs you's rows from that.
    const bell = async (kept) => {
      const s = await open("ws-switcher", { state: { keep: true, now: Date.now(), agents: paned(), terminals: core(), shared: { "workspaces.automation.runs": state.runs }, files: { "~/.herdr/needs-you.jsonl": log(), ...(kept && { "~/.herdr/notifications.json": kept }) } } });
      for (let i = 0; i < 6; i++) await s.wait(1000);
      const store = s.shared("workspaces.notifications.store");
      const rows = buildItems({ agents: paned(), terminals: core(), runs: state.runs, defs: [{ id: "acme" }], assigned: { "s-acme": "acme" }, store, features: {} });
      return { n: rows.filter((x) => /^(agent|sub|run):/.test(x.id) && all.some((y) => x.id.includes(y.address) || x.id === "run:r8:needs")).length, store: JSON.stringify(store) };
    };
    const items = new AlertItems({ reads: p.m.reads });
    const everyone = async (kept) => {
      const n = await p.needs(), rung = items.items(p.m.reads.gate.look().on, Date.now()).items.filter((x) => x.kind === "asks" || x.kind === "runs");
      const window = await bell(kept);
      return { phone: n.waits.filter((w) => w.kind === "agent").length, runs: n.rest.runs.length, alerts: rung.filter((x) => x.kind === "asks").length, inbox: inbox(), bell: window.n, store: window.store };
    };
    const { store: kept, ...before } = await everyone(null);
    assert.deepEqual(before, { phone: 0, runs: 0, alerts: 0, inbox: 0, bell: 0 });
    assert.equal(Object.keys(JSON.parse(kept).heard).length, 4, "three agents' questions and the run's");

    // Each asks again, within the same turn (only the time tells), while no window is open: a window that never heard of the close, and one that had taken it.
    await asks("And now?");
    for (const [what, had] of [["never taken", null], ["taken before Herdr closed", kept]]) {
      if (had) put(file, had); else fs.rmSync(file, { force: true });
      const { store, ...now } = await everyone(had);
      assert.deepEqual(now, { phone: 3, runs: 0, alerts: 3, inbox: 3, bell: 3 }, what);
      assert.deepEqual(Object.keys(JSON.parse(store).dismissed), [], what);
    }
  });

  // The switcher's own code, in the driver: nothing is drawn or run for real.
  test("an open window takes a phone's close within seconds: the bell's number, its log, and again when the agent asks again", async () => {
    const at = new Date("2026-12-28T10:00:00").getTime(), LOG = "~/.herdr/needs-you.jsonl", FILE = "~/.herdr/notifications.json", key = "agent:t1:tab1:blocked";
    const asks = (status) => [{ address: "t1", status, tab: "tab1", space: "s1", program: { name: "Claude Code", key: "claude" } }];
    const core = (status, since) => [{ address: "t1", state: "live", status, status_ms: since, turn: 1, labels: {} }];
    const s = await open("ws-switcher", { state: { keep: true, now: at, agents: asks("blocked"), terminals: core("blocked", at - 1000), files: { [LOG]: "" } } });
    const needs = () => s.shared("workspaces.notifications.badge").needs, wait = async () => { for (let i = 0; i < 6; i++) await s.wait(1000); };
    await wait();
    const before = needs();
    s.host.files.write(s.host.full(LOG), `${P.closeLine({ ws: "acme", key, since: at - 1000, turn: 1 }, at + 6000)}\n`);
    await wait();
    assert.equal(needs(), before - 1);
    const store = () => JSON.parse(s.file(FILE));
    assert.deepEqual([store().dismissed[key], store().heard[key]], [at + 6000, at + 6000]);
    s.host.state.agents = asks("working");
    await wait();
    assert.equal(store().dismissed[key], undefined, "forgotten, as a close of the bell's own");
    s.host.state.agents = asks("blocked");
    await wait();
    assert.equal(needs(), before);
  });

  // One tab with two agents (t1 asks, t2 goes on): what t2 does changes the tab, not t1's question.
  const AT = new Date("2026-12-28T10:00:00").getTime(), FILE = "~/.herdr/notifications.json", KEY = "agent:t1:tab1:blocked", claude = { name: "Claude Code", key: "claude" };
  async function split({ log = "", kept = null, since = AT - 7200e3 } = {}) {
    const term = (address, more) => ({ address, state: "live", labels: {}, program: claude, turn: 3, ...more });
    const s = await open("ws-switcher", { state: { keep: true, now: AT, files: { "~/.herdr/needs-you.jsonl": log, ...(kept && { [FILE]: JSON.stringify(kept) }) },
      spaces: [{ id: "s1", name: "acme", tabs: [{ id: "tab1", name: "Tab 1", changed_at: AT - 600e3 }] }],
      agents: [{ address: "t1", status: "blocked", tab: "tab1", space: "s1", program: claude }, { address: "t2", status: "idle", tab: "tab1", space: "s1", program: claude }],
      terminals: [term("t1", { status: "blocked", status_ms: since }), term("t2", { status: "idle", status_ms: AT - 600e3 })] } });
    for (let i = 0; i < 12; i++) await s.wait(500);
    return { needs: s.shared("workspaces.notifications.badge").needs, store: JSON.parse(s.file(FILE) ?? "{}") };
  }

  test("a phone's close stands whatever else happens in the agent's tab, until that agent asks again", async () => {
    const since = AT - 7200e3, closed = AT - 3600e3, log = `${P.closeLine({ ws: "acme", key: KEY, since, turn: 3 }, closed)}\n`;
    const marks = { read: {}, dismissed: { [KEY]: closed }, events: [], heard: { [KEY]: closed } };
    for (const [what, kept] of [["taken by this window", null], ["taken before the window was opened", marks]]) {
      const w = await split({ log, kept });
      assert.deepEqual([w.needs, w.store.dismissed?.[KEY]], [0, closed], what);
    }
    const anew = await split({ log, kept: marks, since: AT - 300e3 });
    assert.deepEqual([anew.needs, anew.store.dismissed?.[KEY]], [1, undefined]);
    // A close pressed in the bell goes by the tab, as before.
    const pressed = await split({ kept: { read: {}, dismissed: { [KEY]: closed }, events: [] } });
    assert.deepEqual([pressed.needs, pressed.store.dismissed?.[KEY]], [1, undefined]);
    const later = await split({ log, kept: { ...marks, dismissed: { [KEY]: closed + 60e3 } } });
    assert.deepEqual([later.needs, later.store.dismissed?.[KEY]], [1, undefined], "pressed in the bell since the phone did");
  });

  test("a window that doesn't lead drops a taken close too when its question is asked anew", async () => {
    const closed = AT - 3600e3, asked = AT - 1800e3, keys = ["sub:t2:blocked", "run:r8:needs"], marks = Object.fromEntries(keys.map((k) => [k, closed]));
    const log = keys.map((key) => `${P.closeLine({ ws: "acme", key, since: AT - 4000e3, turn: 3 }, closed)}\n`).join("");
    const term = (address, more) => ({ address, state: "live", status: "blocked", status_ms: asked, turn: 5, labels: {}, program: claude, ...more });
    const agents = [{ address: "t3", status: "blocked", tab: "tab2", space: "s1", program: claude }], terminals = [term("t2", { parent: "t1" }), term("t3")];
    const runs = [{ id: "r8", ws: "acme", name: "tidy", status: "started", terminal: "t3", tab: "tab2", at: AT - 7200e3, kind: "claude" }];
    const s = await open("ws-switcher", { state: { keep: true, now: AT, agents, terminals, files: { "~/.herdr/needs-you.jsonl": log, [FILE]: JSON.stringify({ read: {}, dismissed: marks, events: [], heard: marks }) }, shared: { "workspaces.automation.runs": runs } } });
    // It read the log before the leading window dropped the old marks, and merging never removes one of its own.
    const n = s.main.inst.notif;
    n.role = () => ({ lead: false, multi: true });
    n.store = { read: {}, dismissed: { ...marks }, events: [], heard: { ...marks } };
    for (let i = 0; i < 12; i++) await s.wait(500);
    const rows = buildItems({ agents, terminals, runs, defs: [{ id: "acme" }], assigned: { s1: "acme" }, store: s.shared("workspaces.notifications.store"), features: {} }).map((x) => x.id);
    assert.deepEqual(keys.filter((k) => !rows.includes(k)), []);
  });

  test("herdr-ws-inbox leaves it out, until the agent asks again, within the same turn too", () => {
    const d = demo(), hc = `${d.h}/bin/hc`, at = Date.now();
    const agent = (turn, since) => {
      const one = { address: "t1", agent: "claude", cwd: `${d.h}/work/acme`, state: "live", status: "blocked", where: "acme / 1", turn };
      put(`${d.h}/hc.json`, { terminals: [one] });
      if (since) put(`${d.h}/get.json`, { ...one, status_ms: since }); else fs.rmSync(`${d.h}/get.json`, { force: true });
    };
    put(hc, `#!/bin/sh\nif [ "$1" = get ]; then cat "${d.h}/get.json"; else cat "${d.h}/hc.json"; fi\n`);
    fs.chmodSync(hc, 0o755);
    agent(3, at - 1000);
    const run = () => spawnSync(process.execPath, [INBOX, "--all"], { encoding: "utf8", cwd: d.h, env: { HOME: d.h, PATH: `${d.h}/bin:${process.env.PATH}`, HERDR_APP_HOME: `${d.h}/app` } }).stdout;
    assert.match(run(), /Claude Code.*needs you/);
    put(`${d.h}/${P.LOG_FILE}`, `${P.closeLine({ ws: "acme", key: "agent:t1:acme-tab1:blocked", since: at - 1000, turn: 3 }, at)}\n`);
    assert.doesNotMatch(run(), /needs you \(|Claude Code/);
    agent(3, at + 1000);
    assert.match(run(), /Claude Code.*needs you/);
    // A core that says no time: the turns tell.
    agent(3);
    assert.doesNotMatch(run(), /Claude Code/);
    agent(4);
    assert.match(run(), /Claude Code.*needs you/);
  });

  test("what phones did says what was put away and brought back", async (t) => {
    const d = demo();
    fill(d);
    const p = await phone(d);
    t.after(p.close);
    await p.ready();
    const did = new Did({ file: `${p.m.dir}/did.json`, homes: p.m.reads.homes });
    for (const call of ["needs_hidden", "needs_put", "needs_back"]) p.m.reads.gate.by.delete(call); // the world's own, which only counts
        new AwayCalls({ reads: p.m.reads, did: (x) => did.away(x) });
    const [row] = (await p.needs()).waits;
    await p.ask("needs_put", { ws: row.ws, key: row.key, was: row.was, how: "later" });
    await p.ask("needs_back", { ws: row.ws, key: row.key });
    await p.ask("needs_put", { ws: "acme", all: true, how: "archive", was: "" });
    const list = JSON.parse(fs.readFileSync(`${p.m.dir}/did.json`, "utf8")).list;
    assert.deepEqual(list.map((e) => [e.what, e.how ?? null, e.on, e.all ?? false, e.place]), [["put_away", "archive", "", true, "Acme"], ["brought_back", null, row.title, false, "Acme"], ["put_away", "later", row.title, false, "Acme"]]);
    assert.deepEqual(didView(list, { now: Date.now() }).days.flatMap((day) => day.rows.map((r) => r.what)), ["Archived a workspace's items", `Brought back “${row.title}”`, `Put away “${row.title}” for now`]);
  });
});
