// A phone renames a session (phone/rename.js): the name stands on every phone at once, also with no window, and the window
// puts it on the tab or pane that Rename there names. namefacts.js says which name counts.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ANN, BEN, StandIn, home, mac, number, until, wait } from "./phone-start-world.mjs";
import { asked, cleaned, givenOf, lengthOf, renames, LONGEST } from "../mods/ws-switcher/phone/namefacts.js";
import { Renaming } from "../mods/ws-switcher/phone/rename.js";
import { AlertItems } from "../mods/ws-switcher/phone/alertitems.js";
import { Lives } from "../mods/ws-switcher/phone/live.js";
import { record } from "../mods/ws-switcher/phone/sessions.js";
import { Wire } from "../mods/ws-switcher/phone/wire.js";
import { open } from "../scripts/drive.mjs";

const AT = "0123456789abcdef", OLDER = "fedcba9876543210";
const named = (name, at = AT, more = {}) => ({ "ws.name": name, "ws.name.at": at, ...more });
const off = (what) => named("", AT, { "ws.name.off": what });

test("the name that counts: asked, then what stands on the pane or the tab, or in the bottom panel", () => {
  const inn = (name, more) => named(name, AT, { "ws.name.in": AT, ...more });
  const rows = [
    ["never named", {}, { pane: "server", tab: "Login", panes: 2 }, null],
    ["asked", named("Login"), { tab: "old", panes: 1 }, "Login"],
    ["asked again after one was in", named("Docs", AT, { "ws.name.in": OLDER }), { tab: "Login", panes: 1 }, "Docs"],
    ["asked to take it away: the tab's is going", off("tab"), { tab: "Login", panes: 1 }, null],
    ["asked to take it away after a split: the tab's is going", off("tab"), { tab: "Login", panes: 2 }, null],
    ["asked to take a pane's away: the tab's counts at once", off("pane"), { pane: "Login", tab: "Docs", panes: 2 }, "Docs"],
    ["the pane's going, and the window has removed it", off("pane"), { tab: "Docs", panes: 2 }, "Docs"],
    ["the tab's going: a pane's own name stays", off("tab"), { pane: "server", tab: "Docs", panes: 2 }, "server"],
    ["both going", off("both"), { pane: "Login", tab: "Docs", panes: 2 }, null],
    ["asked to take it away, and nothing says whose: nothing goes", named(""), { tab: "Docs", panes: 1 }, "Docs"],
    ["asked to take it away without a pane", named(""), {}, null],
    ["in, the tab's only pane", inn("Login"), { tab: "Login", panes: 1 }, "Login"],
    ["renamed on the Mac, the tab", inn("Login"), { tab: "Signup", panes: 1 }, "Signup"],
    ["renamed on the Mac, the pane", inn("Login"), { pane: "server", tab: "Login", panes: 2 }, "server"],
    ["emptied on the Mac, the tab", inn("Login"), { tab: null, panes: 1 }, null],
    ["split after it was named: the tab's still", inn("Login"), { pane: "", tab: "Login", panes: 2 }, "Login"],
    ["the tab renamed on the Mac after the split", inn("Login"), { tab: "Signup", panes: 2 }, "Signup"],
    ["its pane's name taken away: the tab's", inn("Login"), { pane: null, tab: "Web", panes: 3 }, "Web"],
    ["two named in one tab: the one with a pane name", inn("Login"), { pane: "Login", tab: "Docs", panes: 2 }, "Login"],
    ["two named in one tab: the one without", inn("Reader"), { pane: null, tab: "Docs", panes: 2 }, "Docs"],
    ["neither a pane's name nor a tab's", inn("Login"), { pane: null, tab: null, panes: 2 }, null],
    ["taken away, in, and the Mac named the tab since", inn(""), { tab: "Docs", panes: 1 }, "Docs"],
    ["taken away, in: what the pane's tab is called, as on the Mac", inn(""), { tab: "Docs", panes: 2 }, "Docs"],
    ["taken away, in, nothing named", inn(""), { tab: null, panes: 2 }, null],
    ["taken away in the bottom panel", inn("", { "ws.drawer": "acme" }), {}, null],
    ["panel", inn("Logs", { "ws.drawer": "acme", "ws.drawer.name": "Logs" }), {}, "Logs"],
    ["panel, renamed on the Mac", inn("Logs", { "ws.drawer": "acme", "ws.drawer.name": "Tail" }), {}, "Tail"],
    ["panel, emptied on the Mac", inn("Logs", { "ws.drawer": "acme" }), {}, null],
    ["a helper without a pane", named("Reader"), {}, "Reader"],
    ["one without a pane, after its ack", inn("Reader"), {}, "Reader"],
    ["a number that isn't one", { "ws.name": "Login", "ws.name.at": "7" }, { panes: 0 }, null],
  ];
  for (const [what, labels, seat, name] of rows) assert.equal(givenOf(labels, seat), name, what);
});

