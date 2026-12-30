// An episode played on this Mac, for herdr-ws-listen (make.js runs these):
//
//   play <spec id> --workspace <ws> [--at <s>]   play it, from where it was left or from <s>
//   pause                                        stop the sound, keeping the place
//   seek [<spec id>] <s>, skip [<spec id>] <±s>  jump; with a spec that isn't the one playing or paused, only its place moves
//   speed <1|1.25|1.5|2>                         the person's speed, for every episode
//   player                                       what plays or is paused
//
// Each answers at once with { ok, player, rate }. A player process (player.js) exists only while sound plays: pause ends
// it, and play, a jump and a speed change start a new one at the right place. So there is one way, and nothing to keep in
// step. One command at a time works on it (a lock), so two never sound together. The files: ../playfacts.js.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { keyOf, validWs } from "./facts.js";
import { ROOT, at as files, alive, dirOf, drop, read, soundThere, started, take, write } from "./files.js";
import { PLAYER_FILE, RATES, SPEED_FILE, jumpTo, movedTo, placeAt, rateOf, stateFrom } from "../playfacts.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATE = path.join(os.homedir(), PLAYER_FILE), SPEED = path.join(os.homedir(), SPEED_FILE), LOCK = path.join(ROOT, ".playing");
export const GONE = "The episode's file is gone";

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const speed = () => rateOf(read(SPEED)?.rate);
const current = () => stateFrom(read(STATE));
const isOf = (s, ws, id) => s?.ws === ws && s?.id === id;
// Sound is coming out: the state says so and its player is that process still (the pid and when it started).
const live = (s) => Boolean(s?.playing) && alive(s);
// Where it has got to. A state that says playing with no player (Herdr was closed) is where it last wrote.
const positionOf = (s) => (live(s) ? movedTo(s, Date.now()) : s.at);

// The state's player ends, and is gone before anything else is written or started.
function silence(s) {
  if (!alive(s)) return;
  const end = (signal) => { try { process.kill(s.pid, signal); } catch { /* it has just ended */ } };
  end("SIGTERM");
  for (let i = 0; i < 40 && alive(s); i++) sleep(25);
  if (alive(s)) end("SIGKILL");
}

