// Quiet helpers: when telling the coordinator didn't help, whoever started that one hears of it, and at last the person, as a row in
// Needs you, the bell and herdr-ws-inbox, which goes by itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { open } from "../scripts/drive.mjs";
import { demo } from "../scripts/drive/demo.mjs";
import { quietRows } from "../mods/ws-switcher/quietfacts.js";
import { buildItems } from "../mods/ws-switcher/notif.js";
import { bellSections } from "../mods/ws-switcher/inboxfacts.js";
import { MIN, on } from "./quiet-world.mjs";

const INBOX = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-inbox", import.meta.url));
const rows = (w) => quietRows(fs.readFileSync(w.file, "utf8"), Date.now());
async function three(w, { top = {}, lead = {}, helper = {} } = {}) {
  const a = w.agent("t1", { name: "top", state: "idle", ...top }), b = w.agent("t2", { name: "lead", parent: "t1", state: "idle", ...lead }), c = w.agent("t3", { name: "review", parent: "t2", titles: ["Run the full suite"], ...helper });
  await w.look();
  return { a, b, c };
}

on("20 minutes after the message whoever started the coordinator gets one, saying who was told, and 20 later it's in Needs you", async (w) => {
  await three(w);
  await w.after(20); await w.after(19);
  assert.deepEqual(w.e.got.map((x) => x.to), ["t2"]);
  await w.after(1);
  assert.deepEqual(w.e.got.map((x) => x.to), ["t2", "t1"]);
  assert.match(w.e.got[1].text, /^Herdr: the helper review \(t3\) of lead \(t2\) has been quiet since .*, 40 minutes: .* lead \(t2\) was told at .*\d\d:\d\d\. Look: hc read --lines 60 t3\./);
  assert.deepEqual(rows(w), []);
  await w.after(19); assert.deepEqual(rows(w), []);
  await w.after(1);
  assert.deepEqual(rows(w).map((r) => [r.terminal, r.name, r.of, r.ofName]), [["t3", "review", "t2", "lead"]]);
  await w.after(30);
  assert.deepEqual([w.e.got.length, rows(w).length], [2, 1]);
  assert.match((await w.run("list")).stdout, /in Needs you/);
});

