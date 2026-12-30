// phone-autos-engine.test.mjs: the automations' own runner under the background runner's stand-ins, in a home of its own. It takes a phone's
// asks from the real folder, and the scripts run for real.
import assert from "node:assert/strict";
import fs from "node:fs";
import { setShared, shared } from "herdr";
import { Runner } from "../mods/ws-switcher/automations.js";
import { runsAs } from "../mods/ws-switcher/autoread.js";
import { loadDefs } from "../mods/ws-switcher/defs.js";
import { nameOf } from "../mods/ws-switcher/phoneasks.js";

const HOME = process.env.HOME, INBOX = `${HOME}/.herdr/workspaces/.inbox`, PHONE = "p0123456789";
const put = (f, t) => { fs.mkdirSync(f.replace(/\/[^/]*$/, ""), { recursive: true }); fs.writeFileSync(f, t); };
const auto = (name, front, body) => put(`${HOME}/.herdr/workspaces/acme/automations/${name}.md`, `---\n${Object.entries({ run: "shell", ...front }).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n")}\n---\n${body}\n`);
put(`${HOME}/.herdr/workspaces/acme/workspace.jsonc`, JSON.stringify({ name: "acme", root: "~/work" }));
fs.mkdirSync(`${HOME}/work`, { recursive: true });
fs.mkdirSync(INBOX, { recursive: true });
auto("backup", {}, 'echo "copied $HERDR_TEXT"; echo x >>ran');
auto("slow", { enabled: false }, "sleep 0.3; echo x >>slow");
auto("new", {}, "echo never >>never");
auto("checked", { check: "echo there" }, "echo x >>checked");

let on = true, n = 0;
const cx = { notify() {}, spawn(f) { Promise.resolve(f(cx)).catch((e) => { console.error(e); process.exit(1); }); } };
const r = new Runner({ by: () => ({ pid: 7 }), featureOn: (k) => k !== "automations" || on, presetsFor: () => [], automationSetting: () => 2 });
r.watchFiles = () => {};
setShared("workspaces.defs", await loadDefs());
await r.load(cx);
for (const a of r.list.acme) if (a.name !== "new") { r.state.allowed[`acme/${a.name}`] = a.check; r.state.allowedScripts[`acme/${a.name}`] = a.body; }
const wait = async (fn) => { for (let i = 0; i < 300; i++) { const v = fn(); if (v) return v; await new Promise((ok) => setTimeout(ok, 10)); } throw new Error(`waited in vain: ${fn}`); };
const said = (id) => { try { return JSON.parse(fs.readFileSync(`${INBOX}/${nameOf(id)}.said`, "utf8")); } catch { return null; } };
const asked = (what) => { const id = { phone: PHONE, act: (++n).toString(16).padStart(16, "0") }, at = Date.now(); put(`${INBOX}/${nameOf(id)}.ask`, JSON.stringify({ v: 1, ...id, at, until: at + 8000, workspace: "acme", ...what })); return id; };
const send = (name, text = "") => asked({ do: "run", name, text });
const endOf = async (id) => { r.phone.look(); return { id, end: await wait(() => { const s = said(id); return s && s.is !== "running" ? s : null; }) }; };
const ended = (name, text) => endOf(send(name, text)), did = async (what) => { const { end } = await endOf(asked(what)); return end.why ?? end.is; };
const lines = (f) => { try { return fs.readFileSync(`${HOME}/work/${f}`, "utf8").trim().split("\n").length; } catch { return 0; } };
const runs = () => shared("workspaces.automation.runs");

const first = await ended("backup", "a link");
assert.deepEqual([first.end.is, first.end.by], ["in", { pid: 7 }]);
const its = () => runs().find((x) => x.id === first.end.run);
assert.equal(its().ask, nameOf(first.id));
assert.equal((await wait(() => its().closed && its())).summary, "copied a link");
assert.equal(its().why, "Started by hand on a phone");
assert.equal(fs.statSync(`${INBOX}/${nameOf(first.id)}.said`).mode & 0o777, 0o600);
await r.phone.look();
assert.equal(lines("ran"), 1, "a taken one isn't done again");

