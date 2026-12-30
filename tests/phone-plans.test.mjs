// The plans' numbers on a phone (`plans`), and the one place they're kept: herdr-ws-account's own cache. Every program here is a
// stand-in and the home is made up: no account is ever asked.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { home, mac, until, wait } from "./phone-start-world.mjs";
import { Plans } from "../mods/ws-switcher/phone/plans.js";
import { nameOnly, usageFacts } from "../mods/ws-switcher/accounts/facts.js";
import { leavesAlone, noteArgs } from "../mods/ws-status/usagefacts.js";

const CLI = fileURLToPath(new URL("../mods/ws-switcher/accounts/cli.js", import.meta.url)), MIN = 60000, HOUR = 60 * MIN;
const put = (f, v, mode) => { fs.mkdirSync(f.slice(0, f.lastIndexOf("/")), { recursive: true }); fs.writeFileSync(`${f}.new`, typeof v === "string" ? v : JSON.stringify(v), { mode }); fs.renameSync(`${f}.new`, f); };
const ROWS = [{ label: "5-hour", pct: 42, resets: 1798797600000 }, { label: "Week", pct: 71, resets: 1799006400000 }];
const have = (more = {}) => ({ signedIn: true, email: "robin@example.com", top: ROWS[1], rows: ROWS, rowsAt: Date.now() - 2 * MIN, usageAt: Date.now() - 2 * MIN, none: false, ...more });

