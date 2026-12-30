// An episode played on this Mac: herdr-ws-listen's play, pause, seek, skip, speed and player, run for real in a home of
// their own with a stand-in in place of the player, and player.js itself run over a stand-in for the Mac's objects.
// Nothing makes a sound.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const MOD = join(dirname(fileURLToPath(import.meta.url)), "..", "mods", "ws-switcher");
const BIN = join(MOD, "bin/herdr-ws-listen");
const MAC = { skip: process.platform !== "darwin" && "Listen is for macOS" };
const A = "acme/order-emails", B = "acme/search-by-date";
const MADE = "2026-01-12T14:20:00.000Z";
const json = (f) => JSON.parse(readFileSync(f, "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const there = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until(look, what, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (look()) return;
  assert.fail(`never: ${what}`);
}

// Says it was started and, while the state names its pid, writes there where it is, as player.js does.
const STAND_IN = `#!/usr/bin/env node
const fs = require("node:fs");
const [file, at, rate, volume, keeper, state] = process.argv.slice(2);
fs.appendFileSync(process.env.PLAYERS, JSON.stringify({ pid: process.pid, file, at: Number(at), rate: Number(rate), volume, keeper: Number(keeper) }) + "\\n");
const t0 = Date.now();
setInterval(() => {
  try {
    const s = JSON.parse(fs.readFileSync(state, "utf8"));
    if (s.pid !== process.pid) return;
    fs.writeFileSync(state + ".t", JSON.stringify({ ...s, at: Number(at) + (Date.now() - t0) / 1000 * Number(rate), wrote: Date.now() }), { mode: 0o600 });
    fs.renameSync(state + ".t", state);
  } catch {}
}, 100);
setTimeout(() => process.exit(), 30000);
`;

function world(t, { on = true } = {}) {
  const home = mkdtempSync(join(tmpdir(), "herdr-play-"));
  const at = (p) => join(home, p);
  const write = (p, text, mode) => { mkdirSync(dirname(at(p)), { recursive: true }); writeFileSync(at(p), text, mode ? { mode } : undefined); };
  write(".herdr/settings.jsonc", JSON.stringify({ experimental: { listen: on } }));
  write("stand-in", STAND_IN, 0o755);
  const spec = (id, made_at = MADE, seconds = 278) => {
    const dir = `.herdr/listen/acme/${id.replace("/", "__")}`;
    write(`${dir}/state.json`, JSON.stringify({ state: "ready", seconds, made_at }));
    write(`${dir}/script.json`, JSON.stringify({ passed: true, episode: { title: id === A ? "Order emails" : "Search by date", turns: [] } }));
    write(`${dir}/episode.m4a`, "not really a sound");
    return dir;
  };
  const env = { ...process.env, HOME: home, HERDR_LISTEN_PLAYER: at("stand-in"), HERDR_LISTEN_VOLUME: "0", PLAYERS: at("players.jsonl"), PATH: `${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin` };
  const args = (words) => [BIN, ...words.split(" "), "--workspace", "acme", "--json"];
  const cmd = (words) => JSON.parse(spawnSync(process.execPath, args(words), { encoding: "utf8", env, timeout: 30000 }).stdout);
  const later = (words) => new Promise((resolve) => {
    const c = spawn(process.execPath, args(words), { env });
    let out = "";
    c.stdout.on("data", (d) => { out += d; });
    c.on("close", () => resolve(JSON.parse(out)));
  });
  const players = () => (existsSync(env.PLAYERS) ? readFileSync(env.PLAYERS, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  // A new one has said it's started.
  const player = async (n) => { await until(() => players().length >= n, `player ${n} starts`); return players()[n - 1]; };
  // The stand-ins that run now, also one that hasn't said a word yet.
  const sounding = () => execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" }).split("\n")
    .filter((l) => l.includes(at("stand-in"))).map((l) => ({ pid: Number.parseInt(l, 10) }));
  t.after(async () => { for (const p of sounding()) try { process.kill(p.pid, "SIGKILL"); } catch {} await sleep(50); rmSync(home, { recursive: true, force: true }); });
  const state = () => (existsSync(at(".herdr/listen/.player.json")) ? json(at(".herdr/listen/.player.json")) : null);
  const place = (id) => { const f = at(`.herdr/listen/acme/${id.replace("/", "__")}/place.json`); return existsSync(f) ? json(f).at : null; };
  return { home, at, write, spec, cmd, later, players, player, sounding, state, place, env };
}

test("play, pause and resume: one process only while it sounds", MAC, async (t) => {
  const w = world(t);
  const dir = w.spec(A);
  const first = w.cmd(`play ${A}`);
  assert.equal(first.ok, true);
  assert.deepEqual({ title: first.player.title, id: first.player.id, ws: first.player.ws, playing: first.player.playing, at: first.player.at, rate: first.player.rate, seconds: first.player.seconds, made_at: first.player.made_at },
    { title: "Order emails", id: A, ws: "acme", playing: true, at: 0, rate: 1, seconds: 278, made_at: MADE });
  const one = await w.player(1);
  assert.deepEqual({ file: one.file, at: one.at, rate: one.rate, volume: one.volume }, { file: w.at(`${dir}/episode.m4a`), at: 0, rate: 1, volume: "0" });
  assert.equal(one.pid, first.player.pid);
  assert.equal(statSync(w.at(".herdr/listen/.player.json")).mode & 0o777, 0o600);
  await sleep(600);
  const paused = w.cmd("pause").player;
  assert.equal(paused.playing, false);
  assert.ok(paused.at >= 0.5 && paused.at < 15, `paused at ${paused.at}`);
  assert.ok(!there(one.pid), "its player is gone");
  assert.equal(w.place(A), paused.at);
  w.cmd(`play ${A}`);
  const two = await w.player(2);
  assert.equal(two.at, paused.at);
  assert.equal(w.sounding().length, 1);
  w.cmd(`play ${A}`);
  await sleep(300);
  assert.equal(w.players().length, 2, "a second press starts nothing");
});

test("a jump and the speed start a new player at the right place; paused, they only move", MAC, async (t) => {
  const w = world(t);
  w.spec(A);
  w.spec(B);
  w.cmd(`play ${A}`);
  const one = await w.player(1);
  assert.equal(w.cmd(`seek ${A} 100`).player.at, 100);
  const two = await w.player(2);
  assert.equal(two.at, 100);
  assert.ok(!there(one.pid));
  w.cmd("skip 15");
  assert.ok(Math.abs((await w.player(3)).at - 115) < 5);
  w.cmd("skip -15");
  assert.ok(Math.abs((await w.player(4)).at - 100) < 5);
  assert.equal(w.cmd("speed 1.5").rate, 1.5);
  const five = await w.player(5);
  assert.equal(five.rate, 1.5);
  assert.ok(Math.abs(five.at - 100) < 8);
  assert.equal(w.sounding().length, 1);
  w.cmd("pause");
  assert.equal(w.cmd("seek 400").player.at, 277, "a second short of the end");
  assert.equal(w.cmd("skip -500").player.at, 0);
  assert.equal(w.cmd("seek 60").player.playing, false);
  assert.equal(w.cmd("speed 2").player.rate, 2);
  await sleep(300);
  assert.equal(w.players().length, 5, "nothing sounds by moving");
  // The speed is the person's: another spec has it too.
  w.cmd(`play ${B}`);
  assert.equal((await w.player(6)).rate, 2);
});

test("a jump on a spec that isn't the one playing moves only its place", MAC, async (t) => {
  const w = world(t);
  w.spec(A);
  w.spec(B);
  w.cmd(`play ${A}`);
  const one = await w.player(1);
  const got = w.cmd(`seek ${B} 40`);
  assert.equal(got.player.id, A);
  assert.equal(got.player.playing, true);
  assert.equal(w.place(B), 40);
  w.cmd(`skip ${B} 15`);
  assert.equal(w.place(B), 55);
  assert.ok(there(one.pid));
  w.cmd(`play ${B}`);
  assert.equal((await w.player(2)).at, 55);
});

test("another spec stops the first, which keeps its place; a new episode starts at 0", MAC, async (t) => {
  const w = world(t);
  w.spec(A);
  w.spec(B);
  w.cmd(`play ${A} --at 50`);
  const one = await w.player(1);
  await sleep(300);
  const got = w.cmd(`play ${B}`);
  assert.equal(got.player.id, B);
  assert.equal((await w.player(2)).at, 0);
  assert.ok(!there(one.pid));
  assert.equal(w.sounding().length, 1);
  assert.ok(w.place(A) > 50 && w.place(A) < 65, `left at ${w.place(A)}`);
  w.cmd(`play ${A}`);
  assert.equal((await w.player(3)).at, w.place(A));
  w.cmd("pause");
  w.spec(A, "2026-02-01T00:00:00.000Z");
  w.cmd(`play ${A}`);
  assert.equal((await w.player(4)).at, 0);
});

test("two presses at once: one player", MAC, async (t) => {
  const w = world(t);
  w.spec(A);
  w.spec(B);
  const both = await Promise.all([w.later(`play ${A}`), w.later(`play ${B}`), w.later(`play ${A}`)]);
  assert.ok(both.every((r) => r.ok), JSON.stringify(both));
  await until(() => w.players().some((p) => p.pid === w.state().pid), "the last one starts");
  assert.deepEqual(w.sounding(), [{ pid: w.state().pid }]);
});

test("Herdr closed: what says it plays reads as paused where it last wrote, and goes on from there", MAC, async (t) => {
  const w = world(t);
  w.spec(A);
  w.cmd(`play ${A} --at 30`);
  const one = await w.player(1);
  await until(() => w.state().at > 30.3, "it moves");
  process.kill(one.pid, "SIGKILL");
  await until(() => !there(one.pid), "gone");
  const last = w.state().at;
  assert.equal(w.state().playing, true);
  await sleep(500);
  const got = w.cmd("player").player;
  assert.equal(got.playing, false);
  assert.equal(got.at, last);
  w.cmd(`play ${A}`);
  assert.equal((await w.player(2)).at, last);
});

test("a pid used again is never ended for the player", MAC, async (t) => {
  const w = world(t);
  w.spec(A);
  const bystander = spawn("sleep", ["30"]);
  t.after(() => bystander.kill("SIGKILL"));
  w.write(".herdr/listen/.player.json", JSON.stringify({ ws: "acme", id: A, title: "Order emails", seconds: 278, at: 10, wrote: Date.now(), playing: true, rate: 1, pid: bystander.pid, started: "Mon Jan  1 00:00:00 2001", made_at: MADE }));
  w.cmd("pause");
  await sleep(100);
  assert.ok(there(bystander.pid));
  assert.equal(w.state().at, 10);
});

test("at the end it's from the start again", MAC, async (t) => {
  const w = world(t);
  const dir = w.spec(A);
  w.write(`${dir}/place.json`, JSON.stringify({ at: 277.8, made_at: MADE }));
  w.cmd(`play ${A}`);
  assert.equal((await w.player(1)).at, 0);
});

test("the file gone or empty: said, and nothing is left in the bar", MAC, async (t) => {
  const w = world(t);
  const dir = w.spec(A);
  w.cmd(`play ${A}`);
  const one = await w.player(1);
  w.cmd("pause");
  rmSync(w.at(`${dir}/episode.m4a`));
  const shown = w.cmd(`show ${A}`);
  assert.deepEqual({ state: shown.state, why: shown.why, todo: shown.todo, kept: shown.kept }, { state: "failed", why: "The episode's file is gone", todo: "Try again to make a new one.", kept: true });
  assert.deepEqual(w.cmd(`play ${A}`), { ok: false, error: "The episode's file is gone" });
  assert.equal(w.state(), null);
  assert.ok(!there(one.pid));
  w.write(`${dir}/episode.m4a`, "");
  assert.equal(w.cmd(`show ${A}`).state, "failed");
  assert.equal(w.cmd(`play ${A}`).ok, false);
  assert.equal(w.players().length, 1);
});

test("off in Settings: nothing starts a sound; what plays can still be paused", MAC, async (t) => {
  const w = world(t);
  w.spec(A);
  w.cmd(`play ${A}`);
  const one = await w.player(1);
  w.write(".herdr/settings.jsonc", "{}");
  for (const verb of [`play ${A}`, "seek 10", "skip 15", "speed 2"]) assert.match(w.cmd(verb).error, /Listen is off/, verb);
  assert.equal(w.cmd("pause").player.playing, false);
  assert.ok(!there(one.pid));
  assert.equal(w.players().length, 1);
});

test("the pid it lives with is Herdr's app, up from the command, else the command's parent", MAC, async (t) => {
  const w = world(t);
  w.spec(A);
  w.cmd(`play ${A}`);
  // No Herdr above a test: the parent, which is this process.
  const plain = (await w.player(1)).keeper;
  if (!execFileSync("ps", ["-o", "comm=", "-p", String(plain)], { encoding: "utf8" }).trim().endsWith("Herdr")) assert.equal(plain, process.pid);
  w.cmd("pause");
  // A program called Herdr, a shell under it, and the command under that.
  symlinkSync(process.execPath, w.at("Herdr"));
  w.write("app.cjs", `const { spawnSync } = require("node:child_process");
const r = spawnSync("sh", ["-c", '"$0" "$@"; true', process.execPath.replace(/Herdr$/, "node"), ${JSON.stringify(BIN)}, "play", "${A}", "--workspace", "acme"], { encoding: "utf8" });
console.log(process.pid);`);
  const app = spawnSync(w.at("Herdr"), [w.at("app.cjs")], { encoding: "utf8", env: w.env, timeout: 30000 });
  assert.equal((await w.player(2)).keeper, Number(app.stdout.trim()), app.stderr);
});

// --- player.js, over a stand-in for the Mac's objects ---

const SOURCE = readFileSync(join(MOD, "listen/player.js"), "utf8");
// The state file names this player; each turn of its loop is half a second of the episode. onWait(n, sound): between.
function runPlayer({ from = 0, rate = 1, duration = 3, broken = false, stuck = false, keeperGone = () => false, onWait = () => {}, pid = 100 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "herdr-player-"));
  const stateFile = join(dir, ".player.json");
  mkdirSync(join(dir, "acme/acme__order-emails"), { recursive: true });
  writeFileSync(stateFile, JSON.stringify({ ws: "acme", id: A, pid, at: from, playing: true, made_at: MADE }));
  const seen = [], sound = { playing: false, currentTime: 0, duration, rate: 1, volume: 1, stopped: false };
  let waits = 0;
  const ns = (text) => ({ isNil: () => text === null, js: text });
  const $ = (v) => ({ dataUsingEncoding: () => v, v });
  Object.assign($, {
    NSUTF8StringEncoding: 4,
    NSProcessInfo: { processInfo: { processIdentifier: 100 } },
    NSDate: { dateWithTimeIntervalSinceNow: (s) => s },
    NSRunLoop: { currentRunLoop: { runUntilDate: (s) => {
      if (++waits > 200) throw new Error("the player never ends");
      if (s < 0.5) return;
      if (sound.playing && !stuck) {
        sound.currentTime += s * sound.rate;
        if (sound.currentTime >= sound.duration) { sound.playing = false; sound.currentTime = 0; }
      }
      if (existsSync(stateFile)) seen.push(json(stateFile));
      onWait(seen.length, { sound, stateFile });
    } } },
    NSString: { stringWithContentsOfFileEncodingError: (f) => ns(existsSync(f) ? readFileSync(f, "utf8") : null) },
    NSFileManager: { defaultManager: {
      createFileAtPathContentsAttributes: (f, data, attrs) => { writeFileSync(f, data, { mode: attrs.v.NSFilePosixPermissions }); return true; },
      removeItemAtPathError: (f) => { rmSync(f); return true; },
    } },
    NSURL: { fileURLWithPath: (p) => p },
    AVAudioPlayer: { alloc: { initWithContentsOfURLError: () => Object.defineProperties(sound, {
      isNil: { value: () => broken }, prepareToPlay: { get: () => true }, play: { get: () => { sound.playing = true; return true; } },
    }) } },
    rename: (a, b) => renameSync(a, b),
    kill: () => (keeperGone(waits) ? -1 : 0),
  });
  runInNewContext(`${SOURCE}\nrun(argv)`, { $, ObjC: { import: () => {}, bindFunction: () => {} }, argv: ["/x/episode.m4a", String(from), String(rate), "0", "7", stateFile] });
  const end = existsSync(stateFile) ? json(stateFile) : null;
  const placeFile = join(dir, "acme/acme__order-emails/place.json");
  const place = existsSync(placeFile) ? json(placeFile) : null;
  const mode = existsSync(stateFile) ? statSync(stateFile).mode & 0o777 : null;
  rmSync(dir, { recursive: true, force: true });
  return { seen, end, place, mode, sound };
}

test("the player writes where it is, and at the end the state goes and the place is 0", () => {
  const r = runPlayer({ duration: 3 });
  assert.deepEqual(r.seen.slice(1, 4).map((s) => s.at), [0.5, 1, 1.5]);
  assert.equal(r.end, null);
  assert.deepEqual(r.place, { at: 0, made_at: MADE });
  assert.equal(r.sound.volume, 0);
  const fast = runPlayer({ from: 1, rate: 1.5, duration: 4 });
  assert.equal(fast.seen[1].at, 1.75);
  assert.equal(fast.end, null);
});

test("the pid it lives with is gone: it stops within a second or so, and says paused", () => {
  const r = runPlayer({ duration: 600, keeperGone: (waits) => waits >= 6 });
  assert.equal(r.end.playing, false);
  assert.ok(r.end.at >= 2.5 && r.end.at <= 4, `at ${r.end.at}`);
  assert.equal(r.mode, 0o600);
});

test("one that was replaced never writes over the new one, and one never named makes no sound", () => {
  const taken = { ws: "acme", id: B, pid: 200, at: 9, playing: true };
  const r = runPlayer({ duration: 600, onWait: (n, { stateFile }) => { if (n === 3) writeFileSync(stateFile, JSON.stringify(taken)); } });
  assert.deepEqual(r.end, taken);
  assert.equal(r.place, null);
  const never = runPlayer({ pid: 999 });
  assert.equal(never.sound.playing, false);
  assert.equal(never.end.at, 0);
});

test("a file it can't play, or one that breaks off, is said", () => {
  assert.equal(runPlayer({ broken: true }).end.error, "The episode can't be played");
  const stuck = runPlayer({ duration: 600, stuck: true, onWait: (n, { sound }) => { if (n === 2) sound.playing = false; } });
  assert.equal(stuck.end.error, "The episode can't be played");
  const broke = runPlayer({ duration: 600, onWait: (n, { sound }) => { if (n === 5) sound.playing = false; } });
  assert.equal(broke.end.error, undefined);
  assert.equal(broke.end.playing, false);
  assert.ok(broke.end.at > 0 && broke.end.at < 600);
});