test("what was typed, cleaned: one line of what can be seen, and everything a shell would read stays", () => {
  const rows = [["Login", "Login"], ["  Login  page ", "Login page"], ["\"Fix\" the 'login'", "\"Fix\" the 'login'"], ["$(rm -rf x) `y` $HOME", "$(rm -rf x) `y` $HOME"],
    ["a\nb", "a b"], ["a\r\nb", "a b"], ["a\tb", "a b"], ["a\u2028b", "a b"], ["a\u00a0b", "a b"], ["👩‍👩‍👧 family", "👩‍👩‍👧 family"], ["❤️ heart", "❤️ heart"],
    ["\u202Eabc", "abc"], ["\u200B", ""], ["\u200D", ""], ["a\u200B\u200Bb", "ab"], ["می‌خواهم", "می‌خواهم"], ["a \u200B b", "a b"], ["a \u200D b", "a b"], ["a\u200d", "a"],
    ["", ""], ["   \n ", ""], ["x\u0000y\u001b[31m", "xy[31m"], ["\uFEFFname", "name"], ["a\uFEFFb", "ab"], ["a\ud800b", "ab"], ["=a=b", "=a=b"], ["-n", "-n"]];
  for (const [typed, out] of rows) assert.equal(cleaned(typed), out, JSON.stringify(typed));
  assert.equal(lengthOf("🌵".repeat(80)), LONGEST);
  assert.equal(lengthOf("x".repeat(81)) > LONGEST, true);
});

test("a label any program wrote is cleaned and cut again", () => {
  assert.deepEqual(asked(named(`a\n${"x".repeat(200)}`)), { at: AT, name: `a ${"x".repeat(78)}` });
  assert.equal(lengthOf(asked(named("🌵".repeat(100))).name), LONGEST);
  assert.equal(asked(named("Login", AT, { "ws.name.in": AT })), null);
  assert.equal(asked(named("Login", "../x")), null);
  assert.equal(givenOf(named("x".repeat(200)), {}), "x".repeat(80));
});

// --- the call, against the stand-in engine ---

// how: what it does with a label: "ok", "cut" (it's on, and the connection breaks), "lost" (it breaks, nothing is on),
// "refuse", "deaf" (it answers, and nothing is told).
class Engine extends StandIn {
  how = "ok";
  labelled = [];
  call(c, m) {
    if (m.method !== "terminal.label") return super.call(c, m);
    const { terminal, labels } = m.params, t = this.terminals.get(terminal);
    this.calls.push([m.method, terminal]);
    this.labelled.push({ terminal, labels });
    if (this.how === "lost") return c.s.destroy();
    if (this.how === "refuse" || !t) return c.send({ jsonrpc: "2.0", id: m.id, error: { message: "no", data: { kind: t ? "invalid_params" : "not_found" } } });
    for (const [k, v] of Object.entries(labels)) if (v === "") delete t.labels[k]; else t.labels[k] = v;
    if (this.how === "cut") return c.s.destroy();
    if (this.how !== "deaf") this.tell("labels", t.address, { labels: { ...t.labels } });
    c.send({ jsonrpc: "2.0", id: m.id, result: t });
  }
}

// What happens between the engine's answer about the session and the label.
const hooks = new Map(), { call } = Wire.prototype;
Wire.prototype.call = async function (method, ...a) { const r = await call.call(this, method, ...a); if (method === "terminal.get") hooks.get(this.path)?.got?.(); return r; };

