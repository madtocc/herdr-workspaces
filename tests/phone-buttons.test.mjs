// A workspace's run buttons from a phone (phone/buttons.js, phone/buttonrun.js), on an engine of its own in a made-up home, with no window.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import crypto from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { screen } from "../mods/ws-switcher/phone/buttons.js";
import { readFront } from "../mods/ws-switcher/phone/front.js";
import { sumOfText } from "../mods/ws-switcher/phone/keptexts.js";
import { messageOf, partsOf } from "../mods/ws-switcher/actsigned.js";
import { part as world, PHONES, until } from "./phone-buttons-world.mjs";
import { fits } from "./phone-buttons-fits.mjs";
import { lockName, panelArgv, runsOf } from "../mods/ws-tabs/buttonfacts.js";

const HC = (() => { try { return execFileSync("/bin/sh", ["-c", "command -v hc"], { encoding: "utf8" }).trim(); } catch { return null; } })();
const WORLD = fileURLToPath(new URL("./phone-buttons-world.mjs", import.meta.url));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const put = (f, t) => { fs.mkdirSync(f.replace(/\/[^/]*$/, ""), { recursive: true }); fs.writeFileSync(f, typeof t === "string" ? t : JSON.stringify(t)); };
const num = () => crypto.randomBytes(8).toString("hex");
const MAC = "AAAAC3NzaC1lZDI1NTE5AAAAIAcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcH";

