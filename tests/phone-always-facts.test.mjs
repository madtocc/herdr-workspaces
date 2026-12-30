// What a phone gets of the assistant's tasks and of the other always-on agents' reports, and what stays on the Mac
// (mods/ws-switcher/alwaysphone.js), and the presses the window and the phone share (alwaysacts.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFile } from "node:child_process";
import * as P from "../mods/ws-switcher/alwaysphone.js";
import * as F from "../mods/ws-switcher/alwaysfacts.js";
import * as A from "../mods/ws-switcher/assistfacts.js";
import * as acts from "../mods/ws-switcher/alwaysacts.js";

const now = Date.now(), iso = (m) => new Date(now + m * 60e3).toISOString();
const defs = [{ id: "acme", name: "Acme", root: "/w/acme", folders: ["/w/acme/store"] }, { id: "blog", name: "Blog", root: "/w/blog", folders: ["/w/blog/site"] }, { id: "docs", name: "Docs", root: "/w/docs", folders: [] }];
const world = (off = [], more = {}) => ({
  on: (id) => defs.some((d) => d.id === id) && !off.includes(id), owner: (f) => defs.find((d) => `${f}/`.startsWith(`${d.root}/`))?.id ?? null, defs: defs.filter((d) => !off.includes(d.id)),
  key: (ws, folder) => `k-${folder.split("/").pop()}`, goes: (t) => (t === "t9" ? { session: "t9", made: 5 } : null), runner: { on: true, at: now, by: "runner" }, now, ...more,
});
const src = (id, more = {}) => ({ ...F.newSource({ id, title: `The ${id}`, command: "node read.mjs", folder: "/w/docs", origins: ["https://mail.example.com"] }), approval: { identity: "x", at: 1 }, ...more });
const agent = (more = {}) => ({ ...F.newAgent({ ws: "docs", name: "Helper", preset: "watcher", id: "helper" }), mode: "live", sources: [src("mail")], watches: [F.newWatch({ id: "w", instruction: "what asks me", sources: ["mail"], hours: { from: "00:00", to: "23:59", days: "every" } })], ...more });
const ref = (id, m = -60, more = {}) => ({ source: "mail", id, thread: "th", at: iso(m), where: "Inbox", by: "Robin", url: `https://mail.example.com/m/${id}`, ...more });
const row = (id, more = {}) => ({ id, rev: 3, state: "suggested", why: null, from: null, kind: "work", title: `Title ${id}`, by: "Robin", due: null, ws: null, project: null, maybe: [], refs: [ref(`m-${id}`)], at: now - 9e6, updated: now - 8e6, seenAt: null, body: 1, alert: "recap", run: null, ...more });
const file = (...rows) => ({ ...A.emptyTasks("g"), rev: 40, tasks: Object.fromEntries(rows.map((r) => [r.id, r])) });
const sent = (f, w, more = {}) => P.tasksOf({ a: agent(), st: null, assistant: A.emptyAssistant(), file: f, ...more }, w);

test("a task of a workspace that's off, one that ran there, and one about its folder or out of its files, are in nothing that's sent", () => {
  const dark = [row("dark-ws", { ws: "blog" }), row("dark-run", { ws: "acme", state: "needs", why: "result", run: { ws: "blog", n: 1 } }), row("dark-card", { ws: "acme", run: { ws: "acme", card: { ws: "blog", id: "BLG-1" } } }),
    row("dark-folder", { ws: "acme", project: "/w/blog/site" }), row("dark-done", { ws: "blog", state: "done", doneAt: now }), row("dark-gone", { ws: "sold" }), row("dark-source", { refs: [ref("x", -5, { source: "ledger" })] })];
  const a = agent({ sources: [src("mail"), src("ledger", { folder: "/w/blog/site" })] }), w = world(["blog"]);
  const open = [row("t-1", { ws: "acme", project: "/w/acme/store" }), row("t-2", { why: "which", maybe: ["blog", "acme"] })];
  const without = sent(file(...open), w, { a }), all = sent(file(...open, ...dark), w, { a });
  assert.deepEqual(all, without);
  assert.ok(!/dark|blog|sold/i.test(JSON.stringify(all)), JSON.stringify(all));
  assert.deepEqual(all.groups.suggested.rows.map((r) => [r.id, r.project, r.maybe]), [["t-1", "store", []], ["t-2", null, ["acme"]]]);
  assert.deepEqual([all.groups.suggested.count, all.groups.needs.count, all.groups.done.count], [2, 0, 0]);
  // Another change to one of them moves nothing either.
  assert.deepEqual(sent({ ...file(...open, ...dark.map((r) => ({ ...r, rev: 9, title: "Other" }))), rev: 99 }, w, { a }), all);
  assert.equal(sent(file(...open, ...dark), world(), { a }).groups.suggested.count, 6);
  for (const r of dark) assert.equal(P.darkOf(r, w, a), true, r.id);
});