const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
async function world(o = {}) {
  const h = home(), sock = `${h}/e.sock`, e = await new Engine(sock).open(), m = mac(h, o), l = m.line(), told = [];
  const fits = { look() {}, stop() {}, off() {}, has: () => false, release: async () => {} }, refuses = (id) => m.shut.get(id) ?? null;
  const lives = new Lives({ gate: m.reads.gate, socket: () => sock, refuses, typing: () => ({ ok: true }), colorsFile: `${h}/colors.json`, fits, chat: m.reads.chatlive, did: (x) => told.push(x) });
  m.reads.chatlive.lives = lives;
  new Renaming({ reads: m.reads, lives, refuses, socket: () => sock, log: (...a) => m.logs.push(a.join(" ")) });
  const w = {
    h, e, m, l, told, hook: {},
    off: (...ids) => fs.writeFileSync(`${h}/off.json`, JSON.stringify(ids)),
    // An agent in a workspace's bottom panel; with { panel: false } one in a tab, in the space sp1.
    async add({ ws = "acme", panel = true, shell = false, ...p } = {}) {
      const t = e.add({ cwd: `${h}/work/${ws}`, argv: ["x"], labels: panel ? { "ws.drawer": ws } : { "herdr.space": `sp-${ws}`, "herdr.tab": "tb1" }, ...p });
      if (shell) { t.foreground = { ...t.foreground, name: "zsh" }; e.tell("foreground", t.address, t.foreground); } else e.says(t, "idle");
      await until(() => { const x = m.reads.engine.terminals.get(t.address); return shell ? x?.program === "zsh" : x?.status?.state; });
      return t;
    },
    // The window acting on what was asked of it, on the last layout: what main.js names() runs (renames()).
    async window(t) {
      const a = asked(t.labels), i = w.tabs.findIndex((x) => t.address in x.panes), tab = w.tabs[i];
      for (const [command, args] of renames(a.name, { pane: t.address, tab: `tb${i + 1}`, name: tab.panes[t.address] }, Object.keys(tab.panes).length, a.off)) {
        if (command === "tab.rename") tab.name = args.name; else tab.panes[t.address] = args.name || null;
      }
      await w.layout(...w.tabs);
    },
    // Its word that the layout has it.
    async ack(t) {
      e.tell("labels", t.address, { labels: Object.assign(t.labels, { "ws.name.in": t.labels["ws.name.at"] }) });
      await until(() => m.reads.engine.terminals.get(t.address).labels["ws.name.in"] === t.labels["ws.name.at"]);
    },
    // The window's layout: one space of Acme with these tabs, each { name, panes: { terminal: its pane's name } }.
    async layout(...tabs) {
      w.tabs = tabs;
      e.spaces = [{ id: "sp-acme", name: "Acme", folder: `${h}/work/acme`, tabs: tabs.map((x, i) => ({ id: `tb${i + 1}`, name: x.name ?? "", root: { id: `r${i}`, type: "row", children: Object.entries(x.panes).map(([terminal, title], j) => ({ id: `p${i}-${j}`, type: "block", content: { terminal }, ...(title && { title }) })) } })) }];
      e.tell("doc", undefined, { name: "herdr-app" });
      await wait(400);
    },
    rename: (t, name, o = {}, phone, line = l) => m.ask(line, "rename", { session: t.address, made: t.created_ms, n: number(), name, ...o }, phone),
    async record(t, ws = "acme") { const r = await m.ask(l, "sessions", { ws }); return r.list.find((x) => x.id === t.address); },
  };
  hooks.set(sock, w.hook);
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close(), () => m.stop());
  await until(() => m.reads.engine.state === "running");
  return w;
}

