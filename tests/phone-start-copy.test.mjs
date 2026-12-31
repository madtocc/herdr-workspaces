// The copy of the package that answers phones (phone/install.js): what's in it, that a change of any of it is seen, and an
// update by an updater from before, whose list has none of what a start needs. A made-up home, and what launchd does by hand.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { AGENTS, AUTOS, AWAY, BOARD, CODE, HANDING, LISTEN, START, Updates, install } from "../mods/ws-switcher/phone/install.js";
import { phoneView } from "../mods/ws-settings/phonefacts.js";

const MODS = fileURLToPath(new URL("../mods", import.meta.url)), OTHERS = ["ws-history", "ws-new-menu", "ws-agents"];
const homes = [];
after(() => { for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });
async function made() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "copy-"))), dir = `${home}/.herdr/phone`, mod = `${home}/pack/ws-switcher`;
  homes.push(home);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const m of ["ws-switcher", ...OTHERS]) fs.cpSync(`${MODS}/${m}`, `${home}/pack/${m}`, { recursive: true });
  const { hash } = await install(mod, dir);
  const env = { HOME: home, USER: os.userInfo().username, TMPDIR: home, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin` };
  fs.writeFileSync(`${dir}/standin.json`, "{}");
  return { home, dir, mod, hash, at: `${dir}/app/${hash}`, run: (...a) => spawnSync(a[0], a.slice(1), { env, encoding: "utf8", timeout: 30000 }) };
}
const selftest = (w) => w.run(process.execPath, `${w.at}/phone/main.js`, "--selftest");

test("a copy has what a start and what the alerts need, and works", async () => {
  const w = await made();
  for (const n of [...START, ...BOARD, "menu/hidefacts.js", "menu/modelfacts.js", "menu/knobs.js", "history/scan.js", ...AGENTS.map((n) => `agents/${n}`), "phone/numread.js", "vaultfacts.js", "vault/cli.js", "vault/store.js", "phone/start.js", "phone/startsig.js", "phone/picput.js", "phone/goeson.js", "phone/alerts.js", "phone/alertawake.js", "phone/guard.js"]) assert.ok(fs.existsSync(`${w.at}/${n}`), n);
  assert.equal(selftest(w).stdout.trim(), "ok");
});

test("a change of any mod it's made from is seen at the next look", async () => {
  const w = await made(), u = new Updates({ dir: w.dir, node: process.execPath }), had = u.hash(w.mod);
  assert.equal(had, w.hash);
  for (const f of ["ws-new-menu/modelfacts.js", "ws-history/histfacts.js", "ws-agents/statfacts.js", "ws-switcher/asksfacts.js"]) {
    const was = u.hash(w.mod);
    fs.appendFileSync(`${w.home}/pack/${f}`, "\n// changed\n");
    assert.notEqual(u.hash(w.mod), was, f);
  }
});

test("copied by an updater that knew none of a start's files, it brings the rest by itself", async () => {
  const w = await made();
  for (const n of START) fs.rmSync(`${w.at}/${n}`);
  assert.equal(selftest(w).stdout.trim(), "ok");
  fs.writeFileSync(`${w.dir}/switch`, "on\n");
  const r = w.run("/bin/sh", `${w.dir}/serve`);
  assert.equal(r.status, 3, r.stdout + r.stderr); // launchd starts it again
  assert.ok(START.every((n) => fs.existsSync(`${w.dir}/app/current/${n}`)));
  assert.equal(selftest(w).stdout.trim(), "ok");
});

test("copied by an updater that knew a start's files and none of the board's, it brings those by itself", async () => {
  const w = await made(), text = fs.readFileSync(`${w.mod}/phone/install.js`, "utf8"), old = text.replace(/^export const BOARD = \[.*\];$/m, "export const BOARD = [];").replace("./book.js", `${MODS}/ws-switcher/phone/book.js`);
  assert.notEqual(old, text);
  fs.writeFileSync(`${w.home}/last.mjs`, old);
  const { Updates: Last } = await import(`${w.home}/last.mjs`), u = new Last({ dir: w.dir, node: process.execPath });
  for (let i = 0; i < 3 && !u.ready; i++) await u.look();
  const at = `${w.dir}/app/current`;
  assert.deepEqual([u.ready, u.why, START.every((n) => fs.existsSync(`${at}/${n}`)), BOARD.some((n) => fs.existsSync(`${at}/${n}`))], [true, null, true, false]);
  fs.writeFileSync(`${w.dir}/switch`, "on\n");
  assert.equal(w.run("/bin/sh", `${w.dir}/serve`).status, 3);
  assert.ok(BOARD.every((n) => fs.existsSync(`${at}/${n}`)));
  assert.equal(w.run(process.execPath, `${fs.realpathSync(at)}/phone/main.js`, "--selftest").stdout.trim(), "ok");
  fs.rmSync(`${fs.realpathSync(at)}/${BOARD[0]}`);
  assert.notEqual(w.run(process.execPath, `${fs.realpathSync(at)}/phone/main.js`, "--selftest").status, 0, "one that misses only some isn't used");
});

// install.js as it is now, but for the Agents mod's list: what updates with it has none of that mod's files.
async function knowsNoAgents(w) {
  const text = fs.readFileSync(`${w.mod}/phone/install.js`, "utf8"), old = text.replace(', ["ws-agents", "agents", AGENTS]', "").replace("./book.js", `${MODS}/ws-switcher/phone/book.js`);
  assert.ok(text.includes('"ws-agents"') && !old.includes('"ws-agents"'));
  fs.writeFileSync(`${w.home}/no-agents.mjs`, old);
  const { Updates: Last } = await import(`${w.home}/no-agents.mjs`), u = new Last({ dir: w.dir, node: process.execPath });
  fs.appendFileSync(`${w.mod}/phone/numbers.js`, "\n// an update\n");
  for (let i = 0; i < 3 && !u.ready; i++) await u.look();
  return u;
}
test("copied by an updater that knew nothing of the Agents mod, it brings what's from there by itself", async () => {
  const w = await made(), u = await knowsNoAgents(w), at = `${w.dir}/app/current`;
  assert.deepEqual([u.ready, u.why, fs.existsSync(`${at}/agents`)], [true, null, false]);
  fs.writeFileSync(`${w.dir}/switch`, "on\n");
  const r = w.run("/bin/sh", `${w.dir}/serve`);
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.ok(AGENTS.every((n) => fs.existsSync(`${at}/agents/${n}`)));
  assert.equal(w.run(process.execPath, `${fs.realpathSync(at)}/phone/main.js`, "--selftest").stdout.trim(), "ok");
});

test("without the Agents mod a copy is whole: nothing is waited for", async () => {
  const w = await made();
  fs.rmSync(`${w.home}/pack/ws-agents`, { recursive: true });
  const { hash } = await install(w.mod, w.dir), at = `${w.dir}/app/${hash}`;
  assert.ok(!fs.existsSync(`${at}/agents`));
  // Updated once more, so that it's known where the package is.
  assert.equal(w.run(process.execPath, `${at}/phone/main.js`, "--selftest").stdout.trim(), "ok");
  fs.writeFileSync(`${w.dir}/switch`, "off\n");
  const r = w.run("/bin/sh", `${w.dir}/serve`);
  assert.deepEqual([r.status, /the rest of this update/.test(r.stdout)], [0, false]);
});

test("switched off it brings nothing and ends, and one that only misses some files isn't used", async () => {
  const w = await made();
  for (const n of START) fs.rmSync(`${w.at}/${n}`);
  fs.writeFileSync(`${w.dir}/switch`, "off\n");
  assert.equal(w.run("/bin/sh", `${w.dir}/serve`).status, 0);
  assert.ok(!fs.existsSync(`${w.at}/${START[0]}`));
  fs.copyFileSync(`${w.mod}/${START[0]}`, `${w.at}/${START[0]}`);
  assert.notEqual(selftest(w).status, 0);
});

// phone-start-installer-before.js is install.js as it was before a phone could start agents, unchanged, to update with. It looks
// twice, and once more, as the worker does each minute.
// TEMP: a folder for the temporary ones of that alone, since other runs of these tests on this Mac make some of the same name.
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), "start-copy-"));
after(() => fs.rmSync(TEMP, { recursive: true, force: true }));
async function updatedByOneFromBefore(w) {
  const text = fs.readFileSync(new URL("./phone-start-installer-before.js", import.meta.url), "utf8").replace("./book.js", `${MODS}/ws-switcher/phone/book.js`);
  fs.writeFileSync(`${w.home}/before.mjs`, text);
  const { Updates: Before } = await import(`${w.home}/before.mjs`), u = new Before({ dir: w.dir, node: process.execPath });
  const was = process.env.TMPDIR;
  process.env.TMPDIR = TEMP;
  try { for (let i = 0; i < 3 && !u.ready; i++) await u.look(); }
  finally { if (was === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = was; }
  return { ready: u.ready, why: u.why, now: fs.readlinkSync(`${w.dir}/app/current`), page: phoneView({ on: true, alive: true, now: Date.now(), home: w.home, phones: [], ui: {}, state: { trouble: { update: u.why } } }).boxes.find((b) => b.id === "update")?.body };
}
const temps = () => fs.readdirSync(TEMP).filter((n) => n.startsWith("herdr-ws-phone-rest-"));

// An updater from before copies this folder's own files with none of what later lists bring, and tries that copy. So whatever it starts then may
// name none of those at its top: import such a file where it's used.
test("what the first copy starts needs no file that only a later list brings", () => {
  const root = `${MODS}/ws-switcher`, later = [START, BOARD, AWAY, HANDING, AUTOS, LISTEN, CODE].flat(), bad = [], from = new Map();
  const isLater = (n) => later.some((x) => (x.endsWith("/") ? n.startsWith(x) : n === x));
  const walk = (f, by) => {
    if (from.has(f)) return;
    from.set(f, by);
    if (isLater(path.relative(root, f))) { const way = []; for (let x = f; x; x = from.get(x)) way.push(path.relative(root, x)); return bad.push(way.join(" <- ")); }
    // Of an import over several lines too, and of one without names.
    for (const m of fs.readFileSync(f, "utf8").matchAll(/^(?:import|export)\s(?:[^;"']*?\sfrom\s*)?["'](\.[^"']+)["']/gm)) walk(path.resolve(path.dirname(f), m[1]), f);
  };
  for (const n of ["phone/main.js", "phone/filereader.js", "connectors/cli.js", "bin/herdr-ws-spec"]) walk(`${root}/${n}`, null);
  assert.ok(from.size > 30 && from.has(`${root}/phone/git.js`), `${from.size} files`);
  assert.deepEqual(bad, []);
});

test("an updater from before takes the first copy when the rest can be brought", async () => {
  const w = await made(), had = temps(), r = await updatedByOneFromBefore(w);
  assert.deepEqual([r.ready, r.why, r.page], [true, null, undefined]);
  assert.notEqual(r.now, w.hash);
  assert.ok(START.every((n) => !fs.existsSync(`${w.dir}/app/${r.now}/${n}`)), "only the first copy");
  assert.deepEqual(temps().filter((n) => !had.includes(n)), []);
});

test("a rest that doesn't run leaves the old copy running, and the page says so", async () => {
  const w = await made(), had = temps();
  fs.appendFileSync(`${w.mod}/phone/starts.js`, "\nconst = ;\n");
  const r = await updatedByOneFromBefore(w);
  assert.equal(r.now, w.hash, "the one that worked is still in use");
  assert.equal(r.ready, false);
  assert.match(r.why, /^the new files don't run: .*SyntaxError/);
  assert.equal(r.page, "Your phones get in as before. The new version didn't start. Its reason is in ~/.herdr/phone/worker.log.");
  assert.equal(selftest(w).stdout.trim(), "ok");
  assert.deepEqual(temps().filter((n) => !had.includes(n)), []);
});

test("a rest that others on this Mac can change leaves the old copy running, and the page names the folder", async () => {
  const w = await made();
  fs.chmodSync(`${w.home}/pack/ws-new-menu`, 0o775);
  fs.appendFileSync(`${w.mod}/phone/main.js`, "\n// an update\n");
  const r = await updatedByOneFromBefore(w);
  assert.equal(r.now, w.hash, "the one that worked is still in use");
  assert.equal(r.ready, false);
  assert.match(r.why, /others on this Mac can change .*\/ws-new-menu$/);
  assert.equal(r.page, "Your phones get in as before. Other accounts on this Mac can change the folder it comes from: ~/pack/ws-new-menu. Allow only yourself to write there.");
  assert.equal(selftest(w).stdout.trim(), "ok");
});

// Six pipes that nobody writes into, asked for in the Mac's part itself: opening one holds a thread of node's for good, and there were four.
for (const hung of [6, 0]) test(hung ? "files that never answer: the disk is still read, and the end comes all the same" : "without one it ends as it always did", { timeout: 60000 }, async () => {
  const w = await made(), said = `${w.home}/said`, last = `${w.home}/last`, hangs = `${w.home}/hangs.mjs`;
  fs.writeFileSync(`${w.dir}/switch`, "on\n");
  for (let i = 0; i < hung; i++) execFileSync("mkfifo", [`${w.home}/pipe${i}`]);
  fs.writeFileSync(hangs, `import fs from "node:fs";
if (process.argv[1]?.endsWith("/phone/main.js") && process.argv.length === 2) setTimeout(async () => { // it runs by then
  for (let i = 0; i < ${hung}; i++) fs.promises.readFile(\`${w.home}/pipe\${i}\`);
  await new Promise((r) => setTimeout(r, 300));
  await fs.promises.stat("/");
  process.on("exit", (code) => fs.appendFileSync(${JSON.stringify(last)}, String(code)));
  fs.writeFileSync(${JSON.stringify(said)}, String(process.env.UV_THREADPOOL_SIZE));
}, 1500);
`);
  const env = { HOME: w.home, USER: os.userInfo().username, TMPDIR: w.home, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`, NODE_OPTIONS: `--import ${hangs}` };
  const p = spawn("/bin/sh", [`${w.dir}/serve`], { env, stdio: "ignore" }), ended = new Promise((r) => p.on("exit", (code, signal) => r([code, signal]))), in10 = () => new Promise((r) => { setTimeout(r, 10000, "not in 10 s").unref(); });
  try {
    for (let i = 0; i < 200 && !fs.existsSync(said); i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(fs.readFileSync(said, "utf8"), "undefined", "and what it starts doesn't get that many threads");
    p.kill("SIGTERM");
    assert.deepEqual(await Promise.race([ended, in10()]), hung ? [null, "SIGKILL"] : [3, null]); // launchd starts it again after both
    assert.equal(fs.readFileSync(last, "utf8"), "3", "what waits for the end is told, once");
  } finally { p.kill("SIGKILL"); }
});