const h = fs.realpathSync(fs.mkdtempSync("/tmp/code-btn.")), state = `${h}/st`, name = `r${num().slice(0, 5)}`, sock = `${state}/herdr-core/${name}/${name}.sock`;
console.log(`# made-up home: ${h}`);
const env = { HOME: h, USER: "ann", SHELL: "/bin/sh", PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8", TERM: "xterm-256color", PS1: "$ ", HC_SESSION: name, XDG_STATE_HOME: state, XDG_CONFIG_HOME: `${h}/.config`, XDG_DATA_HOME: `${h}/.local/share`, XDG_CACHE_HOME: `${h}/.cache` };
for (const ws of ["acme", "blog"]) { fs.mkdirSync(`${h}/work/${ws}/shop/apps/web`, { recursive: true }); put(`${h}/.herdr/workspaces/${ws}/workspace.jsonc`, { name: ws, root: `~/work/${ws}` }); }
put(`${h}/.herdr/phone/hostkey`, `ssh-ed25519 ${MAC}\n`);
const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const point = (() => { const j = publicKey.export({ format: "jwk" }), s = (b) => { const l = Buffer.alloc(4); l.writeUInt32BE(b.length); return Buffer.concat([l, b]); }; return `ecdsa-sha2-nistp256 ${Buffer.concat([s(Buffer.from("ecdsa-sha2-nistp256")), s(Buffer.from("nistp256")), s(Buffer.concat([Buffer.from([4]), Buffer.from(j.x, "base64url"), Buffer.from(j.y, "base64url")]))]).toString("base64")}`; })();
const file = `${h}/.herdr/workspaces/acme/commands.json`, okFile = `${h}/.herdr/workspaces/.run-commands.json`;
const LOOP = "echo up; while :; do sleep 0.2; done";
const set = (commands, allowed = commands) => { put(file, { commands }); put(okFile, Object.fromEntries(allowed.map((b) => [`acme/${b.id}`, b.command]))); };

let engine = null;
const call = (method, params = {}) => new Promise((ok) => { const s = net.connect(sock); let b = ""; s.on("data", (d) => { b += d; const l = b.split("\n"); if (l.length > 2) { s.destroy(); ok(JSON.parse(l[1])); } }); s.on("error", () => ok({})); s.write(`${JSON.stringify({ jsonrpc: "2.0", id: 0, method: "hello", params: {} })}\n${JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })}\n`); });
const live = async () => ((await call("terminal.list")).result?.terminals ?? (await call("terminal.list")).result ?? []).filter((t) => t.state === "live" && t.labels?.["ws.run"]);
const parts = [];
const part = async (o) => { const p = await world({ h, sock, env, point }, o); parts.push(p); return p; };
const shop = async (p) => (await until(async () => { const l = await p.ask("buttons"); return l.places?.root && l; })).places.root.place;
const signed = (over) => { const b = messageOf({ do: "button", ws: "acme", mac: MAC, phone: PHONES[0].id, at: Date.now(), n: num(), ...over }), d = crypto.sign("sha256", b, privateKey); return { do: "start", text: b.toString("base64"), sig: d.toString("base64") }; };
const clear = async () => { for (const t of await live()) await call("terminal.kill", { terminal: t.address }); await until(async () => !(await live()).length); };

test.before(async () => {
  if (!HC) return;
  engine = spawn(HC, ["serve"], { env, cwd: h, stdio: "ignore" });
  await until(async () => (await call("terminal.list")).result);
});
test.after(async () => {
  for (const p of parts) p.over();
  if (engine) { await call("server.stop"); await Promise.race([new Promise((r) => (engine.exitCode === null ? engine.on("exit", r) : r())), pause(10000)]); }
  fs.rmSync(h, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const it = (what, fn) => test(what, { skip: !HC && "no hc here", timeout: 60000 }, async () => { try { await fn(); } finally { await Promise.all(parts.splice(0).map((p) => p.over())); await clear(); } });

// A press that fails right away, once it has: until then it runs, and a busy Mac takes its time. The same press again only asks.
const failed = (p, a) => until(async () => { const r = await p.ask("button_do", a); return (r.is !== "in" || r.run?.state === "failed") && r; });
const WEB = { id: "web", name: "Web", command: LOOP, folderMode: "space" };
it("one is listed, started, stopped and started again", async () => {
  set([WEB, { id: "docs", name: "Docs", command: "pwd; exit 3", folderMode: "fixed", folder: "shop" }, { id: "no" }]);
  const p = await part(), place = await shop(p), l = await p.ask("buttons");
  assert.deepEqual(l.buttons.map((b) => [b.button, b.mode, b.allowed, b.runs.length]), [["web", "space", true, 0], ["docs", "fixed", true, 0]]);
  assert.equal(l.skipped, 1);
  const act = num(), a = { act, button: "web", do: "start", place, seen: l.buttons[0].sum }, r = await p.ask("button_do", a);
  assert.equal(r.is, "in", JSON.stringify([r, p.logs]));
  assert.equal(r.run.state, "runs");
  assert.equal(r.run.place, place);
  assert.equal((await p.ask("button_do", a)).is, "in", "the same press");
  assert.equal((await live()).length, 1);
  assert.equal((await p.ask("button_do", { ...a, act: num() })).why, "runs");
  const { session, made } = r.run, page = await p.ask("button", { button: "web", place });
  assert.equal(page.run.state, "runs");
  assert.deepEqual(await p.ask("button", { button: "web", session, made }), page, "by its terminal alone");
  const g = await p.ask("button_do", { act: num(), button: "web", do: "again", session, made, seen: page.seen });
  assert.equal(g.is, "in", JSON.stringify([g, p.logs]));
  assert.notEqual(g.run.session, session);
  assert.deepEqual((await until(async () => { const x = await live(); return x.length === 1 && x; })).map((t) => t.address), [g.run.session]);
  const s = await p.ask("button_do", { act: num(), button: "web", do: "stop", session: g.run.session, made: g.run.made });
  assert.equal(s.is, "in", JSON.stringify([s, p.logs]));
  assert.equal(s.run.state, "ended");
  assert.ok(!JSON.stringify([l, r, page, g, s]).includes(h), "no path in an answer");
  // One that fails at once was started all the same, and its page has what it said.
  const b = { act: num(), button: "docs", do: "start", seen: l.buttons[1].sum }, f = await failed(p, b);
  assert.deepEqual([f.is, f.run.code], ["in", 3]);
  assert.ok((await p.ask("button", { button: "docs" })).lines.length);
});

it("whoever follows hears of a start right behind the list", async () => {
  set([WEB]);
  const p = await part(), place = await shop(p), told = [];
  p.gate.nudge = (what, ws) => told.push(`${what} ${ws}`);
  const l = await p.ask("buttons", { follow: true });
  await p.ask("button_do", { act: num(), button: "web", do: "start", place, seen: l.buttons[0].sum });
  await until(() => told.includes("buttons acme"), 2500);
  await pause(2200);
  const n = told.length;
  await pause(1500);
  assert.equal(told.length, n, "and of nothing while nothing changes");
});
it("a window's start and a phone's never both run, and two phones start one", async () => {
  set([WEB]);
  const p = await part(), place = await shop(p), seen = (await p.ask("buttons")).buttons[0].sum, held = await p.lock("acme", lockName("web"), "window");
  assert.equal((await p.ask("button_do", { act: num(), button: "web", do: "start", place, seen })).why, "busy");
  await held.free();
  const both = await Promise.all(PHONES.map((ph) => p.ask("button_do", { act: num(), button: "web", do: "start", place, seen }, ph)));
  assert.equal(both.filter((r) => r.is === "in").length, 1, JSON.stringify(both));
  assert.equal((await live()).length, 1);
});

it("only the command that was shown runs, also a signed one", async () => {
  set([{ ...WEB, command: "sleep 30" }], []);
  const p = await part(), place = await shop(p), a = await p.ask("button", { button: "web", place });
  assert.equal(a.sign, true);
  const sign = (o = {}) => signed({ item: "web", seen: a.seen, command: sumOfText(a.command), place, ...o });
  assert.equal((await p.ask("button_do", { act: num(), button: "web", do: "start", place, seen: a.seen })).why, "allow");
  assert.equal((await p.ask("button_do", { ...sign(), sig: "AAAA" })).why, "signature");
  put(file, { commands: [{ ...WEB, command: "sleep 31" }] });
  const c = await p.ask("button_do", sign());
  assert.deepEqual([c.why, c.now.command], ["changed", "sleep 31"]);
  assert.equal(fs.readFileSync(okFile, "utf8"), "{}");
  put(file, { commands: [{ ...WEB, command: "sleep 30" }] });
  // It changes between the look and the start: what was compared runs.
  const real = p.run.texts.put.bind(p.run.texts);
  p.run.texts.put = (t) => { put(file, { commands: [{ ...WEB, command: "sleep 32" }] }); return real(t); };
  const r = await p.ask("button_do", sign());
  assert.equal(r.is, "in", JSON.stringify([r, p.logs]));
  assert.deepEqual(JSON.parse(fs.readFileSync(okFile, "utf8")), { "acme/web": "sleep 30" });
  assert.ok((await live())[0].argv.includes("sleep 30"));
  assert.equal(p.looked.at(-1).how, "allow");
});

it("ended in the middle: in once, or never", async () => {
  set([WEB]);
  const p = await part(), place = await shop(p), seen = (await p.ask("buttons")).buttons[0].sum, act = num();
  // It ends right behind the ask: the terminal is there, and nobody heard it.
  const dial = p.buttons.dial.bind(p.buttons);
  p.buttons.dial = async () => { const w = await dial(), c = w.call.bind(w); w.call = async (m, a, t) => { const r = await c(m, a, t); return m === "terminal.run" ? new Promise(() => {}) : r; }; return w; };
  p.ask("button_do", { act, button: "web", do: "start", place, seen });
  await until(async () => (await live()).length === 1);
  await p.over();
  const q = await part();
  assert.equal((await q.ask("act_did", { act })).is, "in");
  assert.equal((await live()).length, 1);
  await clear();
  // It ends before the ask.
  const late = num();
  q.buttons.dial = async () => { const w = await dial(), c = w.call.bind(w); w.call = (m, a, t) => (m === "terminal.run" ? new Promise(() => {}) : c(m, a, t)); return w; };
  const was = q.does.presses.write.bind(q.does.presses);
  let begun = false;
  q.does.presses.write = (x) => { was(x); begun ||= x.act === late && x.state === "begun"; };
  q.ask("button_do", { act: late, button: "web", do: "start", place, seen });
  await until(() => begun);
  await q.over();
  const r = await part({ now: () => Date.now() + 11000 });
  assert.equal((await r.ask("act_did", { act: late })).is, "never");
  assert.equal((await live()).length, 0);
});

for (const [when, is] of [["after", "in"], ["before", "never"]]) it(`its program is killed right ${when} the engine was asked: ${is}, and the button is free again`, async () => {
  set([WEB]);
  const p = await part({ now: () => Date.now() + 11000 }), place = await shop(p), seen = (await p.ask("buttons")).buttons[0].sum, act = num();
  const w = spawn(process.execPath, [WORLD, h, sock, JSON.stringify(env), JSON.stringify({ act, button: "web", do: "start", place, seen }), when], { stdio: ["ignore", "pipe", "inherit"] });
  assert.equal(String(await new Promise((r) => w.stdout.once("data", r))), "now\n");
  w.kill("SIGKILL");
  await new Promise((r) => w.once("close", r));
  const q = await part({ now: () => Date.now() + 11000 });
  assert.equal((await q.ask("act_did", { act })).is, is);
  assert.equal((await live()).length, is === "in" ? 1 : 0);
  await clear();
  await until(() => !q.gate.sessionAt("t1", 0));
  assert.equal((await q.ask("button_do", { act: num(), button: "web", do: "start", place, seen })).is, "in");
  assert.equal((await live()).length, 1);
});

it("a stop ends what ignores Ctrl+C and TERM, and never the shell", async () => {
  set([{ ...WEB, command: "trap '' INT TERM; while :; do sleep 0.1; done" }]);
  const p = await part(), place = await shop(p), seen = (await p.ask("buttons")).buttons[0].sum, sent = [], real = p.run.signal;
  p.run.signal = (g, s) => { sent.push([g, s]); real(g, s); };
  const r = await p.ask("button_do", { act: num(), button: "web", do: "start", place, seen });
  await pause(500);
  const pid = (await live())[0].pid, stop = () => p.ask("button_do", { act: num(), button: "web", do: "stop", session: r.run.session, made: r.run.made });
  assert.equal((await stop()).is, "in");
  assert.deepEqual(sent.map(([, s]) => s), ["SIGTERM", "SIGKILL"]);
  assert.ok(sent.every(([g]) => g !== pid && g > 1));
  assert.equal((await stop()).is, "in");
  assert.equal(sent.length, 2, "its shell is in front now");
  assert.equal((await live()).length, 1);
});

it("a workspace that's off has no button anywhere, and nothing of it starts", async () => {
  set([WEB, { id: "far", name: "Far", command: "true", folderMode: "fixed", folder: "~/work/blog/shop" }]);
  const p = await part({ off: ["blog"] }), place = await shop(p), l = await p.ask("buttons");
  assert.deepEqual(l.buttons.map((b) => b.button), ["web"]);
  assert.equal(l.skipped, undefined);
  assert.equal((await p.ask("button", { button: "far" })).state, "gone");
  assert.equal((await p.ask("button_do", { act: num(), button: "far", do: "start", seen: "0".repeat(64) })).why, "gone");
  // It goes off between the press and the deed.
  const { b } = { b: p.does.still.bind(p.does) };
  p.does.still = (...a) => { p.offs.add("acme"); return b(...a); };
  assert.equal((await p.ask("button_do", { act: num(), button: "web", do: "start", place, seen: l.buttons[0].sum })).error, "not_there");
  assert.equal((await live()).length, 0);
});

it("a folder that isn't there runs nothing", async () => {
  set([{ ...WEB, subfolder: "gone" }, { ...WEB, id: "out", subfolder: "../blog" }]);
  const p = await part(), place = await shop(p), l = await p.ask("buttons");
  for (const b of l.buttons) assert.equal((await p.ask("button_do", { act: num(), button: b.button, do: "start", place, seen: b.sum })).why, "folder");
  assert.equal((await p.ask("button", { button: "web", place })).there, false);
});

// --- who else is at it: the bar's window, the person at the Mac, the engine ---
const SH = fileURLToPath(new URL("../mods/ws-tabs/runbutton.sh", import.meta.url));
const byWindow = async (b = WEB) => (await call("terminal.run", { argv: panelArgv(b.command, SH, 1), cwd: `${h}/work/acme`, keep: true, no_parent: true, labels: { "ws.drawer": "acme", "ws.run": `acme/${b.id}`, "ws.run.at": `${h}/work/acme` } })).result;
const running = async () => (await live()).filter((t) => t.foreground && t.foreground.pid !== t.pid).length;
const settled = async () => { await pause(1200); return running(); };
it("a window's start that ends right before the phone gets the lock is seen", async () => {
  set([WEB]);
  const p = await part(), place = await shop(p), seen = (await p.ask("buttons")).buttons[0].sum, real = p.run.lock;
  p.run.lock = async (...a) => { await byWindow(); await until(async () => (await live()).length === 1); return real(...a); };
  assert.equal((await p.ask("button_do", { act: num(), button: "web", do: "start", place, seen })).why, "runs");
  assert.equal((await live()).length, 1);
});
it("a stop and an again of a run the engine hasn't seen running yet", async () => {
  set([WEB]);
  const p = await part(), place = await shop(p), seen = (await p.ask("buttons")).buttons[0].sum;
  assert.ok(place);
  for (const what of ["stop", "again", "stop", "again"]) {
    const t = await byWindow();
    const r = await p.ask("button_do", { act: num(), button: "web", do: what, session: t.address, made: t.created_ms, ...(what === "again" && { seen }) });
    assert.equal(r.is, "in", JSON.stringify([r, p.logs]));
    assert.equal(await settled(), what === "again" ? 1 : 0, what);
    await clear();
  }
});
it("what the person started in an ended run's terminal is left alone", async () => {
  const quick = { ...WEB, id: "quick", name: "Quick", command: "true" };
  set([quick]);
  const p = await part(), place = await shop(p), seen = (await p.ask("buttons")).buttons[0].sum, sent = [];
  p.run.signal = (...a) => sent.push(a);
  const { run } = await p.ask("button_do", { act: num(), button: "quick", do: "start", place, seen }), its = { button: "quick", session: run.session, made: run.made };
  const wire = await p.buttons.dial(), st = await wire.still(run.session);
  await pause(500);
  st.write(Buffer.from("sleep 777\r"));
  await until(async () => await running() === 1);
  await until(() => p.reads.engine.terminals.get(run.session)?.front !== p.reads.engine.terminals.get(run.session)?.pid);
  assert.deepEqual((({ state, code }) => [state, code])((await p.ask("buttons")).buttons[0].runs[0]), ["ended", 0]);
  assert.equal((await p.ask("button_do", { act: num(), do: "stop", ...its })).is, "in");
  const g = await p.ask("button_do", { act: num(), do: "again", ...its, seen });
  assert.equal(g.is, "in", JSON.stringify([g, p.logs]));
  assert.notEqual(g.run.session, run.session);
  assert.equal(await settled(), 1, "it runs on");
  assert.deepEqual(sent, []);
  wire.close();
});
it("a stop sends nothing more once the engine is gone", async () => {
  set([WEB]);
  const p = await part(), place = await shop(p), seen = (await p.ask("buttons")).buttons[0].sum, sent = [], dial = p.buttons.dial.bind(p.buttons);
  const { run } = await p.ask("button_do", { act: num(), button: "web", do: "start", place, seen });
  p.run.signal = (...a) => sent.push(a);
  p.run.front = () => ({ look: async () => ({ group: 999999, shell: false }) });
  p.buttons.dial = async () => { const w = await dial(), still = w.still.bind(w); w.still = async (...a) => { const s = await still(...a); s.write = () => setTimeout(() => w.close(), 50); return s; }; return w; };
  assert.equal((await p.ask("button_do", { act: num(), button: "web", do: "stop", session: run.session, made: run.made })).is, "never");
  assert.deepEqual(sent, []);
});
test("nobody can tell what's in front once a terminal's own program is gone", () => {
  assert.equal(readFront("  900   900   900 vim notes", 500), null);
  assert.equal(readFront("  500   500   900 -zsh\n  900   900   900 vim notes", 500).group, 900);
});
it("a start the engine never answered is unsure until the engine has listed anew", async () => {
  set([WEB]);
  let skew = 0;
  const p = await part({ now: () => Date.now() + skew }), place = await shop(p), seen = (await p.ask("buttons")).buttons[0].sum, act = num(), dial = p.buttons.dial.bind(p.buttons), { engine } = p.reads, list = engine.list.bind(engine);
  engine.list = async () => {};
  p.buttons.dial = async () => { const w = await dial(), c = w.call.bind(w); w.call = (m, a, t) => (m === "terminal.run" ? Promise.reject(Object.assign(new Error("late"), { kind: "late" })) : c(m, a, t)); return w; };
  assert.equal((await p.ask("button_do", { act, button: "web", do: "start", place, seen })).is, "running");
  skew = 15000;
  assert.equal((await p.ask("act_did", { act })).is, "running");
  await list();
  assert.equal((await p.ask("act_did", { act })).is, "running", "a moment more");
  skew += 1100;
  assert.equal((await p.ask("act_did", { act })).is, "never");
});
it("nobody who follows is told when something happens in a workspace that's off", async () => {
  const far = { ...WEB, id: "far", name: "Far", folderMode: "fixed", folder: "~/work/blog/shop" };
  set([WEB, far]);
  const p = await part({ off: ["blog"] }), told = [];
  await shop(p);
  await p.ask("buttons", { follow: true });
  p.gate.nudge = (what, ws) => told.push(`${what} ${ws}`);
  const all = { "acme/web": LOOP, "acme/far": "old", "blog/deploy": "make deploy" };
  put(okFile, all);
  await byWindow(far);
  await pause(2500);
  assert.deepEqual(told, []);
  put(okFile, { ...all, "acme/web": "old" });
  await until(() => told.includes("buttons acme"), 2500);
});
test("a lock's name fits a file's, and is another one for each button", () => {
  const a = lockName("ü".repeat(200)), b = lockName(`${"ü".repeat(199)}o`);
  assert.ok(a.length < 200 && a !== b && a === lockName("ü".repeat(200)));
  assert.equal(lockName("web 1"), "run-web%201");
});

// --- each answer that the app was built against, made for real ---
const seed = { id: "seed-db", name: "Seed DB", command: "sleep 30\nsleep 31", folderMode: "space" }, keyed = { id: "sync", name: "Sync", command: "API_KEY=q8Zr4LmT9wXc2VbN7kPd1Hs sleep 1", folderMode: "space" };
const start = (p, place, o) => p.ask("button_do", { act: num(), button: "web", do: "start", place, ...o });
it("the list and the page answer as the contract has it", async () => {
  set([{ ...WEB, subfolder: "apps/web" }, seed, { id: "docs", name: "Docs", command: "pwd", folderMode: "fixed", folder: "/usr/share" }, keyed], [WEB, { id: "sync", command: "sleep 9" }, { id: "docs", command: "pwd" }]);
  const p = await part(), root = await shop(p), l = await p.ask("buttons");
  fs.mkdirSync(`${h}/work/acme/apps/web`, { recursive: true });
  const place = root, by = (id) => l.buttons.find((b) => b.button === id), page = (button, o = {}) => p.ask("button", { button, place, ...o });
  assert.equal((await start(p, place, { seen: by("web").sum })).is, "in");
  await p.ask("button_do", { act: num(), button: "docs", do: "start", seen: by("docs").sum });
  fits("buttons.usual", await p.ask("buttons"));
  fits("button.usual", await page("web"));
  fits("button.not-allowed", await page("seed-db"));
  fits("button.no-place", await p.ask("button", { button: "web" }));
  fits("button.gone", await page("old"));
  fits("button.dots", (({ was, ...r }) => { assert.equal(was, "sleep 9"); return r; })(await page("sync")));
  const shown = await page("sync", { show: true });
  assert.ok(shown.command.includes("q8Zr4LmT9wXc2VbN7kPd1Hs") && shown.seen);
  assert.equal(p.looked.filter((x) => x.what === "show").length, 1);
  const out = await p.ask("button", { button: "docs" });
  assert.equal(out.folder.name, "share");
  fits("button.folder-outside", (({ run: _r, lines: _l, ...r }) => r)(out));
  put(okFile, { "acme/web": LOOP, "acme/seed-db": "sleep 1" });
  fits("button.changed-since", await page("seed-db"));
  set([{ ...seed, command: "echo a\u202eb" }], []);
  assert.equal(fits("button.odd", await page("seed-db")).odd, 1);
  set([{ ...seed, command: `echo ${"x".repeat(101 * 1024)}` }], []);
  fits("button.long", await page("seed-db"));
  set([{ ...WEB, subfolder: "nowhere" }]);
  fits("button.folder-gone", (({ run: _r, ...r }) => r)(await page("web")));
  put(file, '{\n"commands": [\n{ "id": "web" "name": "Web" }\n] }');
  fits("button.broken", await page("web"));
  fits("buttons.broken", await p.ask("buttons"));
  fits("button_do.no-broken", await start(p, place, { seen: by("web").sum }));
  set([WEB, { id: "x" }]);
  fits("buttons.skipped", await p.ask("buttons"));
  assert.equal((await p.ask("buttons", { ws: "kitchen" })).error, "not_there");
  assert.deepEqual((await p.ask("buttons", { ws: "blog" })).buttons, []);
});
it("a press answers as the contract has it", async () => {
  set([WEB, { ...WEB, id: "bad", name: "Bad", command: "for i in 1 2 3; do echo $i; done; exit 1" }], [WEB, { id: "bad", command: "for i in 1 2 3; do echo $i; done; exit 1" }]);
  const p = await part(), place = await shop(p), l = await p.ask("buttons"), seen = l.buttons[0].sum, act = num();
  const r = fits("button_do.start", await start(p, place, { act, seen }));
  fits("act_did.button-in", await p.ask("act_did", { act }));
  fits("button_do.no-number", await start(p, place, { act, seen: "0".repeat(64) }));
  fits("button_do.no-runs", await start(p, place, { seen }));
  fits("button_do.start-ended-at-once", await failed(p, { act: num(), button: "bad", do: "start", place, seen: l.buttons[1].sum }));
  fits("button.failed", await p.ask("button", { button: "bad", place }));
  fits("button_do.no-gone", await start(p, place, { button: "old", seen }));
  fits("button_do.no-changed", await start(p, null, { place: (await p.ask("buttons")).places.root.place, button: "bad", seen: "0".repeat(64) }));
  const { session, made } = r.run, stop = (o) => p.ask("button_do", { act: num(), button: "web", do: "stop", session, made, ...o });
  fits("button_do.no-stop-gone", await stop({ made: made + 1 }));
  p.run.wait = 20;
  const slow = num(), first = await stop({ act: slow });
  fits("button_do.stop-running", first);
  p.run.wait = undefined;
  await until(async () => (await p.ask("act_did", { act: slow })).is === "in");
  fits("button_do.stop", await stop());
  const page = await p.ask("button", { button: "web", place });
  fits("button_do.again", await p.ask("button_do", { act: num(), button: "web", do: "again", session, made, seen: page.seen }));
  fits("act_did.button-never", await p.ask("act_did", { act: num() }));
  await call("terminal.kill", { terminal: session });
});
it("what goes wrong answers as the contract has it", async () => {
  set([WEB, seed], [WEB]);
  const p = await part(), place = await shop(p), seen = (await p.ask("buttons")).buttons[0].sum, dial = p.buttons.dial.bind(p.buttons);
  const refusing = async () => { const w = await dial(), c = w.call.bind(w); w.call = (m, a, t) => (m === "terminal.run" ? Promise.reject(Object.assign(new Error("no"), { kind: "refused" })) : c(m, a, t)); return w; };
  const s = await p.ask("button", { button: "seed-db", place }), sign = (o = {}) => signed({ item: "seed-db", seen: s.seen, command: sumOfText(s.command), place, ...o });
  fits("button_do.no-allow", await start(p, place, { button: "seed-db", seen: s.seen }));
  fits("button_do.allow-signature", await p.ask("button_do", { ...sign(), sig: "AAAA" }));
  fits("button_do.allow-clock", await p.ask("button_do", sign({ at: Date.now() - 400000 })));
  fits("button_do.allow-changed", await p.ask("button_do", sign({ command: "0".repeat(64) })));
  p.buttons.dial = async () => { throw new Error("nobody"); };
  fits("button_do.no-engine", await start(p, place, { seen }));
  p.buttons.dial = refusing;
  fits("button_do.allow-no-engine", await p.ask("button_do", sign()));
  p.buttons.dial = dial;
  put(okFile, { "acme/web": LOOP });
  fits("button_do.allow", await p.ask("button_do", sign()));
  let { session, made } = (await start(p, place, { seen })).run;
  const again = () => p.ask("button_do", { act: num(), button: "web", do: "again", session, made, seen });
  const { signal } = p.run;
  p.run.signal = () => {};
  const front = p.run.front;
  p.run.front = () => ({ look: async () => ({ group: 999999, shell: false }) });
  p.buttons.dial = async () => { const w = await dial(), still = w.still.bind(w); w.still = async (...x) => Object.assign(await still(...x), { write() {} }); return w; };
  fits("button_do.no-stayed", await p.ask("button_do", { act: num(), button: "web", do: "stop", session, made }));
  Object.assign(p.run, { signal, front });
  p.buttons.dial = dial;
  ({ session, made } = (await again()).run);
  p.buttons.dial = refusing;
  fits("button_do.again-only-stopped", await again());
  p.buttons.dial = dial;
  const write = p.does.presses.write;
  p.does.presses.write = () => { throw Object.assign(new Error("full"), { syscall: "write", code: "ENOSPC" }); };
  fits("button_do.no-write", await start(p, place, { seen }));
  p.does.presses.write = write;
  set([{ ...WEB, subfolder: "nowhere" }]);
  fits("button_do.no-folder", await start(p, place, { seen: (await p.ask("buttons")).buttons[0].sum }));
});
test("what's signed for a run button is what the app makes", () => {
  const V = JSON.parse(fs.readFileSync(new URL("./phone-buttons-vectors.json", import.meta.url), "utf8")), un = (x) => Buffer.from(x.text, "base64");
  assert.ok(V.good.length && V.bad.length);
  for (const x of V.good) { assert.deepEqual(partsOf(un(x)), x.parts, x.name); assert.ok(messageOf(x.parts).equals(un(x)), x.name); }
  for (const x of V.bad) assert.equal(partsOf(un(x)), null, x.name);
});

test("a run from a phone counts in the space at its folder", () => {
  const t = { address: "t1", state: "live", pid: 1, labels: { "ws.run": "acme/web", "ws.run.at": "/w/shop" } };
  assert.equal(runsOf([t], "acme", WEB, "s1", {}, "/w/shop").length, 1);
  assert.equal(runsOf([t], "acme", WEB, "s1", {}, "/w/blog").length, 0);
  assert.equal(runsOf([{ ...t, labels: { ...t.labels, "ws.run.space": "s2" } }], "acme", WEB, "s1", {}, "/w/shop").length, 0);
});
test("a screen's last lines have no colours and no keys", () => {
  const r = screen(`\x1b[31mred\x1b[0m\n\n${"x\n".repeat(50)}token=ghp_${"a1B2".repeat(9)}\n`);
  assert.equal(r.lines.length, 40);
  assert.equal(r.cut, true);
  assert.ok(!JSON.stringify(r).includes("a1B2"));
});