describe("renaming a session from a phone", { concurrency: 6 }, () => {
test("the name goes on in one label call, and the list has it with what it'd be called without", async () => {
  const w = await world(), t = await w.add({ panel: false });
  await w.layout({ name: "old", panes: { [t.address]: null } });
  const before = await w.record(t), n = number();
  assert.deepEqual(await w.rename(t, "  \"Login\"\n$(fix) 🌵 ", { n }), { is: "in", name: "\"Login\" $(fix) 🌵" });
  assert.deepEqual(w.e.labelled, [{ terminal: t.address, labels: { "ws.name": "\"Login\" $(fix) 🌵", "ws.name.at": n } }]);
  const r = await w.record(t);
  assert.equal(before.name, "old", "the tab's name, as ever");
  assert.deepEqual([r.name, r.given, r.own], ["\"Login\" $(fix) 🌵", true, "Claude Code"], "own: without the tab's name too");
  assert.deepEqual(Object.keys(r).filter((k) => !(k in before)), ["given", "own"]);
  assert.deepEqual(w.told, [], "no line for a name");
});

test("without a given name the record is byte for byte what it was", () => {
  const t = { id: "t1", made: 1, title: "Fix the login", name: "", labels: {}, status: { state: "working", app: "claude-code" }, at: 2, turn: 0, program: "claude", trust: false };
  const plain = JSON.stringify(record(t, { tab: "Docs", project: "shop" }));
  assert.equal(JSON.stringify(record(t, { tab: "Docs", project: "shop", seat: { tab: "Docs", pane: "server", panes: 1 } })), plain);
  assert.equal(JSON.stringify(record({ ...t, labels: { "ws.name": "Login" } }, { tab: "Docs", project: "shop" })), plain, "a name with no number is none");
  assert.equal(record(t, { tab: "Docs" }).name, "Fix the login");
});

test("the agent changes its title, and the given name stays", async () => {
  const w = await world(), t = await w.add();
  await w.rename(t, "Login");
  w.e.tell("title", t.address, { title: "Reading the tests" });
  await until(() => w.m.reads.engine.terminals.get(t.address).title === "Reading the tests");
  const r = await w.record(t);
  assert.deepEqual([r.name, r.own], ["Login", "Reading the tests"]);
});

test("a terminal of the bottom panel: its label is the name, and it's in at once", async () => {
  const w = await world(), t = await w.add(), n = number();
  await w.rename(t, "Logs", { n });
  assert.deepEqual(t.labels, { "ws.drawer": "acme", "ws.name": "Logs", "ws.name.at": n, "ws.name.in": n, "ws.drawer.name": "Logs" });
  assert.equal((await w.record(t)).name, "Logs");
  assert.deepEqual(await w.rename(t, ""), { is: "in", name: "Claude Code" });
  assert.deepEqual(Object.keys(t.labels).sort(), ["ws.drawer", "ws.name.at", "ws.name.in"]);
  const r = await w.record(t);
  assert.equal(r.given, undefined);
  assert.equal(r.own, undefined);
});

test("once the window has it on the tab or pane, a name given or taken away on the Mac is the phone's too", async () => {
  const w = await world(), t = await w.add({ panel: false }), other = await w.add({ panel: false });
  await w.layout({ name: "old", panes: { [t.address]: null } }, { name: "x", panes: { [other.address]: null } });
  await w.rename(t, "Login");
  assert.equal((await w.record(t)).name, "Login", "asked, and not on the tab yet");
  const inn = async () => { w.e.tell("labels", t.address, { labels: Object.assign(t.labels, { "ws.name.in": t.labels["ws.name.at"] }) }); };
  await w.layout({ name: "Login", panes: { [t.address]: null } });
  await inn();
  await wait(300);
  assert.equal((await w.record(t)).name, "Login");
  await w.layout({ name: "Signup", panes: { [t.address]: null } });
  assert.equal((await w.record(t)).name, "Signup");
  await w.layout({ name: "Signup", panes: { [t.address]: "server", [other.address]: null } });
  assert.equal((await w.record(t)).name, "server");
  await w.layout({ name: "Signup", panes: { [t.address]: null, [other.address]: null } });
  const split = await w.record(t);
  assert.deepEqual([split.name, split.given], ["Signup", true], "a pane of two with no name of its own: the tab's");
  // Dragged into another tab than its label names, it takes that pane's name.
  await w.layout({ name: "a", panes: { [other.address]: null } }, { name: "Elsewhere", panes: { [t.address]: null } });
  assert.equal((await w.record(t)).name, "Elsewhere");
});

// A plain terminal alone in the tab "old", named "Login" by a phone, and the window has put that on the tab.
async function onTab() {
  const w = await world(), t = await w.add({ panel: false, shell: true }), other = await w.add({ panel: false, shell: true });
  await w.layout({ name: "old", panes: { [t.address]: null } });
  await w.rename(t, "Login");
  await w.window(t);
  await w.ack(t);
  assert.equal(w.tabs[0].name, "Login");
  return { w, t, other };
}
const said = async (w, t) => { const r = await w.record(t); return [r.name, r.given ?? false]; };

test("taken away with no window: the answer and the list say the session's own name at once", async () => {
  const { w, t } = await onTab();
  assert.deepEqual(await w.rename(t, ""), { is: "in", name: "zsh" });
  assert.deepEqual(await said(w, t), ["zsh", false]);
});

test("taken away after a split: the tab's name goes too, also when the window acts late", async () => {
  const { w, t, other } = await onTab();
  await w.layout({ name: "Login", panes: { [t.address]: null, [other.address]: null } });
  assert.deepEqual(await w.rename(t, ""), { is: "in", name: "zsh" });
  await w.window(t);
  assert.equal(w.tabs[0].name, "", "it's the name the phone showed");
  assert.deepEqual(await said(w, t), ["zsh", false]);
  await w.ack(t);
  assert.deepEqual(await said(w, t), ["zsh", false]);
});

test("a pane's name is taken away: the tab's counts, at every step, and a second time takes that", async () => {
  const w = await world(), t = await w.add({ panel: false }), other = await w.add({ panel: false });
  w.e.tell("title", t.address, { title: "Fix the totals" });
  await until(() => w.m.reads.engine.terminals.get(t.address).title === "Fix the totals");
  await w.layout({ name: "Docs", panes: { [t.address]: null, [other.address]: null } });
  await w.rename(t, "Login");
  await w.window(t);
  await w.ack(t);
  assert.deepEqual([w.tabs[0].name, w.tabs[0].panes[t.address]], ["Docs", "Login"]);
  assert.equal((await w.record(t)).own, "Docs", "the empty field's hint: what it'd be without the pane's name");
  assert.deepEqual(await w.rename(t, ""), { is: "in", name: "Docs" });
  assert.deepEqual(await said(w, t), ["Docs", true]);
  assert.equal((await w.record(t)).own, "Fix the totals");
  await w.window(t);
  assert.deepEqual([w.tabs[0].name, w.tabs[0].panes[t.address]], ["Docs", null]);
  assert.deepEqual(await said(w, t), ["Docs", true], "removed, and not yet said so");
  await w.window(t); // a window that opened anew before it could say so
  assert.equal(w.tabs[0].name, "Docs", "it takes no more than was asked");
  await w.ack(t);
  assert.deepEqual(await said(w, t), ["Docs", true]);
  assert.deepEqual(await w.rename(t, ""), { is: "in", name: "Fix the totals" });
  await w.window(t);
  await w.ack(t);
  assert.equal(w.tabs[0].name, "");
  assert.deepEqual(await said(w, t), ["Fix the totals", false]);
});

test("a second time before the window has acted takes the tab's too", async () => {
  const w = await world(), t = await w.add({ panel: false, shell: true }), other = await w.add({ panel: false, shell: true });
  await w.layout({ name: "Docs", panes: { [t.address]: "server", [other.address]: null } });
  assert.deepEqual(await w.rename(t, ""), { is: "in", name: "server" });
  assert.deepEqual(await w.rename(t, ""), { is: "in", name: "zsh" });
  await w.window(t);
  await w.ack(t);
  assert.deepEqual([w.tabs[0].name, w.tabs[0].panes[t.address]], ["", null]);
  assert.deepEqual(await said(w, t), ["zsh", false]);
});

test("a name the window never got to, taken away: the tab's name, which was never the phone's, stays", async () => {
  const w = await world(), t = await w.add({ panel: false, shell: true }), other = await w.add({ panel: false, shell: true });
  await w.layout({ name: "Docs", panes: { [t.address]: null, [other.address]: null } });
  await w.rename(t, "Login");
  assert.deepEqual(await w.rename(t, ""), { is: "in", name: "Docs" });
  await w.window(t);
  await w.ack(t);
  assert.equal(w.tabs[0].name, "Docs");
  assert.deepEqual(await said(w, t), ["Docs", true]);
});

// A title the agent gives itself, heard.
const titled = async (w, t, title) => { w.e.tell("title", t.address, { title }); await until(() => w.m.reads.engine.terminals.get(t.address).title === title); };

test("an agent called by its title: emptying leaves the tab's name and the others on it alone", async () => {
  const w = await world(), t = await w.add({ panel: false }), other = await w.add({ panel: false, shell: true });
  await titled(w, t, "Fix the login");
  await w.layout({ name: "Docs", panes: { [t.address]: null, [other.address]: null } });
  assert.deepEqual(await said(w, t), ["Fix the login", false]);
  assert.deepEqual(await w.rename(t, ""), { is: "in", name: "Fix the login" });
  assert.equal(w.e.labelled.length, 0, "nothing is renamed on the Mac");
  assert.deepEqual(await said(w, other), ["Docs", false]);
});

test("a plain terminal shown by the tab's name, with a pane's own: the tab's is taken, not the pane's", async () => {
  const w = await world(), t = await w.add({ panel: false, shell: true }), other = await w.add({ panel: false, shell: true });
  await w.layout({ name: "Docs", panes: { [t.address]: "server", [other.address]: null } });
  assert.deepEqual(await said(w, t), ["Docs", false]);
  assert.deepEqual(await w.rename(t, ""), { is: "in", name: "server" });
  await w.window(t);
  assert.deepEqual([w.tabs[0].name, w.tabs[0].panes[t.address]], ["", "server"]);
  await w.ack(t);
  assert.deepEqual(await said(w, t), ["server", true]);
});

test("shown by its program, or by its title once the Mac took the given name: nothing is taken", async () => {
  const w = await world(), t = await w.add({ panel: false, shell: true }), other = await w.add({ panel: false, shell: true });
  await w.layout({ name: "", panes: { [t.address]: "server", [other.address]: null } });
  assert.deepEqual(await w.rename(t, ""), { is: "in", name: "zsh" });
  assert.equal(w.e.labelled.length, 0);
  const agent = await w.add({ panel: false });
  await titled(w, agent, "Fix the login");
  await w.layout({ name: "old", panes: { [agent.address]: null } });
  await w.rename(agent, "Login");
  await w.window(agent);
  await w.ack(agent);
  await w.layout({ name: "", panes: { [agent.address]: null } });
  const writes = w.e.labelled.length;
  assert.deepEqual(await w.rename(agent, ""), { is: "in", name: "Fix the login" });
  assert.equal(w.e.labelled.length, writes);
});

test("in the bottom panel the same: its name goes where it's the one shown", async () => {
  const w = await world(), shell = await w.add({ shell: true }), agent = await w.add();
  for (const t of [shell, agent]) w.e.tell("labels", t.address, { labels: Object.assign(t.labels, { "ws.drawer.name": "Logs" }) });
  await titled(w, agent, "Fix the login");
  await until(async () => (await w.record(shell)).name === "Logs");
  assert.deepEqual(await w.rename(agent, ""), { is: "in", name: "Fix the login" });
  assert.equal(w.e.labelled.length, 0);
  assert.deepEqual(await w.rename(shell, ""), { is: "in", name: "zsh" });
  assert.equal(shell.labels["ws.drawer.name"], undefined);
});

test("Needs you and an alert say the given name", async () => {
  const w = await world(), t = await w.add();
  await w.rename(t, "Login");
  w.e.says(t, "blocked", "May I?", "permission");
  await until(async () => (await w.record(t)).state === "asks");
  const needs = await w.m.ask(w.l, "needs");
  assert.equal(needs.waits.find((x) => x.id === t.address).title, "Login");
  const { items } = new AlertItems({ reads: w.m.reads }).items(w.m.reads.gate.look().on, Date.now() + 10000);
  assert.equal(items.find((x) => x.kind === "asks").name, "Login");
});

test("two phones: the later name stands for both", async () => {
  const w = await world(), t = await w.add(), second = w.m.line();
  assert.equal((await w.rename(t, "Ann's", {}, ANN)).is, "in");
  assert.deepEqual(await w.rename(t, "Ben's", {}, BEN, second), { is: "in", name: "Ben's" });
  assert.equal((await w.record(t)).name, "Ben's");
});

test("once: the same number writes one label, and outcome answers the same", async () => {
  const w = await world(), t = await w.add(), n = number();
  const [a, b] = await Promise.all([w.rename(t, "Login", { n }), w.rename(t, "Login", { n })]);
  assert.deepEqual(a, b);
  assert.deepEqual(await w.m.ask(w.l, "outcome", { n }), a);
  assert.equal(w.e.labelled.length, 1);
  const never = number();
  assert.equal((await w.m.ask(w.l, "outcome", { n: never })).is, "never");
  assert.notEqual((await w.rename(t, "Late", { n: never })).is, "in");
  assert.equal(w.e.labelled.length, 1, "what was told as never can't happen any more");
});

test("over 80 signs isn't written; 80 is", async () => {
  const w = await world(), t = await w.add();
  assert.deepEqual(await w.rename(t, "x".repeat(81)), { is: "no", why: "long" });
  assert.equal(w.e.labelled.length, 0);
  assert.equal((await w.rename(t, "🌵".repeat(80))).is, "in");
  assert.deepEqual(await w.rename(t, "x", { made: "1" }), { error: "failed" });
  assert.deepEqual(await w.rename(t, 7), { error: "failed" });
  assert.deepEqual(await w.rename(t, "x", { n: "1" }), { error: "failed" });
});

test("another session, another workspace's, one that's gone: nothing is renamed", async () => {
  const w = await world(), t = await w.add(), other = await w.add({ ws: "shop" });
  assert.deepEqual(await w.rename(t, "x", { made: t.created_ms + 1 }), { is: "gone" });
  assert.deepEqual(await w.rename(other, "x"), { is: "gone" });
  assert.deepEqual(await w.rename({ address: "t99", created_ms: 1 }, "x"), { is: "gone" });
  w.e.kills(t);
  await until(() => !w.m.reads.engine.terminals.get(t.address).live);
  assert.deepEqual(await w.rename(t, "x"), { is: "gone" });
  assert.equal(w.e.labelled.length, 0);
});

test("an address that has another session since the list was heard: nothing is renamed", async () => {
  const w = await world(), t = await w.add(), made = t.created_ms;
  t.created_ms = made + 5; // only a fresh answer knows: nothing is told
  assert.deepEqual(await w.rename(t, "x", { made }), { is: "gone" });
  assert.equal(w.e.labelled.length, 0);
});

test("switched off, or the phone removed, before or while it's looked at: an error, and nothing is written", async () => {
  const w = await world(), t = await w.add(), n = number();
  w.off("acme");
  assert.deepEqual(await w.rename(t, "x"), { error: "not_there" });
  w.off();
  w.hook.got = () => w.off("acme");
  assert.deepEqual(await w.rename(t, "x", { n }), { error: "not_there" });
  w.off();
  assert.deepEqual(await w.m.ask(w.l, "outcome", { n }), { is: "never" });
  w.hook.got = () => w.m.shut.set(ANN.id, "removed");
  assert.deepEqual(await w.rename(t, "x"), { error: "removed" });
  assert.equal(w.e.labelled.length, 0);
});

test("the engine: not there, gone after the label was sent, or saying no", async () => {
  const w = await world(), t = await w.add();
  w.e.how = "refuse";
  assert.deepEqual(await w.rename(t, "x"), { error: "failed" });
  w.e.how = "cut";
  assert.deepEqual(await w.rename(t, "x"), { is: "unsure" });
  w.e.how = "lost";
  assert.deepEqual(await w.rename(t, "x"), { is: "unsure" });
  w.e.how = "ok";
  await w.e.close();
  await until(() => w.m.reads.engine.state !== "running");
  assert.deepEqual(await w.rename(t, "x"), { is: "no", why: "engine" });
});

test("an engine that doesn't tell of the label: in, after a second at most, with the name that was typed", async () => {
  const w = await world(), t = await w.add();
  w.e.how = "deaf";
  const at = Date.now();
  assert.deepEqual(await w.rename(t, "Login"), { is: "in", name: "Login" });
  assert.ok(Date.now() - at >= 1000 && Date.now() - at < 4000);
});
});

