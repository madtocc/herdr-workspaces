// phone-autos-engine.test.mjs: the automations' own runner under the background runner's stand-ins, in a home of its own. It takes a phone's
// asks from the real folder, and the scripts run for real.
import assert from "node:assert/strict";
import fs from "node:fs";
import { setShared, shared } from "herdr";
import { Runner } from "../mods/ws-switcher/automations.js";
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
const send = (name, text = "") => { const id = { phone: PHONE, act: (++n).toString(16).padStart(16, "0") }, at = Date.now(); put(`${INBOX}/${nameOf(id)}.ask`, JSON.stringify({ v: 1, ...id, at, until: at + 8000, do: "run", workspace: "acme", name, text })); return id; };
const ended = async (name, text) => { const id = send(name, text); r.phone.look(); return { id, end: await wait(() => { const s = said(id); return s && s.is !== "running" ? s : null; }) }; };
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

const checked = await ended("checked");
await wait(() => lines("checked") === 1);
assert.equal(checked.end.is, "in");
on = false;
assert.deepEqual([(await ended("backup")).end.why, lines("ran")], ["off", 1]);
assert.equal(r.asked.size, 0);
process.exit(0);