on("a coordinator in one long turn is passed by after 20 minutes too, and hears nothing late", async (w) => {
  const { b } = await three(w, { lead: { state: "working", msg: "Running make" } });
  const goes = () => { b.screen += "\n⏺ A step"; }; // else it's quiet itself
  goes(); await w.after(20); goes(); await w.after(20);
  assert.deepEqual(w.e.got.map((x) => x.to), ["t1"]);
  assert.match(w.e.got[0].text, /lead \(t2\) wasn't told: it was busy\./);
  w.says(b, "idle"); await w.after(1);
  assert.equal(w.e.got.length, 1);
});

on("why it didn't go in is said as it was: text in its line, or a line that can't be read", async (w) => {
  const { b } = await three(w);
  b.line = "wait, first"; await w.after(20); await w.after(20);
  assert.match(w.e.got[0].text, /lead \(t2\) wasn't told: there was text in its line\./);
  assert.deepEqual([w.e.got.length, b.line], [1, "wait, first"]);
});
on("a line that can't be read", async (w) => {
  await three(w, { lead: { app: "opencode" } });
  await w.after(20); await w.after(20);
  assert.match(w.e.got[0].text, /lead \(t2\) wasn't told: its line for messages can't be read\./);
});

on("an agent that a person started is no helper, also once the shell it was started from is closed; one whose coordinator ended while it asked is", async (w) => {
  Object.assign(w.agent("t1", { state: null }), { argv: ["zsh"], foreground: { pid: 1, name: "zsh", argv: ["-zsh"] } });
  w.agent("t2", { parent: "t1", name: "mine" }); w.agent("t3", { name: "lead", state: "idle" }); const c = w.agent("t4", { parent: "t3", name: "low", state: "blocked" });
  await w.look(); w.e.terminals.delete("t1"); w.e.terminals.delete("t3"); await w.after(1);
  assert.deepEqual(w.state().helpers, {});
  w.says(c, "working"); await w.after(1);
  assert.deepEqual(Object.values(w.state().helpers).map((h) => h.a), ["t4"]);
  await w.after(20);
  assert.deepEqual([rows(w).map((r) => [r.terminal, r.ofName]), w.e.got], [[["t4", "lead"]], []]);
});

on("one that asks the person gets nothing typed into its question: the next one up hears at once", async (w) => {
  const { b } = await three(w);
  w.later(20); w.says(b, "blocked"); await w.look();
  assert.deepEqual(w.e.got.map((x) => x.to), ["t1"]);
  assert.match(w.e.got[0].text, /lead \(t2\) wasn't told: it asks something\./);
});

on("one that has ended, is at its shell, or is gone is stepped over, also when it was told before; with nobody left it's in Needs you at once", async (w) => {
  const { a, b } = await three(w);
  w.later(20); w.ends(b); await w.look();
  assert.deepEqual(w.e.got.map((x) => x.to), ["t1"]);
  assert.match(w.e.got[0].text, /it has ended/);
  w.e.terminals.delete("t2"); await w.after(1); // the way up is remembered
  assert.deepEqual([w.e.got.length, rows(w)], [1, []]);
  w.e.terminals.delete(a.address); await w.after(1);
  assert.deepEqual([w.e.got.length, rows(w).map((r) => r.ofName)], [1, ["lead"]]);
});

on("one that was told and then asks something has its 20 minutes", async (w) => {
  const { b } = await three(w);
  await w.after(20); w.says(b, "blocked"); await w.after(5);
  assert.deepEqual(w.e.got.map((x) => x.to), ["t2"]);
  await w.after(15);
  assert.deepEqual(w.e.got.map((x) => x.to), ["t2", "t1"]);
});

on("the row goes when the helper does something, asks, ends, is expected, or the switch goes off", async (w) => {
  const { a, b, c } = await three(w);
  const up = async () => { w.ends(a); w.ends(b); await w.after(20); assert.equal(rows(w).length, 1); };
  await up(); c.screen += "\nOn"; await w.after(1); assert.deepEqual(rows(w), []);
  await up(); w.says(c, "blocked"); await w.after(1); assert.deepEqual(rows(w), []); w.says(c, "working"); await w.after(1);
  await up(); await w.run("expected", "t3", "--for", "2h"); assert.deepEqual(rows(w), []); await w.after(121); assert.equal(rows(w).length, 1);
  await up(); w.set({ "quiet-helpers": false }); await w.look(); assert.equal(fs.existsSync(w.file), false); w.set({}); await w.look();
  await up(); c.state = "finished"; await w.after(1); assert.deepEqual(rows(w), []);
  assert.deepEqual(w.e.got, []);
});

on("herdr-ws-inbox lists it with the blocked agents, in --json too", async (w) => {
  const { a, b, c } = await three(w), bin = `${w.h}/bin`;
  Object.assign(c, { cwd: `${w.h}/work/acme` }); w.ends(a); w.ends(b); await w.after(20);
  fs.mkdirSync(bin); fs.writeFileSync(`${bin}/hc`, `#!/bin/sh\necho '${JSON.stringify({ terminals: [{ address: "t3", state: "live", status: "working", agent: "claude-code", name: "review", parent: "t2", cwd: c.cwd, where: "Acme / x" }] })}'\n`, { mode: 0o755 });
  const run = (...args) => new Promise((r) => execFile(process.execPath, [INBOX, "--all", ...args], { env: { ...process.env, HOME: w.h, PATH: `${bin}:${process.env.PATH}` }, cwd: w.h }, (_e, out) => r(out)));
  const [item] = JSON.parse(await run("--json")).sections.blocked;
  assert.deepEqual([item.workspace, item.kind, item.name, item.status, item.terminal], ["acme", "agent", "review", "quiet", "t3"]);
  assert.match(item.summary, /^quiet since \d\d:\d\d, a helper of lead$/);
  assert.match(await run(), /\[acme\] review .*— quiet since \d\d:\d\d, a helper of lead/);
  w.set({ "quiet-helpers": false });
  assert.equal(JSON.parse(await run("--json")).sections.blocked.length, 0);
});

// ---------------------------------------------------------------- the row on the screens

const now = new Date("2026-12-28T10:00:00").getTime(), since = new Date("2026-12-28T09:12:00").getTime();
const agent = (address, status, more = {}) => ({ address, status, tab: "tb1", space: "sp1", space_name: "api", title: "", program: { name: "Claude Code", key: "claude-code" }, ...more });
const term = (address, status, parent = null) => ({ address, state: "live", status, parent, program: { name: "Claude Code", key: "claude-code" }, name: null, labels: {} });
const quiet = [{ terminal: "t3", made: 1, name: "review", since, at: now - 60e3, of: "t2", ofName: "lead" }];

test("the bell's row: the helper's name, since when, whose; a press opens it, and no answer is offered. One that asks since has only that row", () => {
  const list = (status, more = {}) => buildItems({ agents: [agent("t2", "idle")], terminals: [term("t2", "idle"), term("t3", status, "t2")], assigned: { sp1: "acme" }, defs: [{ id: "acme", name: "Acme" }], quiet, now, ...more });
  const [it] = list("working");
  assert.deepEqual([it.title, it.detail, it.group, it.ws, it.target, it.reply], ["review has gone quiet", "Quiet since 09:12 · A helper of lead", "needs", "acme", { kind: "agent", terminal: "t3" }, null]);
  const placed = (space) => list("working", { agents: [agent("t2", "idle"), agent("t3", "working", { space, space_name: space })], assigned: { sp1: "acme", sp2: "blog" }, defs: [{ id: "acme", name: "Acme" }, { id: "blog", name: "Blog" }] })[0];
  assert.deepEqual([placed("sp2").ws, placed("nowhere").ws], ["blog", "acme"], "its own workspace, else its coordinator's");
  assert.deepEqual(list("blocked").map((x) => x.id), ["sub:t3:blocked"]);
  assert.deepEqual(list("working", { terminals: [term("t2", "idle")] }), [], "ended");
  assert.deepEqual(list("working", { store: { dismissed: { [it.id]: now } } }), [], "put away");
  assert.equal(list("working", { store: { dismissed: { [it.id]: now } }, quiet: [{ ...quiet[0], since: since + MIN }] }).length, 1, "another time");
  assert.equal(bellSections([it]).blocked[0].summary, "quiet since 09:12, a helper of lead");
});
test("rows of a file that nobody has written for five minutes say nothing", () => {
  const text = JSON.stringify({ at: now, helpers: { "t3@1": { a: "t3", name: "review", up: [], row: now, since } } });
  assert.deepEqual([quietRows(text, now + 4 * MIN).length, quietRows(text, now + 6 * MIN).length, quietRows("{ no", now).length], [1, 0, 0]);
});

const FILE = "~/.herdr/runner/quiet.json", row = (r) => JSON.stringify({ at: now, helpers: { "t30@1": { a: "t30", name: "review", up: [{ a: "t2", c: 1, name: "lead" }], since, row: r } } });
// The coordinator is the demo's agent in Acme.
const state = () => ({ keep: true, now, files: { [FILE]: row(now - 60e3) }, terminals: [...demo(now).terminals, term("t30", "working", "t1")] });
test("in Needs you a press opens the helper, and Not now puts the row away", async () => {
  const s = await open("ws-inbox", { state: state() });
  await s.wait(3000);
  assert.ok(s.has("review has gone quiet") && s.has("Quiet since 09:12 · A helper of lead"), s.text);
  const id = s.controls.find((c) => /review has gone quiet/.test(c.words ?? c.text ?? ""))?.id;
  assert.ok(id, JSON.stringify(s.controls.slice(0, 12)));
  await s.right(id);
  assert.ok(s.has("Shows again when it goes quiet another time"), s.text);
  await s.press("inbox-away-later");
  assert.ok(!s.has("review has gone quiet"));
  const t = await open("ws-inbox", { state: state() });
  await t.wait(3000);
  await t.press(id);
  assert.equal(t.asked("run", /agent\.focus.*t30/).length, 1, JSON.stringify(t.asked()));
});
test("the bell lists it", async () => {
  const s = await open("ws-notifications", { state: state() });
  await s.wait(3000);
  assert.ok(s.has("review has gone quiet") && s.has("Quiet since 09:12 · A helper of lead"), s.text);
});
test("the switcher reads the rows from the file, counts them, and drops them when they go", async () => {
  const s = await open("ws-switcher", { state: state() });
  await s.wait(5000);
  const needs = s.shared("workspaces.notifications.badge").needs;
  assert.equal(s.shared("workspaces.quiet").length, 1);
  s.host.files.write(s.host.full(FILE), row(null)); await s.wait(3000);
  assert.deepEqual([s.shared("workspaces.quiet"), s.shared("workspaces.notifications.badge").needs], [[], needs - 1]);
});