// The process the player lives with: Herdr's app, up from this command's parents, else its parent.
function keeper() {
  let pid = process.ppid;
  for (let i = 0; i < 12 && pid > 1; i++) {
    let line = "";
    try { line = execFileSync("ps", ["-o", "ppid=,comm=", "-p", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { break; }
    const [, parent, comm] = /^(\d+)\s+(.+)$/.exec(line) ?? [];
    if (!comm) break;
    if (path.basename(comm) === "Herdr") return pid;
    pid = Number(parent);
  }
  return process.ppid;
}

// Silent where Herdr itself is told to make no sound (HERDR_APP_NO_SOUND, as in the sandbox).
const volume = () => process.env.HERDR_LISTEN_VOLUME ?? (process.env.HERDR_APP_NO_SOUND ? "0" : "1");

// A new player, and the state that names it: the player waits to read its own pid there before it makes a sound.
function begin(s, at, rate) {
  const own = process.env.HERDR_LISTEN_PLAYER;
  const args = [files(dirOf(s.ws, s.id)).sound, String(at), String(rate), volume(), String(keeper()), STATE];
  const child = spawn(own ?? "osascript", own ? args : ["-l", "JavaScript", path.join(HERE, "player.js"), ...args], { detached: true, stdio: "ignore", cwd: os.homedir() });
  child.on("error", () => {});
  child.unref();
  const state = { ws: s.ws, id: s.id, title: s.title, seconds: s.seconds, at, wrote: Date.now(), playing: true, rate, pid: child.pid, started: child.pid ? started(child.pid) : "", made_at: s.made_at };
  if (!child.pid) Object.assign(state, { playing: false, error: "The episode can't be played" });
  write(STATE, state);
}

// The spec's episode as it's kept, ready to be played; throws when there's none or its file is gone.
function episodeOf(ws, id) {
  const p = files(dirOf(ws, id)), s = read(p.state);
  if (s?.state !== "ready") throw new Error("This spec has no episode to play");
  if (!soundThere(p)) {
    // Its place in the bottom bar goes: there is nothing left to play.
    const c = current();
    if (isOf(c, ws, id)) { silence(c); fs.rmSync(STATE, { force: true }); }
    throw new Error(GONE);
  }
  return { ws, id, title: read(p.script)?.episode?.title || id.split("/")[1], seconds: s.seconds, made_at: s.made_at };
}
const placeOf = (e) => placeAt(read(files(dirOf(e.ws, e.id)).place), e.made_at);
function keepPlace(s, at) {
  const dir = dirOf(s.ws, s.id);
  if (fs.existsSync(dir)) write(files(dir).place, { at, made_at: s.made_at });
}

function play(ws, id, from) {
  const e = episodeOf(ws, id), s = current(), mine = isOf(s, ws, id) && s.made_at === e.made_at;
  // A second press: it plays already.
  if (mine && from === null && live(s)) return;
  let at = from ?? (mine && !s.error ? positionOf(s) : placeOf(e));
  if (s) {
    const was = positionOf(s);
    silence(s);
    if (!mine && !s.error) keepPlace(s, was);
  }
  if (at >= e.seconds - 0.5) at = 0;
  begin(e, jumpTo(at, e.seconds), speed());
}

function pause() {
  const s = current();
  if (!s?.playing) return;
  const at = positionOf(s);
  silence(s);
  write(STATE, { ...s, at, wrote: Date.now(), playing: false });
  keepPlace(s, at);
}

// to: a second (by null) or a number of seconds from where it is (to null). ws and id: whose, else the current one's.
function move(ws, id, to, by) {
  const s = current();
  if (id && !(isOf(s, ws, id) && s.made_at === read(files(dirOf(ws, id)).state)?.made_at)) {
    const e = episodeOf(ws, id);
    return keepPlace(e, jumpTo(to ?? placeOf(e) + by, e.seconds));
  }
  if (!s) return;
  const e = episodeOf(s.ws, s.id);
  const at = jumpTo(to ?? positionOf(s) + by, e.seconds);
  if (live(s)) { silence(s); begin(e, at, s.rate); }
  else write(STATE, { ...s, at, wrote: Date.now(), playing: false, error: undefined });
  keepPlace(e, at);
}

function setSpeed(rate) {
  write(SPEED, { rate });
  const s = current();
  if (!s) return;
  if (!live(s)) return write(STATE, { ...s, rate, wrote: Date.now(), playing: false });
  const e = episodeOf(s.ws, s.id), at = positionOf(s);
  silence(s);
  begin(e, at, rate);
}

export function answer() {
  const s = current();
  return { ok: true, player: s && { ...s, playing: live(s) }, rate: speed() };
}

// One command at a time works on the player.
function alone(fn) {
  fs.mkdirSync(ROOT, { recursive: true, mode: 0o700 });
  const owner = { pid: process.pid, started: started(process.pid) };
  for (let i = 0; !take(LOCK, owner); i++) {
    if (i >= 200) throw new Error("The player is busy: try again");
    sleep(25);
  }
  try { return fn(); } finally { drop(LOCK); }
}

// A spec that's deleted: its episode stops sounding and leaves the bottom bar.
export function endPlaying(ws, id) {
  if (!isOf(current(), ws, id)) return;
  alone(() => {
    const s = current();
    if (!isOf(s, ws, id)) return;
    silence(s);
    fs.rmSync(STATE, { force: true });
  });
}

export const PLAY_VERBS = ["play", "pause", "seek", "skip", "speed", "player"];
// words: the command line's words after the verb. on: whether the experiment is (nothing starts a sound without it).
export function playCommand(verb, words, { ws, from, on }) {
  // With the experiment off there's no episode, also not one that was left paused.
  if (verb === "player") { try { on(); } catch { return { ...answer(), player: null }; } return answer(); }
  if (verb !== "pause") on();
  const named = keyOf(words[0]) ? words[0] : null, rest = named ? words.slice(1) : words;
  if (named && !validWs(ws)) throw new Error("Which workspace? Give --workspace <id>");
  const second = (v) => { if (v === undefined || v === "" || !Number.isFinite(Number(v))) throw new Error("How many seconds? Give a number"); return Number(v); };
  if (verb === "play" && !named) throw new Error("Which spec? Give its id, like acme/order-emails");
  if (verb === "speed" && !RATES.includes(Number(rest[0]))) throw new Error(`The speeds are ${RATES.join(", ")}`);
  const value = verb === "seek" || verb === "skip" ? second(rest[0]) : null;
  const start = from === null ? null : second(from);
  return alone(() => {
    if (verb === "play") play(ws, named, start);
    else if (verb === "pause") pause();
    else if (verb === "seek") move(ws, named, value, 0);
    else if (verb === "skip") move(ws, named, null, value);
    else setSpeed(Number(rest[0]));
    return answer();
  });
}