test("the list: the Mac's groups, order and next steps, ten of each at first, and no path", () => {
  const many = Array.from({ length: 14 }, (_, i) => row(`n-${i}`, { state: "needs", why: "decide", updated: now - i * 1000, project: "/w/acme/store", ws: "acme" }));
  const r = sent(file(...many, row("d", { state: "done", doneAt: now, updated: now, seenAt: now, by: "me" })), world());
  assert.deepEqual([r.groups.needs.count, r.groups.needs.rows.length, r.groups.needs.more, r.groups.needs.rows[0].id], [14, 10, true, "n-0"]);
  assert.deepEqual([r.groups.done.rows[0].next.act, r.groups.done.rows[0].by, r.groups.done.rows[0].new, r.groups.done.more], ["back", null, false, false]);
  assert.equal(sent(file(...many), world(), { shown: { needs: 12 } }).groups.needs.rows.length, 12);
  assert.ok(!JSON.stringify(r).includes("/w/"));
  assert.deepEqual(r.spaces.map((s) => [s.ws, s.projects.map((p) => p.key)]), [["acme", ["k-store"]], ["blog", ["k-site"]], ["docs", []]]);
  assert.deepEqual(sent(file(), world(["acme"]), { assistant: { ...A.emptyAssistant(), spaces: { blog: { off: true } } } }).spaces.map((s) => s.ws), ["docs"]);
  const bad = sent({ ...A.emptyTasks(), corrupt: "not JSON" }, world());
  assert.deepEqual([bad.state, bad.groups, typeof bad.said], ["damaged", null, "string"]);
});

test("a task whole: its messages with approved links alone, its reply, research, result and what counts now", () => {
  const w = world(), a = agent(), to = ref("m1", -30), r = row("t", { ws: "acme", kind: "reply", state: "needs", why: "reply", refs: [to, ref("m0", -60, { by: "me", url: "https://other.example.org/x" })], replied: "mail/m1", run: { ws: "acme", terminal: "t9", n: 1, started: 7, card: { ws: "acme", id: "ACM-7", pr: "https://git.example.com/7", branch: "task/7", file: "/w/acme/tasks/ACM-7.md" } } });
  const body = { ...A.emptyBody(), ask: "Send it", texts: { "mail/m1": "Could you?", "mail/m0": "I will" }, reply: { key: "mail/m1", text: "Hi, [[link]]", edited: null, newer: null }, result: { text: "Done", links: ["https://git.example.com/7", "javascript:x"], outcome: "done" }, log: [{ at: 1, what: "Made" }] };
  const t = P.taskOf(r, body, w, a);
  assert.deepEqual(t.messages.map((m) => [m.key, m.by, m.url]), [["mail/m0", null, null], ["mail/m1", "Robin", "https://mail.example.com/m/m1"]]);
  assert.deepEqual(t.draft, { key: "mail/m1", text: "Hi, [[link]]", edited: false, gaps: [{ text: "link", from: 4, to: 12 }], to: "Robin", open: "https://mail.example.com/m/m1", newer: null, writing: false });
  assert.deepEqual(t.run, { session: "t9", made: 5, card: { ws: "acme", id: "ACM-7" }, pr: "https://git.example.com/7", branch: "task/7", started: 7 });
  assert.deepEqual([t.is, t.says, t.can, t.result.links, t.start], ["here", "A reply is ready", ["done", "away", "place", "start", "reply"], ["https://git.example.com/7"], null]);
  assert.ok(!JSON.stringify(t).includes("/w/"));
  assert.deepEqual(P.taskOf(r, null, w, a), { is: "unread" });
  assert.equal(P.taskOf({ ...r, run: { ...r.run, terminal: "t1" } }, body, w, a).run.session, null);
  const l = row("l", { kind: "lookup", state: "needs", why: "found", look: { key: "mail/m-l", to: "over", why: null } });
  assert.deepEqual(P.taskOf(l, { ...A.emptyBody(), look: { key: "mail/m-l", question: "When?", claims: [{ text: "At nine", links: ["https://shop.example.com/h"] }, { text: "By file", files: ["a.md"] }] } }, w, a).look,
    { is: "found", text: "When?", claims: [{ text: "At nine", url: "https://shop.example.com/h" }, { text: "By file", url: null }], why: null });
  assert.equal(P.taskOf({ ...l, look: { ...l.look, why: "nothing" } }, A.emptyBody(), w, a).look.is, "none");
  assert.deepEqual([P.canOf(row("x", { state: "working" }), {}), P.canOf(row("x", { state: "done" }), {}), P.canOf(row("x", { state: "away" }), {})], [["stop"], ["back"], ["undo"]]);
  const q = row("q", { state: "needs", why: "ask", run: { n: 1, terminal: "t1" } });
  assert.deepEqual([P.canOf(q, { question: { text: "?" } }).includes("answer"), P.canOf(q, { question: { text: "?", menu: true } }).includes("answer"), P.canOf(row("h", { state: "working", run: { handed: true } }), {})], [true, false, []]);
});

