// One case of once-engine.test.mjs: the automations' own runner under the background runner's stand-ins, in a home of its
// own, with the clock set by the case. Scripts and checks run for real there; a tab is the case's own open().
import { mock } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync, readdirSync, symlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setShared, shared } from "herdr";
import { Runner } from "../mods/ws-switcher/automations.js";
import { loadDefs } from "../mods/ws-switcher/defs.js";
import { pauseText } from "../mods/ws-switcher/pausefacts.js";

const HOME = process.env.HOME, WS = join(HOME, ".herdr/workspaces");
const at = (s) => new Date(`2026-12-28T${s}`).getTime();
let clock = false;
const set = (t) => { if (clock) mock.timers.setTime(t); else { clock = true; mock.timers.enable({ apis: ["Date"], now: t }); } };
const write = (f, text) => { mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, text); };
const fileOf = (ws, name) => (ws === "*" ? join(HOME, `.herdr/automations/${name}.md`) : join(WS, ws, `automations/${name}.md`));
const auto = (ws, name, front, body = "echo ran") => write(fileOf(ws, name), `---\n${Object.entries({ run: "shell", ...front }).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n")}\n---\n${body}\n`);
const text = (name, ws = "acme") => readFileSync(fileOf(ws, name), "utf8");
const isOff = (name, ws) => /^enabled: false$/m.test(text(name, ws));
for (const ws of ["acme", "blog"]) {
  mkdirSync(join(HOME, "work", ws), { recursive: true });
  write(join(WS, ws, "workspace.jsonc"), JSON.stringify({ name: ws, root: `~/work/${ws}`, folders: [] }));
}
const said = join(HOME, "said"); // what a check prints: this file, while it's there
const CHECK = `cat ${said} 2>/dev/null || true`;

async function runner({ slots = 2, open = null, presets = [] } = {}) {
  const jobs = new Set(), cx = { notify() {}, spawn(f) { const p = Promise.resolve(f(cx)).finally(() => jobs.delete(p)); jobs.add(p); } };
  const r = new Runner({ featureOn: () => true, presetsFor: () => presets, automationSetting: () => slots, ...(open ? { open } : {}) });
  r.watchFiles = () => {};
  const settle = async () => { for (let i = 0; i < 3; i++) { while (jobs.size) await Promise.all(jobs); await new Promise((ok) => setImmediate(ok)); } await r.store.turn; };
  const load = async (allow = true) => {
    setShared("workspaces.defs", await loadDefs());
    await r.load(cx);
    if (allow) for (const [ws, autos] of Object.entries(r.list)) for (const a of autos) { r.state.allowed[r.akey(ws, a)] = a.check; r.state.allowedScripts[r.akey(ws, a)] = a.body; }
    await r.load(cx); await settle();
  };
  const step = async (t) => { if (t) set(t); r.tick(cx); await settle(); };
  const until = async (t) => { while (Date.now() + 30e3 < t) await step(Date.now() + 30e3); await step(t); };
  const ran = (name, ws = "acme") => r.state.runs.filter((x) => x.ws === ws && x.name === name && x.status === "started").length;
  const shown = (name, ws = "acme") => shared("workspaces.automations")[ws].find((a) => a.name === name);
  const fire = async (name, how = {}, ws = "acme", wait = true) => { r.fire(cx, ws, r.find(ws, name), "It came", {}, how); if (wait) await settle(); };
  await load();
  return { r, cx, load, step, until, ran, shown, fire, settle, notes: (name) => r.state.runs.filter((x) => x.name === name).map((x) => `${x.status}: ${x.note ?? x.summary ?? ""}`) };
}
const failing = (message, more = {}) => async () => { throw Object.assign(new Error(message), more); };
const NOW = { terminal: true }; // a script in a tab: the case's open() is asked for it

