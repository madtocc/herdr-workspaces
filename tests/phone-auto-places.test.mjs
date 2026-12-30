// Where the agent of an automation's run stands for a phone while no window of Herdr has written its space into the engine's document: in
// the workspace of its own run. Over a made-up engine (phone-start-world.mjs), and once with the real one and the real background runner.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { BEN, StandIn, home, mac, number, until, wait } from "./phone-start-world.mjs";
import { Autos } from "../mods/ws-switcher/phone/autos.js";
import { Does } from "../mods/ws-switcher/phone/does.js";
import { Alerts } from "../mods/ws-switcher/phone/alerts.js";
import { Closing } from "../mods/ws-switcher/phone/close.js";
import { Lives } from "../mods/ws-switcher/phone/live.js";
import { nameOf } from "../mods/ws-switcher/phoneasks.js";

const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
const put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(`${f}.new`, typeof t === "string" ? t : JSON.stringify(t)); fs.renameSync(`${f}.new`, f); };

async function world({ shut = [] } = {}) {
  const h = home(), e = await new StandIn(`${h}/e.sock`).open();
  put(`${h}/off.json`, shut);
  const m = mac(h), l = m.line(), runs = [], w = { h, e, m, l, runs };
  const does = new Does({ gate: m.reads.gate, presses: m.presses, book: { phones: () => m.phones }, dir: m.dir, refuses: () => null, log: () => {} });
  const autos = w.autos = new Autos({ reads: m.reads, does, home: h, log: () => {} });
  // What the background runner remembers. alive: whether it still runs, and so publishes it too.
  w.write = (alive = true) => {
    put(`${h}/.herdr/runner/automations.json`, { runs });
    put(`${h}/.herdr/runner/switch`, alive ? "on\n" : "off\n"); put(`${h}/.herdr/runner/alive`, { at: Date.now(), pid: 1, rev: 1 });
    if (alive) put(`${h}/.herdr/runner/state.json`, { rev: 1, runs, automations: {}, prs: {} });
  };
  // A run's terminal as runner/main.js open() makes it. late: its run isn't written down yet.
  w.start = (n, { ws = "acme", cwd = `${h}/work/${ws}`, space = `sp-${ws}`, late = false, ...run } = {}) => {
    const t = e.add({ cwd, argv: ["/bin/zsh", "-lic", '"$@"', "/bin/zsh", "claude"], labels: { "herdr.space": space, "herdr.tab": `tb-${n}`, "herdr.seen": "0" } });
    t.created_ms = Date.now();
    e.tell("created", t.address, t);
    const r = { id: `${t.created_ms}-r${n}`, ws, name: "review", at: t.created_ms, why: "By hand", status: "started", expects: true, adopt: true, terminal: t.address, tab: `tb-${n}`, space, folder: cwd, ...run };
    w.log = () => { runs.unshift(r); w.write(); };
    if (!late) w.log();
    return { t, r };
  };
  w.off = (...ids) => put(`${h}/off.json`, ids);
  w.assign = (map) => { const f = `${h}/.config/herdr-app/shared.json`; put(f, { ...JSON.parse(fs.readFileSync(f, "utf8")), "workspaces.assigned": map }); };
  w.of = async (ws) => { const r = await m.ask(l, "sessions", { ws }, BEN); return r.list?.map((s) => s.id) ?? r.error?.why ?? r.error; };
  w.waits = async () => (await m.ask(l, "needs", {}, BEN)).waits.filter((x) => x.kind === "agent").map((x) => x.id);
  w.opens = (r) => autos.runs.opens(r);
  const beat = setInterval(() => m.reads.look(), 100);
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close(), () => m.stop(), () => clearInterval(beat));
  return w;
}
const QUESTION = "Which of the two footers?";

test("no window: in its run's workspace, opened from the run, and in Needs you", async () => {
  const w = await world(), { t, r } = w.start(1);
  w.e.says(t, "blocked", QUESTION, "question");
  assert.ok(await until(async () => (await w.of("acme")).includes("t1")));
  assert.deepEqual([await w.of("shop"), await w.waits(), await w.opens(r)], [[], ["t1"], { session: "t1", made: t.created_ms }]);
  assert.deepEqual(w.autos.runs.over(r).stop, { session: "t1", made: t.created_ms });
  // The background runner is turned off meanwhile: whose it is stays known.
  w.write(false);
  await wait(400);
  assert.deepEqual(await w.of("acme"), ["t1"]);
  // Its workspace is switched off for phones: gone from all.
  w.off("acme");
  await until(async () => !(await w.waits()).length);
  assert.deepEqual([w.m.reads.sessions.stands("t1"), await w.opens(r), w.autos.runs.over(r).stop], ["off", null, null]);
  assert.ok(!(await w.of("shop")).includes("t1"));
});