const held = await ended("new");
assert.deepEqual([held.end.is, runs().find((x) => x.id === held.end.run).status, runs().find((x) => x.id === held.end.run).ask], ["in", "waiting", nameOf(held.id)]);
assert.deepEqual([(await ended("nothing")).end.why, lines("never")], ["gone", 0]);

// Two of one automation, that's off: both run, one after the other, and the second says that it waits its turn.
const a = send("slow"), b = send("slow");
r.phone.look();
assert.ok(await wait(() => [said(a), said(b)].some((s) => s?.step === "turn")));
await wait(() => said(a)?.is === "in" && said(b)?.is === "in");
assert.notEqual(said(a).run, said(b).run);
await wait(() => lines("slow") === 2);

// Words that were signed for what's shown: its file changes while an earlier start of the same one goes first, so nothing runs with them.
// first_(): an earlier start of it, until what it gives back is called.
const first_ = async () => { await wait(() => !r.starting.has("acme/slow")); let go; r.starting.set("acme/slow", 1); r.queue.set("acme/slow", new Promise((ok) => { go = ok; })); return () => { r.starting.delete("acme/slow"); go(); }; };
const shown = runsAs(r.find("acme", "slow")), over = await first_(), late2 = asked({ do: "run", name: "slow", text: "my words", seen: shown });
r.phone.look();
await wait(() => said(late2)?.step === "turn");
auto("slow", { enabled: false }, "echo x >>slow; echo $HERDR_TEXT >>told");
over();
await wait(() => said(late2)?.is !== "running");
assert.deepEqual([said(late2).is, said(late2).why, said(late2).run], ["no", "changed", undefined]);
assert.deepEqual([lines("slow"), lines("told"), runs().some((x) => x.ask === nameOf(late2))], [2, 0, false]);
auto("slow", { enabled: false }, "sleep 0.3; echo x >>slow");
const sameText = asked({ do: "run", name: "slow", text: "my words", seen: shown });
assert.equal((await endOf(sameText)).end.is, "in");
await wait(() => lines("slow") === 3);

const checked = await ended("checked");
await wait(() => lines("checked") === 1);
assert.equal(checked.end.is, "in");
// Switched in its file: it's published as soon as the ask is answered, whatever the folder watch says.
auto("slow", { enabled: true }, "sleep 0.3; echo x >>slow");
assert.equal(await did({ do: "look" }), "in");
assert.equal(shared("workspaces.automations").acme.find((a) => a.name === "slow").enabled, true);
// A look at the files that began earlier and ends later doesn't bring back what they were.
const vault = r.readVault, list = r.list;
let go;
r.readVault = () => new Promise((ok) => { go = ok; });
const late = r.load(cx);
r.readVault = vault;
await r.load(cx);
const newer = r.list;
go();
await late;
assert.ok(r.list === newer && newer !== list);

// Cancel: one that waits its turn, one that began meanwhile, and one that nobody knows.
const slow = r.find("acme", "slow");
r.free = () => false;
r.enqueue("acme", slow, "The 09:00 schedule", {}, null, Date.now(), { key: "acme/slow" });
const queued = () => runs().find((x) => x.status === "queued").id, one = queued();
assert.equal(await did({ do: "cancel", workspace: "blog", run: one }), "gone");
assert.equal(await did({ do: "cancel", run: one }), "in");
assert.deepEqual([runs().find((x) => x.id === one).status, runs().find((x) => x.id === one).note, r.waitQueue.length], ["skipped", "Cancelled from a phone.", 0]);
assert.equal(await did({ do: "cancel", run: one }), "gone");
r.enqueue("acme", slow, "The 10:00 schedule", {}, null, Date.now(), { key: "acme/slow" });
const two = queued();
r.free = () => true;
r.drain(cx, true);
assert.equal(await did({ do: "cancel", run: two }), "started");
await wait(() => runs().find((x) => x.was === two)?.closed);
assert.equal(await did({ do: "cancel", run: two }), "started");
assert.deepEqual([lines("slow"), r.waited.size], [4, 0]);