const CASES = {
  async "AC1 AC2 AC5: it stays on while its check prints nothing or fails, and is off at its first start"() {
    set(at("14:00:10"));
    auto("acme", "wait", { when: "every 1m", once: true, check: CHECK });
    const e = await runner(), before = text("wait");
    await e.until(at("14:05:00"));
    assert.equal(e.ran("wait"), 0);
    auto("acme", "wait", { when: "every 1m", once: true, check: "echo no >&2; exit 3" }); await e.load();
    await e.until(at("14:08:00"));
    assert.equal(e.ran("wait"), 0);
    assert.match(e.notes("wait")[0], /^failed: Its check failed/);
    auto("acme", "wait", { when: "every 1m", once: true, check: CHECK }); await e.load();
    assert.equal(text("wait"), before);
    write(said, "approved");
    await e.until(at("14:20:00"));
    assert.equal(e.ran("wait"), 1);
    assert.equal(text("wait"), before.replace("\n---\necho", "\nenabled: false\n---\necho"));
    await e.load();
    assert.equal(e.shown("wait").enabled, false);
    assert.equal(typeof e.shown("wait").ranOnce, "number");
  },
  async "AC2: without a check, the first time or event is its run"() {
    set(at("14:00:10"));
    auto("acme", "clock", { when: "daily 14:05", once: true }); auto("acme", "start", { when: "startup", once: true });
    const e = await runner();
    await e.until(at("14:06:00"));
    assert.deepEqual([e.ran("clock"), e.ran("start"), isOff("clock"), isOff("start")], [1, 1, true, true]);
    set(at("23:00:00")); const again = await runner(); await again.step();
    assert.equal(again.ran("start"), 1);
  },
  async "AC3 F1: two events at the same moment start one run"() {
    set(at("14:00:10"));
    auto("acme", "card", { when: "task enters review", once: true, check: "echo yes" });
    for (const n of ["a", "b", "c"]) write(join(WS, `acme/tasks/${n}.md`), `---\nid: ${n}\ntitle: ${n}\nstatus: todo\n---\n`);
    const e = await runner();
    for (const n of ["a", "b", "c"]) write(join(WS, `acme/tasks/${n}.md`), `---\nid: ${n}\ntitle: ${n}\nstatus: review\n---\n`);
    e.r.boardCheck("acme", e.cx); await e.settle();
    assert.deepEqual([e.ran("card"), isOff("card")], [1, true]);
  },
  async "AC3 F5: one waiting for a slot doesn't start after another did, and says it was turned off"() {
    set(at("14:00:10"));
    auto("acme", "wait", { when: "agent done", once: true, ...NOW });
    let opened = 0;
    const e = await runner({ open: async () => ({ terminal: `t${++opened}`, tab: `b${opened}`, space: "s" }) });
    e.r.free = () => false;
    await e.fire("wait", { key: "t1" }); await e.fire("wait", { key: "t2" });
    assert.deepEqual([opened, isOff("wait"), e.r.waitQueue.length], [0, false, 2]);
    delete e.r.free;
    await e.step(at("14:00:20"));
    assert.deepEqual([opened, isOff("wait"), e.r.waitQueue.length], [1, true, 0]);
    assert.ok(e.notes("wait").includes("skipped: It was turned off while it waited."), e.notes("wait").join("\n"));
  },
  async "AC4: a waiting run that's cancelled, or lost in a restart, leaves it on, and the same answer starts it"() {
    set(at("14:00:10"));
    write(said, "same");
    auto("acme", "wait", { when: "every 1m", once: true, check: CHECK });
    let e = await runner();
    e.r.free = () => false;
    await e.step(at("14:01:20"));
    e.r.cancel(e.r.waitQueue[0].id);
    assert.equal(isOff("wait"), false);
    await e.step(at("14:03:20"));
    assert.equal(e.r.waitQueue.length, 1); // asked again, though it printed the same
    e = await runner();
    assert.equal(isOff("wait"), false);
    await e.until(at("14:06:00"));
    assert.deepEqual([e.ran("wait"), isOff("wait")], [1, true]);
  },
  async "AC4: not allowed yet, or signed out: it stays on"() {
    set(at("14:00:10"));
    auto("acme", "script", { when: "every 1m", once: true });
    write(fileOf("acme", "agent"), "---\nwhen: every 1m\nonce: true\nagent: claude\n---\nLook.\n");
    write(join(HOME, ".herdr/accounts.json"), JSON.stringify({ version: 1, agents: { claude: { default: "main", accounts: [] } } }));
    const e = await runner();
    e.r.state.allowedScripts = {};
    e.r.authLook = async () => ({ go: false, agent: "claude", account: "main", label: "main", why: "signed_out", note: "Signed out." });
    await e.step(at("14:01:20"));
    assert.deepEqual([e.ran("script"), e.ran("agent"), isOff("script"), isOff("agent")], [0, 0, false, false]);
    assert.match(e.notes("agent")[0], /^needs_auth/);
  },
  async "AC4 F10: paused when it comes, it stays on, and that doesn't start it afterwards"() {
    set(at("14:00:10"));
    auto("acme", "clock", { when: "daily 14:05,15:05", once: true });
    const e = await runner();
    write(join(WS, "acme/.paused.json"), pauseText({ from: at("14:00:10"), until: at("14:30:00") })); await e.load();
    await e.until(at("14:40:00"));
    assert.deepEqual([e.ran("clock"), isOff("clock")], [0, false]);
    await e.until(at("15:06:00"));
    assert.deepEqual([e.ran("clock"), isOff("clock")], [1, true]);
  },
  async "AC4 AC5 F3: its tab can't be opened: on again, and the next check starts it on the same answer"() {
    set(at("14:00:10"));
    write(said, "same");
    auto("acme", "wait", { when: "every 1m", once: true, check: CHECK, ...NOW });
    let works = false, seen = null;
    const e = await runner({ open: async (...x) => { seen = isOff("wait"); if (!works) return failing("no room")(); return { terminal: "t1", tab: "b1", space: "s" }; } });
    const before = text("wait");
    await e.step(at("14:01:20"));
    assert.equal(seen, true); // off in its file before anything opened
    assert.deepEqual([text("wait"), e.ran("wait"), e.shown("wait").enabled, e.shown("wait").ranOnce], [before, 0, true, undefined]);
    assert.match(e.notes("wait")[0], /^failed: no room$/);
    works = true;
    await e.step(at("14:02:30"));
    assert.deepEqual([e.ran("wait"), isOff("wait")], [1, true]);
  },
  async "F3: a script whose shell isn't there is on again too"() {
    set(at("14:00:10"));
    auto("acme", "wait", { when: "every 1m", once: true, shell: "zsh" });
    // Only what a script needs is on the PATH, and zsh isn't.
    const bin = join(HOME, "bin"), path = process.env.PATH; mkdirSync(bin);
    for (const p of ["env", "sh", "cat", "mkdir", "chmod", "rm"]) symlinkSync(["/bin", "/usr/bin"].map((d) => join(d, p)).find((f) => existsSync(f)), join(bin, p));
    const e = await runner(), before = text("wait");
    process.env.PATH = bin;
    await e.step(at("14:01:20"));
    process.env.PATH = path;
    assert.deepEqual([text("wait"), e.shown("wait").ranOnce], [before, undefined]);
    assert.match(e.notes("wait")[0], /zsh is not on this computer/);
  },
  async "no answer in time isn't a no: it stays off, and says so"() {
    set(at("14:00:10"));
    auto("acme", "wait", { when: "every 1m", once: true, ...NOW });
    const e = await runner({ open: failing("hc took longer than 60s", { timedOut: true }) });
    await e.until(at("14:05:00"));
    assert.deepEqual([isOff("wait"), e.notes("wait").length, e.shown("wait").ranOnce], [true, 1, undefined]);
    assert.match(e.notes("wait")[0], /may have started all the same, so it stays off/);
  },
  async "Herdr's and herdr-core's late answers aren't a no either, and a sure no is"() {
    set(at("14:00:10"));
    const late = ["the window did not answer", "the holder did not answer", "the core closed the connection", "lost the core: gone", "herdr-app do tab.new failed", "hc run failed", "herdr-app took longer than 60 s and was stopped", "hc was stopped (SIGKILL)"];
    const sure = ["invalid directory", "cannot run herdr-app: No such file or directory (os error 2)", "hc not found"];
    [...late, ...sure].forEach((_, i) => auto("acme", `w${i}`, { when: "agent done", once: true, ...NOW }));
    const e = await runner({ slots: 0, open: async (_ws, name) => { throw new Error([...late, ...sure][Number(name.slice(1))]); } });
    e.r.free = () => true;
    for (let i = 0; i < late.length + sure.length; i++) await e.fire(`w${i}`, { key: "t1" });
    assert.deepEqual([...late, ...sure].map((_, i) => isOff(`w${i}`)), [...late.map(() => true), ...sure.map(() => false)]);
  },
  async "AC4 F3: a script that never began turns it on again, one that ended the same way itself doesn't"() {
    set(at("14:00:10"));
    // The real herdr-ws-secret, with a vault of the case's own: a secret there (its key in a file), or none of that name.
    const cli = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-secret", import.meta.url));
    Object.assign(process.env, { HERDR_VAULT_KEY: "file", HERDR_VAULT_DIR: join(HOME, "vault") });
    const added = spawnSync("sh", [cli, "put", "demo", "--workspace", "acme", "--mode", "http+cli", "--value-stdin"], { input: "demo-value-1234", encoding: "utf8" });
    assert.equal(added.status, 0, added.stderr);
    const e = await runner();
    const go = async (name, body, secret = "demo", tool = cli) => {
      auto("acme", name, { when: "agent done", once: true }, body); await e.load();
      e.r.secretFor = () => ({ automation: `acme/${name}`, workspace: "acme", pairs: [{ env: "KEY", name: secret }], cli: tool });
      await e.fire(name, { key: "t1" });
      return isOff(name);
    };
    assert.equal(await go("missing", `echo x >> ${HOME}/work-done; herdr-ws-secret-none http; exit 127`), true);
    assert.equal(await go("refusedItself", `echo x >> ${HOME}/work-done; echo "herdr-ws-secret: denied: no" >&2; exit 125`), true);
    assert.equal(readFileSync(join(HOME, "work-done"), "utf8"), "x\nx\n");
    assert.equal(await go("handedOn", `echo "[$HERDR_WS_SECRET_REFUSED]" > ${HOME}/env`), true);
    assert.equal(readFileSync(join(HOME, "env"), "utf8"), "[]\n");
    assert.equal(await go("refused", `echo x >> ${HOME}/work-done`, "not-there"), false);
    assert.equal(e.shown("refused").ranOnce, undefined);
    assert.equal(readFileSync(join(HOME, "work-done"), "utf8"), "x\nx\n");
    // A vault whose key can't be read, and no herdr-ws-secret at all.
    const key = readdirSync(join(HOME, "vault")).find((n) => /key/.test(n)), was = readFileSync(join(HOME, "vault", key));
    writeFileSync(join(HOME, "vault", key), "broken");
    assert.equal(await go("noKey", `echo x >> ${HOME}/work-done`), false);
    writeFileSync(join(HOME, "vault", key), was);
    assert.equal(await go("noTool", `echo x >> ${HOME}/work-done`, "demo", join(HOME, "nowhere/herdr-ws-secret")), false);
    assert.equal(readFileSync(join(HOME, "work-done"), "utf8"), "x\nx\n");
    // Its folder gone by the time it starts: the program can't be started at all.
    write(join(HOME, "work/acme/tmp/x"), "x"); auto("acme", "gone", { when: "agent done", once: true, folder: "tmp", check: `mv ${HOME}/work/acme/tmp ${HOME}/moved; echo yes` }); await e.load();
    delete e.r.secretFor;
    await e.fire("gone", { key: "t1" });
    assert.deepEqual([isOff("gone"), e.ran("gone")], [false, 1]);
    const left = () => readdirSync(join(HOME, ".herdr/runner/logs")).filter((n) => n.endsWith(".began"));
    for (let i = 0; i < 200 && left().length; i++) await new Promise((ok) => setTimeout(ok, 25)); // deleted beside the rest
    assert.deepEqual(left(), []);
  },
  async "AC4: a script in a tab that never began turns it on again; one that failed doesn't"() {
    set(at("14:00:10"));
    for (const n of ["none", "bad"]) auto("acme", n, { when: "agent done", once: true, ...NOW }, "gh-none");
    const bin = join(HOME, "bin"), path = process.env.PATH; mkdirSync(bin);
    writeFileSync(join(bin, "hc"), "#!/bin/sh\ncat \"$HOME/$2\"\n"); chmodSync(join(bin, "hc"), 0o755);
    process.env.PATH = `${bin}:${path}`;
    // Each tab's command run for real; the first one's shell isn't there.
    const e = await runner({ open: async (_ws, name, folder, argv) => {
      const a = name === "none" ? argv.map((x) => (x === "bash" ? "bash-none" : x)) : argv;
      const r = spawnSync(a[0], a.slice(1), { cwd: folder, encoding: "utf8" });
      writeFileSync(join(HOME, name), r.stderr + r.stdout);
      return { terminal: name, tab: `b-${name}`, space: "s" };
    } });
    const before = text("none");
    await e.fire("none", { key: "a" }); await e.fire("bad", { key: "a" });
    assert.deepEqual([isOff("none"), isOff("bad")], [true, true]);
    e.r.ownTerminal = () => ({ state: "exited" }); e.r.h.close = async () => {};
    await e.step(at("14:00:20"));
    assert.deepEqual([text("none"), e.shown("none").ranOnce, isOff("bad"), typeof e.shown("bad").ranOnce], [before, undefined, true, "number"]);
    assert.match(e.notes("bad")[0], /not found/); assert.match(e.notes("none")[0], /is not on this computer/);
  },
  async "F2: its file can't be written: it doesn't start, and the person is told"() {
    set(at("14:00:10"));
    auto("acme", "wait", { when: "every 1m", once: true, ...NOW });
    let opened = 0;
    const e = await runner({ open: async () => { opened++; return { terminal: "t1", tab: "b1", space: "s" }; } });
    if (process.getuid?.() === 0) return;
    chmodSync(join(WS, "acme/automations"), 0o500);
    try { await e.step(at("14:01:20")); } finally { chmodSync(join(WS, "acme/automations"), 0o700); }
    assert.deepEqual([opened, isOff("wait"), e.shown("wait").enabled], [0, false, true]);
    assert.match(e.notes("wait")[0], /^failed: It turns itself off before it runs, and its file couldn't be written, so it didn't start: .*EACCES/);
  },
  async "F4: Herdr quits between the two: not started again, off, and it doesn't claim it ran"() {
    set(at("14:00:10"));
    auto("acme", "wait", { when: "every 1m", once: true, ...NOW });
    const a = await runner({ open: () => new Promise(() => {}) }); // never answers: the process ends here
    a.r.fire(a.cx, "acme", a.r.find("acme", "wait"), "It came", { }, {});
    for (let i = 0; i < 200 && !isOff("wait"); i++) await new Promise((ok) => setTimeout(ok, 10));
    assert.equal(isOff("wait"), true);
    let opened = 0;
    const e = await runner({ open: async () => { opened++; return {}; } });
    await e.until(at("14:10:00"));
    assert.deepEqual([opened, e.shown("wait").enabled, e.shown("wait").ranOnce], [0, false, undefined]);
  },
  async "F6: switched off or changed while its check runs: it doesn't start, and that change stays"() {
    set(at("14:00:10"));
    const file = fileOf("acme", "off"), other = fileOf("acme", "edited");
    auto("acme", "off", { when: "every 1m", once: true, check: `printf -- '---\\nrun: shell\\nwhen: every 1m\\nonce: true\\nenabled: false\\n---\\necho mine\\n' > ${file}; echo yes` });
    auto("acme", "edited", { when: "every 1m", once: true, check: `printf -- '---\\nrun: shell\\nwhen: every 1m\\nonce: true\\n---\\necho mine\\n' > ${other}; echo yes` });
    const e = await runner();
    await e.step(at("14:01:20"));
    assert.deepEqual([e.ran("off"), e.ran("edited")], [0, 0]);
    assert.match(text("off"), /enabled: false\n---\necho mine\n$/);
    assert.equal(text("edited"), "---\nrun: shell\nwhen: every 1m\nonce: true\n---\necho mine\n");
    assert.match(e.notes("edited")[0], /^skipped: Its file changed before it started/);
    await e.load(); assert.equal(e.shown("off").ranOnce, undefined);
  },
  async "AC6: switched on again it waits for its next run, and turns itself off again"() {
    set(at("14:00:10"));
    write(said, "same");
    auto("acme", "wait", { when: "every 1m", once: true, check: CHECK });
    const e = await runner();
    await e.until(at("14:03:00"));
    assert.equal(e.ran("wait"), 1);
    write(fileOf("acme", "wait"), text("wait").replace("enabled: false\n", "")); set(at("14:03:10")); await e.load();
    assert.equal(e.shown("wait").ranOnce, undefined);
    await e.until(at("14:10:00"));
    assert.deepEqual([e.ran("wait"), isOff("wait")], [2, true]);
    // On and off again by hand: it doesn't say it turned itself off.
    const off = text("wait");
    write(fileOf("acme", "wait"), off.replace("enabled: false\n", "")); set(at("14:10:10")); await e.load();
    write(fileOf("acme", "wait"), off); await e.load();
    assert.deepEqual([e.shown("wait").enabled, e.shown("wait").ranOnce], [false, undefined]);
  },
  async "AC7 F9: for every workspace, it's off where it ran and neither loses the other's line"() {
    set(at("14:00:10"));
    auto("*", "all", { when: "daily 14:05", once: true }); auto("*", "one", { when: "agent done", once: true });
    const e = await runner();
    await e.fire("one", { key: "t1" });
    assert.match(text("one", "*"), /^off: acme$/m);
    assert.doesNotMatch(text("one", "*"), /enabled/);
    await e.load();
    assert.deepEqual([e.shown("one").enabled, e.shown("one", "blog").enabled], [false, true]);
    await e.fire("one", { key: "t2" }); await e.fire("one", { key: "t2" }, "blog");
    assert.deepEqual([e.ran("one"), e.ran("one", "blog")], [1, 1]);
    await e.until(at("14:06:00"));
    assert.deepEqual([e.ran("all"), e.ran("all", "blog")], [1, 1]);
    assert.match(text("all", "*"), /^off: (acme, blog|blog, acme)$/m);
  },
  async "AC7 F3: for every workspace, a tab that can't open turns only that workspace back on"() {
    set(at("14:00:10"));
    auto("*", "all", { when: "daily 14:05", once: true, ...NOW });
    const e = await runner({ open: async (ws) => (ws === "acme" ? failing("no room")() : { terminal: "t1", tab: "b1", space: "s" }) });
    await e.until(at("14:06:00"));
    assert.match(text("all", "*"), /^off: blog$/m);
    assert.deepEqual([e.shown("all").enabled, e.shown("all", "blog").enabled], [true, false]);
  },
  async "AC8: a run that fails or times out stays off, and Run now starts it again"() {
    set(at("14:00:10"));
    auto("acme", "bad", { when: "every 1m", once: true }, "echo broken >&2; exit 4"); auto("acme", "slow", { when: "every 1m", once: true, timeout: "1s" }, "sleep 20");
    const e = await runner();
    await e.step(at("14:01:20")); await e.until(at("14:06:00"));
    assert.deepEqual([isOff("bad"), isOff("slow"), e.ran("bad"), e.ran("slow")], [true, true, 1, 1]);
    assert.ok(e.r.state.runs.find((x) => x.name === "slow").timedOut);
    await e.fire("bad", { manual: true });
    assert.deepEqual([e.ran("bad"), isOff("bad")], [2, true]);
  },
  async "AC9: Run now leaves its switch as it was"() {
    set(at("14:00:10"));
    auto("acme", "wait", { when: "daily 15:00", once: true });
    const e = await runner(), before = text("wait");
    await e.fire("wait", { manual: true });
    assert.deepEqual([e.ran("wait"), text("wait"), e.shown("wait").ranOnce], [1, before, undefined]);
    await e.until(at("15:01:00"));
    assert.deepEqual([e.ran("wait"), isOff("wait")], [2, true]);
  },
  async "one waiting on it still starts when its run ends"() {
    set(at("14:00:10"));
    auto("acme", "wait", { when: "daily 14:05", once: true }); auto("acme", "after", { when: "automation done wait" });
    const e = await runner(); await e.until(at("14:06:00"));
    assert.deepEqual([e.ran("wait"), e.ran("after")], [1, 1]);
  },
  async "F8: a value that isn't yes or no is its error, and nothing runs"() {
    set(at("14:00:10"));
    auto("acme", "odd", { when: "every 1m", once: "maybe" }); write(fileOf("acme", "bare"), "---\nrun: shell\nwhen: every 1m\nonce:\n---\necho hi\n");
    auto("acme", "no", { when: "every 1m", once: false });
    const e = await runner(); await e.until(at("14:03:00"));
    assert.deepEqual([e.ran("odd"), e.ran("bare")], [0, 0]);
    assert.equal(e.shown("odd").error, 'once: is true or false, not "maybe".');
    assert.ok(e.shown("bare").error);
    assert.ok(e.ran("no") > 1 && !isOff("no"));
  },
  async "AC17: one without it stays on, its file untouched, and the same answer starts nothing"() {
    set(at("14:00:10"));
    write(said, "same");
    auto("acme", "wait", { when: "every 1m", check: CHECK });
    const e = await runner(), before = text("wait");
    await e.until(at("14:06:00"));
    assert.deepEqual([e.ran("wait"), text("wait"), e.shown("wait").ranOnce], [1, before, undefined]);
    write(said, "other"); await e.until(at("14:08:00"));
    assert.equal(e.ran("wait"), 2);
  },
  async "a one-time date and by hand are as they were with the line"() {
    set(at("14:00:10"));
    auto("acme", "date", { when: "once 2026-12-28 14:05", once: true }); auto("acme", "hand", { when: "link", once: true });
    const e = await runner(); await e.until(at("14:06:00"));
    assert.deepEqual([e.ran("date"), isOff("date"), e.shown("date").once, e.shown("hand").error, e.shown("hand").once], [1, true, false, null, false]);
  },
};

assert.ok(existsSync(WS));
if (process.argv[2] === "--list") console.log(JSON.stringify(Object.keys(CASES)));
else { await CASES[process.argv[2]](); console.log("done"); process.exit(0); }