// A herdr-ws-account that says what next.json tells it to, and writes down whom it was asked for.
const STANDIN = `import fs from "node:fs";
const h = process.env.HOME, [cmd, agent, id, all] = process.argv.slice(2), key = agent + ":" + id, f = h + "/.herdr/cache/accounts.json", read = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return {}; } };
fs.appendFileSync(h + "/asked", [cmd, key, all].join(" ") + "\\n");
const say = read(h + "/next.json")[key] ?? {};
await new Promise((r) => setTimeout(r, say.takes ?? 30));
const c = read(f), now = Date.now(); c[key] = { ...c[key], usageAt: now, rowsAt: c[key]?.rowsAt ?? null, ...(say.rows && { rows: say.rows, rowsAt: now }), ...say.more };
fs.writeFileSync(f + ".n", JSON.stringify(c)); fs.renameSync(f + ".n", f);
`;
async function world(cache, o = {}) {
  const h = home(), m = mac(h), l = m.line(), w = { h, m, l };
  put(`${h}/standin.mjs`, STANDIN);
  put(`${h}/.herdr/cache/accounts.json`, { "bin:claude": "/x/claude", "bin:codex": false, "bin:agy": false, "codex:main": { usageAt: Date.now(), rowsAt: null }, "agy:main": { usageAt: Date.now(), rowsAt: null }, ...cache });
  Object.assign(w, {
    p: new Plans({ reads: m.reads, home: h, cli: `${h}/standin.mjs`, log: (...a) => m.logs.push(a.join(" ")), ...o }),
    asked: () => { try { return fs.readFileSync(`${h}/asked`, "utf8").trim().split("\n"); } catch { return []; } },
    says: (next) => put(`${h}/next.json`, next), store: (s) => put(`${h}/.herdr/accounts.json`, s),
    ask: (args = {}, line = l) => m.ask(line, "plans", { ws: undefined, ...args }), nudges: () => l.said.filter((x) => x.event === "changed" && x.what === "plans"),
    async end() { clearInterval(w.beat); w.p.stop(); await m.stop(); fs.rmSync(h, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }, // a stand-in may still be writing
  });
  w.beat = setInterval(() => w.p.look(), 50);
  return w;
}
const on = (name, fn, cache, o) => test(name, async () => { const w = await world(cache, o); try { await fn(w); } finally { await w.end(); } });
const DAY = { "claude:main": have({ rowsAt: Date.now() - 3 * HOUR, usageAt: Date.now() - 3 * HOUR }) };

describe("the plans on a phone", { concurrency: 4, skip: process.platform === "win32" }, () => {
on("asked for only while a page follows, one at a time, and heard of", async (w) => {
  w.store({ claude: { default: "2", accounts: [{ id: "2", name: "Work" }, { id: "3" }] } });
  let r = await w.ask();
  await wait(200);
  assert.deepEqual([w.asked(), r.plans.map((p) => [p.key, p.name, p.uses, p.is, p.at])], [[], [["main", "Claude", false, "failed", r.plans[0].at], ["2", "Work", true, "failed", null], ["3", "Claude 3", false, "failed", null]].map((x, i) => (i ? x : ["main", "Claude", false, "here", x[4]]))]);
  w.says(Object.fromEntries(["main", "2", "3"].map((id) => [`claude:${id}`, { rows: [{ label: "Week", pct: 5, resets: null }], takes: id === "2" ? 600 : 150 }]))); // "2" is asked first, and is still at it when that is counted
  r = await w.ask({ follow: true });
  assert.deepEqual(r.plans.map((p) => [p.key, p.is]), [["main", "here"], ["2", "asking"], ["3", "asking"]]);
  assert.deepEqual(r.plans[0].rows, ROWS, "the last ones stand meanwhile");
  await until(() => w.asked().length);
  assert.equal(w.asked().length, 1, "one at a time");
  await until(() => w.nudges().length);
  await until(async () => { const { plans } = await w.ask(); return plans.every((p) => p.is === "here" && p.rows[0].pct === 5); });
  assert.deepEqual(w.asked().sort(), ["usage claude:2 --all", "usage claude:3 --all", "usage claude:main --all"]);
  assert.deepEqual(w.nudges()[0], { event: "changed", what: "plans" });
  const n = w.nudges().length, a = await w.ask(), b = await w.ask();
  await wait(700);
  assert.deepEqual([a.n === b.n, w.asked().length], [true, 3]);
  assert.ok(w.nudges().length <= n + 1);
}, DAY);

on("the page closed: nothing is asked any more", async (w) => {
  await w.ask({ follow: true });
  await until(() => w.asked().length === 1);
  await w.ask({ follow: false });
  await wait(400);
  assert.equal(w.asked().length, 1);
  const l = w.m.line(); await w.ask({ follow: true }, l); await until(() => w.asked().length > 1); l.end();
  await wait(150);
  const n = w.asked().length;
  await wait(400);
  assert.equal(w.asked().length, n);
}, DAY, { every: 60 });

on("after a try that failed the last numbers stay with their age; signed out too, and it isn't asked again soon", async (w) => {
  const at = JSON.parse(fs.readFileSync(`${w.h}/.herdr/cache/accounts.json`, "utf8"))["claude:main"].rowsAt;
  await w.ask({ follow: true });
  let p = await until(async () => { const [x] = (await w.ask()).plans; return x.is === "failed" && x; });
  assert.deepEqual([p.rows, p.at], [ROWS, at]);
  assert.ok(p.tried > at);
  w.says({ "claude:main": { more: { signedIn: false } } });
  p = await until(async () => { const [x] = (await w.ask()).plans; return x.is === "signed-out" && x; });
  assert.deepEqual([p.rows, p.at], [ROWS, at]);
  const n = w.asked().length;
  await wait(500);
  assert.equal(w.asked().length, n);
}, DAY, { every: 150 });

on("pulled down it asks at once, but not within a minute of the last try", async (w) => {
  await w.ask({ follow: true });
  await wait(200);
  assert.equal(w.asked().length, 0, "it's two minutes old");
  assert.equal((await w.ask({ again: true })).plans[0].is, "asking");
  await until(() => w.asked().length === 1);
  await until(async () => (await w.ask()).plans[0].is !== "asking");
  await w.ask({ again: true });
  await wait(300);
  assert.equal(w.asked().length, 1);
}, { "claude:main": have() });

on("one that hangs is ended, counts as a try, and holds nobody up for ever", async (w) => {
  w.says({ "claude:main": { takes: 20000 } });
  await w.ask({ follow: true });
  const p = await until(async () => { const [x] = (await w.ask()).plans; return x.is === "failed" && x; });
  assert.ok(p.tried > p.at);
  await wait(300);
  assert.equal(w.asked().length, 1);
}, DAY, { longest: 400 });

on("an address is in no answer and no log, as an email or as a name; Plan usage off says so and asks nothing", async (w) => {
  w.store({ claude: { default: "main", accounts: [{ id: "main", name: "robin@example.com" }, { id: "2", name: "sam@example.com" }] } });
  const r = await w.ask({ follow: true });
  await until(() => w.asked().length === 2);
  assert.deepEqual(r.plans.map((p) => p.name), ["Claude", "Claude 2"]);
  assert.ok(!JSON.stringify([r, await w.ask(), w.m.logs, w.l.said]).includes("@"));
  put(`${w.h}/.herdr/settings.jsonc`, { features: { usage: false } });
  await until(async () => (await w.ask()).off === "usage");
  assert.deepEqual(await w.ask({ again: true }), { off: "usage" });
  await until(() => w.nudges().length);
}, { "claude:main": have({ rowsAt: 1, usageAt: 1, rows: [{ label: "robin@example.com", pct: 3, resets: null }] }), "claude:2": have({ email: "sam@example.com", rowsAt: 1, usageAt: 1 }) });

on("a program that isn't there has no row, one that tells no numbers says so", async (w) => {
  assert.deepEqual((await w.ask()).plans.map((p) => [p.agent, p.is, p.rows]), [["claude", "here", ROWS], ["codex", "none", []]]);
}, { "claude:main": have(), "bin:codex": "/x/codex", "codex:main": { signedIn: true, none: true, usageAt: Date.now(), rowsAt: null } });

on("numbers from before the limits were kept are asked for, not shown as failed", async (w) => {
  assert.deepEqual((await w.ask({ follow: true })).plans.map((p) => [p.is, p.at, p.tried, p.rows]), [["asking", null, null, []]]);
}, { "claude:main": { signedIn: true, top: ROWS[1], usageAt: Date.now() } });
});

// --- herdr-ws-account itself, over stand-ins for the programs ---

const REPORT = JSON.stringify({ type: "result", usage_report: { rate_limits: { limits: [{ kind: "session", percent: 42, resets_at: "2026-12-31T10:00:00Z" }, { kind: "weekly_all", percent: 71, resets_at: null }] } } });
function cliWorld() {
  const h = fs.mkdtempSync("/tmp/p6-plans-");
  put(`${h}/bin/claude`, `#!/bin/sh\n[ "$1" = auth ] && { echo '{"loggedIn":false}'; exit 1; }\n[ -f "$HOME/fails" ] && exit 1\nprintf '%s\\n' '${REPORT}'\n`, 0o755);
  put(`${h}/bin/codex`, `#!/bin/sh\n[ -f "$HOME/fails" ] && exit 1\nread a\n[ -f "$HOME/deaf" ] && { exec 0<&-; echo '{"id":1,"result":{}}'; sleep 1; exit 0; }\necho '{"id":1,"result":{}}'\nread b\nread c\necho '{"id":2,"result":{"account":{"email":"robin@example.com","planType":"plus"}}}'\necho '{"id":3,"result":{"rateLimits":{"limitId":"codex","primary":{"usedPercent":12,"windowDurationMins":10080,"resetsAt":1799114400}}}}'\n`, 0o755);
  const run = (...args) => new Promise((done, fail) => execFile(process.execPath, [CLI, ...args], { cwd: h, env: { HOME: h, PATH: `${h}/bin:/usr/bin:/bin`, SHELL: "/usr/bin/false", USER: "robin", TMPDIR: "/tmp" }, timeout: 30000 }, (e, out, err) => (e ? fail(new Error(err)) : done(JSON.parse(out)))));
  return { h, run, cache: () => JSON.parse(fs.readFileSync(`${h}/.herdr/cache/accounts.json`, "utf8")), end: () => fs.rmSync(h, { recursive: true, force: true }) };
}
test("herdr-ws-account keeps every limit in the one cache, whoever asked, and answers with them only with --all", { skip: process.platform === "win32" }, async () => {
  const w = cliWorld(), r5 = { label: "5-hour", pct: 42, resets: Date.parse("2026-12-31T10:00:00Z") }, week = { label: "Week", pct: 71, resets: null };
  try {
    assert.deepEqual(await w.run("usage", "claude", "main"), { agent: "claude", id: "main", signedIn: true, top: week });
    assert.deepEqual((await w.run("usage", "claude", "main", "--all")).rows, [r5, week]);
    let c = w.cache()["claude:main"];
    assert.deepEqual([c.rows, c.rowsAt === c.usageAt, c.none, c.askAt <= c.usageAt], [[r5, week], true, false, true]);
    fs.writeFileSync(`${w.h}/fails`, "");
    await wait(5);
    await w.run("usage", "claude", "main");
    assert.equal((await w.run("usage", "codex", "main")).signedIn, null, "a program that says nothing isn't signed out");
    fs.rmSync(`${w.h}/fails`);
    fs.writeFileSync(`${w.h}/deaf`, "");
    assert.equal((await w.run("usage", "codex", "main")).signedIn, null, "nor one that stops listening halfway: the command still answers");
    fs.rmSync(`${w.h}/deaf`);
    const f = w.cache()["claude:main"];
    assert.deepEqual([f.rows, f.rowsAt, f.usageAt > f.rowsAt], [[r5, week], c.rowsAt, true], "the last ones stay");
    // Codex and the bar at once, many times: no entry is lost.
    await Promise.all([w.run("usage", "codex", "main"), w.run("note", "claude", "main", REPORT), w.run("note", "codex", "main", "--failed"), ...["a", "b", "c", "d"].map(() => w.run("note", "claude", "main", REPORT))]);
    c = w.cache();
    assert.deepEqual([c["claude:main"].rowsAt, c["codex:main"].rows, c["codex:main"].signedIn], [c["claude:main"].usageAt, [{ label: "Week", pct: 12, resets: 1799114400000 }], true]);
    assert.ok(!fs.existsSync(`${w.h}/.herdr/cache/accounts.json.lock`));
    // While another one writes, it waits: what that one wrote is still there afterwards.
    fs.mkdirSync(`${w.h}/.herdr/cache/accounts.json.lock`);
    const waits = w.run("note", "claude", "main", REPORT);
    await wait(700);
    put(`${w.h}/.herdr/cache/accounts.json`, { ...w.cache(), "claude:other": { signedIn: true } });
    fs.rmdirSync(`${w.h}/.herdr/cache/accounts.json.lock`);
    await waits;
    assert.deepEqual([w.cache()["claude:other"], w.cache()["claude:main"].usageAt > c["claude:main"].usageAt], [{ signedIn: true }, true]);
    await w.run("note", "claude", "main", "--failed");
    assert.deepEqual(w.cache()["claude:main"].top, week, "Settings > Accounts goes on showing it");
    await w.run("note", "claude", "main", "--signed-out");
    assert.deepEqual([w.cache()["claude:main"].signedIn, w.cache()["claude:main"].rows.length, w.cache()["claude:main"].top], [false, 2, null]);
    await w.run("usage", "agy", "main"); // it isn't there
    assert.deepEqual([w.cache()["bin:agy"], w.cache()["agy:main"].rowsAt], [false, null]);
  } finally { w.end(); }
});

test("a try that read nothing leaves the number Settings shows, unless it's signed out or there's none to tell", () => {
  const was = { top: ROWS[1], rowsAt: 5 }, top = (more, had = was) => usageFacts(had, { now: 9, ...more }).top;
  assert.deepEqual([top({}), top({ rows: [ROWS[0]] }), top({ signedIn: false }), top({ none: true }), top({}, {})], [ROWS[1], ROWS[0], null, null, null]);
});

test("the status bar: whose account it leaves alone, and what of an answer it keeps", () => {
  const now = Date.now(), E = 10 * MIN, data = (at, more) => ({ rows: ROWS, at: now - at, account: "main", ...more });
  assert.equal(leavesAlone(data(12 * MIN), { usageAt: now - 3 * MIN }, "main", E, now), true, "a phone's page asked");
  assert.equal(leavesAlone(data(10 * MIN), { usageAt: now - 9.7 * MIN }, "main", E, now), false, "its own last ask");
  assert.equal(leavesAlone(data(19 * MIN), { usageAt: now - 1 * MIN }, "main", E, now), false, "but its own numbers get no older than twenty minutes");
  assert.equal(leavesAlone(data(12 * MIN), { usageAt: now - 3 * MIN }, "2", E, now), false);
  assert.equal(leavesAlone({ rows: null, account: "main" }, { usageAt: now }, "main", E, now), false);
  assert.deepEqual(noteArgs("claude", { code: 0, stdout: `{"type":"system","email":"robin@example.com"}\n${REPORT}\n` }, false), [REPORT]);
  assert.deepEqual([noteArgs("claude", { code: 1, stdout: "" }, false), noteArgs("codex", { code: 1, stdout: "" }, true), noteArgs("agy", { code: 127 }, false), noteArgs("agy", null, false)], [["--failed"], ["--signed-out"], null, null]);
});
test("an account's name for a phone is never an address", () => {
  assert.deepEqual([nameOnly("claude", { id: "main" }, 0), nameOnly("codex", { id: "2" }, 1), nameOnly("claude", { id: "w", name: "Work" }, 1), nameOnly("claude", { id: "w", name: "robin@example.com" }, 1)], ["Claude", "Codex 2", "Work", "Claude 2"]);
});
test("the status bar keeps what it read in that one place", { skip: process.platform === "win32" }, async () => {
  const at = Date.parse("2026-12-30T10:00:00Z"), dir = fs.mkdtempSync("/tmp/p6-bar-");
  const calls = async () => {
    put(`${dir}/s.json`, { now: at, workspace: "acme", files: { "~/.herdr/cache/accounts.json": JSON.stringify({ "claude:main": { signedIn: true } }) }, programs: { "/claude -p .usage/": REPORT } });
    const out = await new Promise((done, fail) => execFile(process.execPath, [fileURLToPath(new URL("../scripts/drive.mjs", import.meta.url)), "ws-status", "--state", `${dir}/s.json`, "--json", "--all"], { timeout: 40000, maxBuffer: 1 << 26 }, (e, o, err) => (e ? fail(new Error(err || o)) : done(o))));
    return { notes: out.split("herdr-ws-account").filter((x) => /note/.test(x.slice(0, 40)) && /claude/.test(x.slice(0, 80))).length, report: out.includes("weekly_all") };
  };
  try { const r = await calls(); assert.ok(r.notes >= 1 && r.report, JSON.stringify(r)); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