// Sessions says more than a session's pane: it also notes where a session was for a conversation that can't be given to a
// workspace yet. A method of rename's once took that one's name.
async function heldBack() {
  const h = home(), e = await new StandIn(`${h}/e.sock`).open();
  let m = mac(h);
  const t = e.add({ cwd: `${h}/work/acme`, argv: ["x"], labels: { "herdr.space": "sp-acme" } }), id = t.address, made = t.created_ms, conv = "claude:00000000-1111-2222-3333-444444444444";
  // It can't be told which workspaces are off.
  const unsure = (x) => () => x.reads.sessions.stand({ ...x.reads.gate.look(), sure: false });
  m.line();
  await until(() => m.reads.engine.terminals.get(id));
  await m.reads.ready();
  const real = m.reads.holds.stand;
  m.reads.holds.stand = unsure(m);
  m.reads.holds.load();
  m.reads.holds.writeDown(new Map([[id, { made, conv, is: "sure" }]]), [{ conv, id, made, parent: null, parentMade: null }]);
  const lines = () => { try { return fs.readFileSync(m.reads.holds.file, "utf8").split("\n").filter((l) => l.includes(conv.slice(7))); } catch { return []; } };
  // Also after a test that failed, or its open engine would keep the run waiting.
  ends.push(async () => { await m.stop(); await e.close(); fs.rmSync(h, { recursive: true, force: true }); });
  return {
    e, id, real, unsure, lines,
    get m() { return m; },
    again() { m = mac(h); return m; },
  };
}
const waits = (m) => [...m.reads.holds.waits.values()].map((w) => [w.id, w.chain?.map((x) => x.id)]);