const finding = (id, more = {}) => ({ id, kind: "request", title: `Title ${id}`, who: "Robin", source: "mail", thread: "th", status: "open", alert: "alert", reason: "Asks you", next: "Answer", due: null, updated: now - 5000, evidence: [{ source: "mail", id: "m1", at: iso(-9), author: "Robin", text: "?", ref: { url: "https://mail.example.com/m/1" } }], ...more });
const report = (a, list, checks = {}) => ({ ...F.stateFor(a), findings: Object.fromEntries(list.map((f) => [f.id, f])), checks });
test("another agent: what needs the person, what can wait and why, what's over, and the sources that couldn't be read", () => {
  const a = agent(), st = report(a, [finding("f1"), finding("f2", { alert: "track" }), finding("f3", { snoozed: { until: iso(60) } }), finding("f4", { handled: { at: now } }), finding("f5", { status: "resolved" })],
    { mail: { lastOk: now - 9e5, lastError: "Sign in again", errorKind: "access", firstErrorAt: now - 100 } });
  const x = P.agentOf(a, st, world());
  assert.deepEqual([x.needs, x.later, x.over].map((l) => l.map((f) => f.id)), [["f1"], ["f2", "f3"], ["f4", "f5"]]);
  assert.deepEqual([x.needs[0].reason, x.needs[0].rev, x.needs[0].url, x.later[1].snoozed], ["Asks you", now - 5000, "https://mail.example.com/m/1", Date.parse(iso(60))]);
  assert.deepEqual([x.unread, x.says, x.can, x.watch], [[{ name: "The mail", why: "Sign in again", since: now - 100, fix: "mac" }], "1 needs you", ["check", "pause"], null]);
  assert.deepEqual([P.agentOf({ ...a, paused: true }, st, world()).can, P.agentOf({ ...a, watches: [{ ...a.watches[0], until: iso(-1) }] }, st, world()).watch], [["resume"], { is: "expired", id: "w" }]);
  const s = P.agentOf({ ...a, mode: "setup" }, st, world());
  assert.deepEqual([s.mode, s.needs, s.unread, s.can], ["setup", [], [], []]);
  // What it read in a folder of a workspace that's off isn't there, in the counts neither.
  const b = { ...a, sources: [src("mail", { folder: "/w/blog/site" })] }, d = P.agentOf(b, st, world(["blog"]));
  assert.deepEqual([d.needs, d.later, d.over, d.unread], [[], [], [], []]);
  assert.ok(!/Title|needs you|The mail/.test(JSON.stringify(d)), JSON.stringify(d));
});

// --- the presses ---

function home(t) {
  const h = fs.realpathSync(fs.mkdtempSync("/tmp/pt-always."));
  console.log("the HOME of this test:", h);
  t.after(() => fs.rmSync(h, { recursive: true, force: true }));
  const exec = (cmd, args) => new Promise((done) => execFile(cmd, args, { env: { HOME: h, PATH: "/usr/bin:/bin" } }, (e, stdout) => done({ code: e ? 1 : 0, stdout }))), read = async (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };
  return { h, io: { home: () => h, exec, read, writeTextFile: async (p, text, was) => { if ((await read(p)) !== was) throw new Error("moved"); fs.writeFileSync(p, text); } } };
}
test("Handled and Snooze with a rev that moved change nothing; without one, as in the window, they count; a check that can't run says why", async (t) => {
  const { h, io } = home(t), a = agent(), dir = `${h}/.herdr/always-on/docs`, st = report(a, [finding("f1")]);
  fs.mkdirSync(`${dir}/helper`, { recursive: true });
  const put = (x) => fs.writeFileSync(`${dir}/agents.json`, F.serializeAgentsFile({ agents: [x], retired: [] })), at = () => F.parseState(fs.readFileSync(`${dir}/helper/state.json`, "utf8")).findings.f1, press = (o) => acts.act(io, { ws: "docs", agent: "helper", ...o });
  put(a); fs.writeFileSync(`${dir}/helper/state.json`, F.serializeState(st));
  for (const o of [{ action: "handled" }, { action: "snooze", until: now + 9e6 }]) await assert.rejects(press({ ...o, finding: "f1", rev: 1 }), { why: "changed" });
  assert.deepEqual(at(), st.findings.f1);
  await assert.rejects(press({ action: "handled", finding: "no", rev: 1 }), { why: "gone" });
  await press({ action: "handled", finding: "f1", rev: now - 5000 });
  assert.ok(at().handled);
  await assert.rejects(press({ action: "snooze", finding: "f1", until: now + 9e6 }), { why: "state" });
  for (const [x, why] of [[{ paused: true }, "paused"], [{ mode: "setup" }, "setup"], [{ watches: [{ ...a.watches[0], until: iso(-1) }] }, "ended"]]) { put({ ...a, ...x }); await assert.rejects(press({ action: "check-now" }), { why }); }
  assert.equal(fs.existsSync(`${dir}/helper/.check-now`), false);
  put({ ...a, paused: true, watches: [{ ...a.watches[0], state: "paused" }] });
  await press({ action: "pause", paused: false, watch: "w" }); await press({ action: "check-now" });
  assert.equal(fs.existsSync(`${dir}/helper/.check-now`), true);
});