test("its run is written down a moment after it began, and the engine says nothing more", async () => {
  const w = await world();
  w.start(1, { late: true });
  assert.deepEqual(await w.of("acme"), []);
  await wait(300);
  w.log();
  // Without asking: the list a phone follows has it.
  await until(() => w.m.reads.sessions.by.get("acme")?.some((s) => s.id === "t1"), 4000);
});

test("a window that opens later: the same place while its space waits, then where the window puts it", async () => {
  const w = await world(), { t } = w.start(1, { cwd: w.h + "/work/shop" });
  await until(async () => (await w.of("acme")).includes("t1"));
  w.e.spaces = [{ id: "sp-acme", name: "", folder: `${w.h}/work/shop`, tabs: [{ id: "tb-1", name: "" }] }]; w.e.tell("doc", null, { name: "herdr-app" });
  await wait(500);
  assert.deepEqual([await w.of("acme"), await w.of("shop")], [["t1"], []], "not by its folder");
  w.assign({ "sp-acme": "acme" }); await wait(300);
  assert.deepEqual(await w.of("acme"), ["t1"]);
  w.assign({ "sp-acme": "shop" });
  await until(async () => (await w.of("shop")).includes("t1"));
  assert.deepEqual(await w.of("acme"), []);
  w.assign({ "sp-acme": false });
  await until(async () => !(await w.of("shop")).length);
  assert.deepEqual(await w.of("acme"), [], `kept out of all by hand: ${t.address}`);
});

test("never one that's off: its run's, its folder's by name and by where it leads, or its settings' folder", async () => {
  const w = await world({ shut: ["shop"] }), { h } = w;
  fs.mkdirSync(`${h}/work/shop/api`, { recursive: true });
  fs.symlinkSync(`${h}/work/shop/api`, `${h}/work/acme/api`);
  w.start(1, { ws: "shop" });
  w.start(2, { cwd: `${h}/work/shop/api` });
  w.start(3, { cwd: `${h}/work/acme/api` });
  w.start(4, { cwd: `${h}/.herdr/workspaces/shop` });
  const { t: moved } = w.start(5);
  w.start(6);
  await until(async () => (await w.of("acme")).includes("t6"));
  await wait(600);
  assert.deepEqual((await w.of("acme")).sort(), ["t5", "t6"]);
  assert.deepEqual(["t1", "t2", "t6"].map((id) => w.m.reads.sessions.stands(id)), ["off", "off", "on"]);
  // Its agent goes on in a folder of the one that's off.
  moved.foreground = { ...moved.foreground, cwd: `${h}/work/shop` }; w.e.tell("foreground", moved.address, moved.foreground);
  await until(async () => !(await w.of("acme")).includes("t5"));
  assert.deepEqual(await w.of("acme"), ["t6"]);
  // Switched on again, nothing of it is kept back.
  w.off();
  await until(async () => (await w.of("acme")).length === 5);
  assert.deepEqual([(await w.of("acme")).sort(), await w.of("shop")], [["t2", "t3", "t4", "t5", "t6"], ["t1"]]);
});

test("another terminal at that address, another space, and labels that only look like it: in none", async () => {
  const w = await world(), { t, r } = w.start(1);
  await until(async () => (await w.of("acme")).includes("t1"));
  const as = (labels) => { const x = w.e.add({ cwd: w.h, argv: ["x"], labels }); x.created_ms = Date.now(); w.e.tell("created", x.address, x); return x.address; };
  as({ "herdr.space": "sp-acme", "herdr.tab": "tb-1" }); // that tab, not that terminal
  as({ "herdr.space": "sp-acme" });
  r.space = "sp-other"; w.write(); // it was dragged into another space, or its label is false
  await until(async () => !(await w.of("acme")).length);
  r.space = "sp-acme"; w.write();
  await until(async () => (await w.of("acme")).length === 1);
  // After a restart of the engine the address is another terminal's.
  Object.assign(t, { created_ms: Date.now() + 5, labels: { "herdr.space": "sp-acme", "herdr.tab": "tb-9" } }); w.e.tell("created", "t1", t);
  await until(async () => !(await w.of("acme")).length);
  assert.deepEqual(await w.opens(r), null);
});