test("a held conversation waits with where its session stood, and a session that ends then is written down", async () => {
  const w = await heldBack(), { holds, engine } = w.m.reads;
  assert.deepEqual(waits(w.m), [[w.id, [w.id]]]);
  assert.equal(w.lines().length, 0);
  w.e.terminals.delete(w.id);
  engine.terminals.delete(w.id);
  holds.stand = w.real;
  holds.writeDown(new Map(), []);
  assert.ok(w.lines().length > 0);
});

test("that wait is saved, and after a new start it's still held while it can't be told", async () => {
  const w = await heldBack(), file = w.m.reads.holds.owed.file, saved = fs.readFileSync(file, "utf8"), conv = "claude:00000000-1111-2222-3333-444444444444";
  await w.m.stop();
  fs.writeFileSync(file, saved);
  const m = w.again(), made = () => m.reads.engine.terminals.get(w.id)?.made;
  m.reads.holds.stand = w.unsure(m);
  m.line();
  await until(() => m.reads.engine.state === "running" && made());
  m.reads.holds.load();
  assert.deepEqual(waits(m), [[w.id, [w.id]]]);
  m.reads.holds.writeDown(new Map([[w.id, { made: made(), conv, is: "sure" }]]), [{ conv, id: w.id, made: made(), parent: null, parentMade: null }]);
  assert.deepEqual(w.lines(), [], "given for good it would be, with no workspace");
});