// Allow: exactly the text that was signed, all of it or none, and only once it's on the disk.
const memory = () => JSON.parse(fs.readFileSync(r.store.file, "utf8")), body = "echo never >>never";
auto("both", { check: "echo there" }, "echo both >>both");
const both = { do: "allow", name: "both", check: "echo there", script: "echo both >>both" }, mine = () => { const m = memory(); return [m.allowed["acme/both"], m.allowedScripts["acme/both"]]; };
assert.equal(await did({ ...both, script: "echo another" }), "changed");
assert.deepEqual(mine(), [undefined, undefined], "its check isn't allowed alone then");
const { file } = r.store;
r.store.file = "/dev/null/no";
assert.equal(await did(both), "write");
assert.deepEqual([r.state.allowed["acme/both"], r.state.allowedScripts["acme/both"]], [undefined, undefined]);
r.store.file = file;
r.store.old = fs.readFileSync(file, "utf8");
assert.deepEqual([await did(both), mine()], ["in", [both.check, both.script]]);
assert.equal(await did(both), "answered");
assert.equal(await did({ do: "allow", name: "nothing", script: "x" }), "gone");
assert.equal(await did({ do: "allow", name: "both" }), "text");
put(`${HOME}/.herdr/automations/every.md`, "---\nrun: shell\n---\necho every\n");
assert.equal(await did({ do: "allow", workspace: "*", from: "acme", name: "every", script: "echo every" }), "in");
assert.equal(memory().allowedScripts["*/every"], "echo every");
// The script changes right after the yes: that one waits, and never runs.
assert.equal(await did({ do: "allow", name: "new", script: body }), "in");
auto("new", {}, "echo changed >>never");
const after = await ended("new");
assert.deepEqual([runs().find((x) => x.id === after.end.run).status, lines("never")], ["waiting", 0]);

// Switched off for phones after it was asked: nothing is started, cancelled or allowed.
const phones = (off) => put(`${HOME}/.herdr/phone/options.json`, JSON.stringify({ off }));
auto("both", { check: "echo there" }, "echo again >>both");
put(`${HOME}/.herdr/automations/every.md`, "---\nrun: shell\n---\necho each\n");
r.free = () => false;
r.enqueue("acme", r.find("acme", "slow"), "The 11:00 schedule", {}, null, Date.now(), { key: "acme/slow" });
const three = queued(), many = runs().length;
phones(["acme"]);
assert.deepEqual([await did({ do: "run", name: "backup", text: "" }), await did({ do: "cancel", run: three }), await did({ ...both, script: "echo again >>both" }), await did({ do: "allow", workspace: "*", from: "acme", name: "every", script: "echo each" })], Array(4).fill("not_there"));
assert.deepEqual([runs().length, runs().find((x) => x.id === three).status, mine()[1], memory().allowedScripts["*/every"], lines("ran")], [many, "queued", both.script, "echo every", 1]);
phones(["blog"]);
assert.equal(await did({ do: "cancel", run: three }), "in");
// And one that waits its turn when that happens.
const done = await first_(), waits = send("slow");
r.phone.look();
await wait(() => said(waits)?.step === "turn");
phones(["acme"]);
done();
await wait(() => said(waits)?.is !== "running");
assert.deepEqual([said(waits).why, lines("slow")], ["not_there", 4]);
phones([]);

on = false;
assert.equal(await did(both), "off");
assert.deepEqual([(await ended("backup")).end.why, lines("ran")], ["off", 1]);
assert.equal(r.asked.size, 0);
process.exit(0);