const HC = (process.env.PATH ?? "").split(":").map((d) => `${d}/hc`).find((f) => { try { fs.accessSync(f, fs.constants.X_OK); return true; } catch { return false; } });
const here = (p) => fileURLToPath(new URL(p, import.meta.url));

// The agent is a shell script that says what an agent's reports say: it works, then asks.
test("the real engine and the real background runner, no window: listed, opened, in Needs you, rung, stopped, and gone with its workspace", { ...((!HC || !fs.existsSync("/bin/zsh")) && { skip: "hc or zsh isn't installed" }), timeout: 90000 }, async () => {
  const h = home(), bin = `${h}/bin`, sock = `${h}/e.sock`, name = `p${crypto.randomBytes(3).toString("hex")}`, said = [];
  console.log("HOME of this test:", h);
  const state = (s, more = "") => `printf '\\033]7501;state=${s}:app=claude${more}\\033\\\\'`;
  put(`${bin}/claude`, `#!/bin/sh\n${state("working")}\nsleep 1\n${state("blocked", `:kind=question:msg=${Buffer.from(QUESTION).toString("base64")}`)}\nwhile :; do sleep 1; done\n`);
  // Nothing of the signed-in person's is reached: no window, no notification, no Trash.
  for (const n of ["osascript", "terminal-notifier", "open", "swift", "gh", "herdr-app", "codex", "trash", "gio"]) put(`${bin}/${n}`, "#!/bin/sh\nexit 1\n");
  for (const n of fs.readdirSync(bin)) fs.chmodSync(`${bin}/${n}`, 0o755);
  fs.symlinkSync(HC, `${bin}/hc`); fs.symlinkSync(process.execPath, `${bin}/node`);
  put(`${h}/.zshrc`, `export PATH='${bin}:/usr/bin:/bin'\nPROMPT="%% "\n`);
  put(`${h}/.config/herdr-app/programs.json`, { programs: { claude: { run: ["claude"] } } });
  put(`${h}/.herdr/workspaces/acme/automations/review.md`, "---\nagent: claude\n---\nLook at the footer.\n");
  put(`${h}/.herdr/runner/switch`, "on\n");
  const env = { HOME: h, USER: "ann", SHELL: "/bin/zsh", ZDOTDIR: h, PATH: `${bin}:/usr/bin:/bin`, LANG: "en_US.UTF-8", TERM: "xterm-256color", HC_SESSION: name, HC_SOCKET: sock, HERDR_APP_HOME: `${h}/.config/herdr-app`, XDG_STATE_HOME: `${h}/.local/state`, XDG_CONFIG_HOME: `${h}/.config`, XDG_DATA_HOME: `${h}/.local/share`, XDG_CACHE_HOME: `${h}/.cache` };
  const gone = (p) => Promise.race([p.exitCode !== null || p.signalCode ? null : new Promise((r) => p.on("exit", r)), new Promise((r) => setTimeout(r, 10000).unref())]);
  const engine = spawn(HC, ["serve"], { env, cwd: h, stdio: "ignore" });
  const call = (method, params = {}) => new Promise((ok) => { const s = net.connect(sock); let b = ""; s.on("data", (d) => { b += d; const ls = b.split("\n"); if (ls.length > 2) { s.destroy(); ok(JSON.parse(ls[1])); } }); s.on("error", (e) => ok({ error: String(e) })); s.write(`${JSON.stringify({ jsonrpc: "2.0", id: 0, method: "hello", params: {} })}\n${JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })}\n`); });
  let runner = null, m = null, a = null, beat = null;
  try {
    await until(async () => (await call("terminal.list")).result, 20000);
    runner = spawn(process.execPath, ["--no-warnings", "--import", here("../mods/ws-switcher/runner/register.js"), here("../mods/ws-switcher/runner/main.js")], { env, cwd: h, stdio: ["ignore", "pipe", "pipe"] });
    for (const s of [runner.stdout, runner.stderr]) s.on("data", (d) => said.push(String(d)));
    m = mac(h);
    const l = m.line(), sent = [], fits = { look() {}, stop() {}, off() {}, has: () => false, release: async () => {} };
    const lives = m.reads.chatlive.lives = new Lives({ gate: m.reads.gate, socket: () => sock, refuses: () => null, typing: () => ({ ok: true }), colorsFile: `${h}/colors.json`, fits, chat: m.reads.chatlive, did() {} });
    const sender = { to: {}, worked: true, ready: () => null, project: async () => ({ project: "made", app: "a", key: "k", sender: "s" }), send: async (_f, make) => { const it = await make(); if (it) sent.push(it); return { ok: Boolean(it), why: null, again: null }; } };
    a = new Alerts({ file: `${m.dir}/alerts.json`, home: h, reads: m.reads, lives, phones: () => m.phones, refuses: () => null, sender, log: (...x) => m.logs.push(x.join(" ")), times: { gather: 100, more: 50, asks: 50, slept: 1e9 } });
    a.start(); a.set(true);
    await until(async () => (await m.ask(l, "alerts_here", { fid: "made-up", fresh: true, kinds: { asks: true, specs: true, runs: true, done: true }, off: [], quiet: false, bare: false, may: true, held: false, slowed: null }, BEN)).key);
    beat = setInterval(() => { m.reads.look(); a.look(); }, 100);
    const does = new Does({ gate: m.reads.gate, presses: m.presses, book: { phones: () => m.phones }, dir: m.dir, refuses: () => null, log: () => {} }), autos = new Autos({ reads: m.reads, does, home: h, log: () => {} });
    new Closing({ reads: m.reads, lives, refuses: () => null, socket: () => sock, did() {}, log: () => {} });
    await until(() => said.join("").includes("running (pid"), 20000);
    const runs = () => { try { return JSON.parse(fs.readFileSync(`${h}/.herdr/runner/state.json`, "utf8")).runs; } catch { return []; } };
    const start = async (n) => { const id = { phone: BEN.id, act: String(n).padStart(16, "0") }, at = Date.now(); put(`${h}/.herdr/workspaces/.inbox/${nameOf(id)}.ask`, JSON.stringify({ v: 1, ...id, at, until: at + 8000, workspace: "acme", do: "run", name: "review", text: "" })); return until(() => runs().find((r) => r.ask === nameOf(id) && r.terminal), 20000); };
    const waits = async () => (await m.ask(l, "needs", {}, BEN)).waits.filter((x) => x.kind === "agent"), rings = () => sent.filter((x) => x.kind === "ring").length;

    // Every phone is away: the alerts alone hear of it.
    l.end(); await until(() => !m.reads.on);
    const first = await start(1), made = (await call("terminal.get", { terminal: first.terminal })).result.created_ms;
    const doc = (await call("doc.get", { name: "herdr-app" })).result?.value;
    assert.ok(!(doc?.spaces ?? []).some((s) => s.id === first.space), "nobody wrote its space");
    await until(() => rings() === 1, 20000);
    const back = m.line();
    Object.assign(l, { over: false, said: back.said });
    const row = await until(async () => (await waits())[0]);
    assert.deepEqual([row.ws, row.id, row.made, row.line], ["acme", first.terminal, made, QUESTION]);
    assert.deepEqual((await m.ask(l, "sessions", { ws: "acme" }, BEN)).list.map((s) => [s.id, s.state]), [[first.terminal, "asks"]]);
    assert.deepEqual([await autos.runs.opens(first), autos.runs.over(first).stop], [{ session: first.terminal, made }, { session: first.terminal, made }]);

    // Stop ends it, as any other session.
    const its = { session: first.terminal, made }, { seen } = await m.ask(l, "close_asks", its, BEN);
    const ended = await m.ask(l, "close", { ...its, n: number(), seen }, BEN);
    assert.equal(ended.is, "in", JSON.stringify(ended));
    assert.notEqual((await call("terminal.get", { terminal: first.terminal })).result?.state, "live");

    // Another one, and its workspace is switched off for phones.
    const second = await start(2);
    await until(async () => (await waits()).some((x) => x.id === second.terminal), 20000);
    put(`${h}/off.json`, ["acme"]);
    await until(async () => !(await waits()).length);
    assert.deepEqual([m.reads.sessions.stands(second.terminal), await autos.runs.opens(second), autos.runs.over(second).stop, (await m.ask(l, "sessions", { ws: "shop" }, BEN)).list], ["off", null, null, []]);
  } catch (e) { e.message += `\n${said.join("")}\n${m?.logs.join("\n") ?? ""}`; throw e; } finally {
    clearInterval(beat); a?.stop(); await m?.stop();
    if (runner) { runner.kill(); await gone(runner); }
    await call("server.stop"); await gone(engine);
    assert.ok(engine.exitCode !== null || engine.signalCode, "its engine ended");
    fs.rmSync(h, { recursive: true, force: true });
  }
});