test("the Agents list: of two agents in one tab, the one a phone named is called what the phone shows", async () => {
  const tab = { id: "tab1", index: 1, name: "Login", named: true, active: true, status: "working", panes: 2 };
  const space = { id: "s1", index: 1, name: "search", named: true, folder: "~/work/acme/api", machine: null, active: true, tabs: [tab] };
  const claude = { key: "claude", name: "Claude Code", shell: false, agent: true };
  const agent = (n, title) => ({ address: `t${n}`, pane: `p${n}`, space: "s1", space_name: "search", tab: "tab1", status: "working", since: 1, app: "claude-code", program: claude, title, seq: n, pinned: false, focused: false });
  const state = (labels) => ({ keep: true, spaces: [space], agents: [agent(1, "Fix the totals"), agent(2, "Read the docs")],
    panes: [1, 2].map((n) => ({ pane: `p${n}`, terminal: `t${n}`, tab: "tab1", name: null })),
    terminals: [1, 2].map((n) => ({ address: `t${n}`, id: `t${n}`, state: "live", parent: null, labels: n === 1 ? labels : {}, program: claude, name: null })) });
  const plain = await open("ws-agents", { state: state({}) });
  assert.ok(plain.control("ag-t1").words.includes("Fix the totals"), "as ever");
  const screen = await open("ws-agents", { state: state(named("Login", AT, { "ws.name.in": AT })) });
  assert.ok(screen.control("ag-t1").words.includes("Login") && !screen.control("ag-t1").words.includes("Fix the totals"), screen.control("ag-t1").words);
  assert.ok(screen.control("ag-t2").words.includes("Read the docs"));
  await screen.right("ag-t1");
  const menu = JSON.stringify(screen.asked("dialog"));
  assert.ok(menu.includes("Login") && !menu.includes("Fix the totals"), menu.slice(0, 300));
});

test("the Agents list: a helper's row and its menu say the given name", async () => {
  const agent = (address, more) => ({ address, id: address, state: "live", labels: {}, parent: null, status: "working", app: "claude", program: { key: "claude", name: "Claude Code" }, name: null, ...more });
  const terminals = [agent("t1"), agent("t9", { parent: "t1", name: "reader", die_with_parent: true, labels: named("Login $(x)") })];
  const screen = await open("ws-agents", { state: { keep: true, terminals } });
  assert.ok(screen.control("sub-t9").words.includes("Login $(x)"));
  await screen.right("sub-t9");
  assert.equal(screen.asked("dialog").some((d) => JSON.stringify(d).includes("Login $(x)")), true);
});
