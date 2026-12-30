// herdr-ws-listen: a spec as a spoken episode of two voices, for the Specs view. Nothing starts by itself: start is a
// press on Listen, and show only reads.
//
//   herdr-ws-listen show <spec id> --workspace <ws> [--json]     how far the spec's episode is, and its script
//   herdr-ws-listen start <spec id> --workspace <ws> [--json]    make it, or join the one being made; answers at once
//
// start leaves a job of its own behind (job <spec id>), so an episode goes on when the window that asked is closed:
//   writing   an agent writes the script from the spec
//   checking  a second one, that didn't write it, compares it with the spec; what it finds is corrected and compared once
//             more. Still wrong: it isn't spoken (state wrong)
//   voices    the voice maker gets the script and gives back a sound file, which is listened to by measure before it counts
// A script that passed is kept: when only the voices failed, the next start goes on from there, unless the spec changed.
// One episode is made at a time on this computer; another one waits (state waiting).
//
// Kept in ~/.herdr/listen/<workspace>/<home>__<slug>/ (only the person's own user reads it): state.json, script.json,
// episode.m4a. The voice maker is a program in voices/ here, or in ~/.herdr/voices/, named by "listen": { "voice" } in
// ~/.herdr/settings.jsonc (brave when it says nothing): voices/brave says what one gets and gives back.
// The agents here are Claude without tools, settings, hooks or files: they get the spec in their prompt and answer in JSON.
import { spawn, execFileSync, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { claudeBin, envFor } from "../connectors/claude.js";
import { saysSignedOut, planLimit } from "../accounts/facts.js";
import { ISOLATED_SETTINGS, parseReviewOutput } from "../alwaysfacts.js";
import { SETTINGS_FILE } from "../settingsfacts.js";
import { parseJsonc } from "../specfacts.js";
import { BUSY, CHECK_SCHEMA, SCRIPT_SCHEMA, SECONDS_MAX, answer, checkPrompt, episodeFrom, keyOf, scriptProblems, shorter, silent, soundProblem, validVoice, validWs, withUnnamed, withoutKeys, writePrompt } from "./facts.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SPEC = path.join(HERE, "..", "bin", "herdr-ws-spec"), SELF = path.join(HERE, "..", "bin", "herdr-ws-listen");
const ROOT = path.join(os.homedir(), ".herdr", "listen");
const AGENT_MS = 5 * 60e3, VOICE_MS = 6 * 60e3;
// Who writes and who compares: two models, so the second doesn't share the first one's blind spots.
const WRITER = "sonnet", CHECKER = "opus";

class Stopped extends Error { constructor(why, todo = null) { super(why); this.why = why; this.todo = todo; } }
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
function write(f, value) {
  const tmp = `${f}.${randomBytes(4).toString("hex")}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, f);
}
const settings = () => { try { return parseJsonc(fs.readFileSync(path.join(os.homedir(), SETTINGS_FILE), "utf8")) ?? {}; } catch { return {}; } };

// --- one at a time: a lock is a folder with its owner in it, and a dead owner's is taken over ---

const started = (pid) => { try { return execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { ...process.env, LC_ALL: "C", TZ: "UTC" }, stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
const alive = (o) => Boolean(o?.pid && o.started && started(o.pid) === o.started);
// What a job that is gone left running (its voice maker, an agent) ends before another one begins: each is the head of a
// process group of its own, noted in the lock with when it started, so a process id used again is never taken for it.
const reap = (o) => { if (alive(o?.child)) try { process.kill(-o.child.pid, "SIGTERM"); } catch { /* it has just ended */ } };
const ownerOf = (lock) => read(path.join(lock, "owner.json"));
function take(lock, owner) {
  const mine = `${lock}.${randomBytes(4).toString("hex")}`;
  fs.mkdirSync(mine, { recursive: true, mode: 0o700 });
  write(path.join(mine, "owner.json"), owner);
  // A rename onto a folder with something in it fails, so the lock appears with its owner or not at all.
  for (let i = 0; i < 2; i++) {
    try { fs.renameSync(mine, lock); return true; } catch { /* somebody has it */ }
    const o = ownerOf(lock);
    if (alive(o)) break;
    const old = `${lock}.${randomBytes(4).toString("hex")}`;
    try { fs.renameSync(lock, old); } catch { continue; }
    // Somebody else took the dead one's place between the look and the move: it goes back.
    if (alive(ownerOf(old))) { try { fs.renameSync(old, lock); } catch { /* it has moved on */ } break; }
    reap(ownerOf(old));
    fs.rmSync(old, { recursive: true, force: true });
  }
  fs.rmSync(mine, { recursive: true, force: true });
  return false;
}
const drop = (lock) => { if (ownerOf(lock)?.pid === process.pid) fs.rmSync(lock, { recursive: true, force: true }); };

// --- the voice maker ---

function voice() {
  const name = settings().listen?.voice ?? "brave";
  if (!validVoice(name)) throw new Stopped("The voice maker's name in the settings can't be used", `Correct "listen": { "voice" } in ~/${SETTINGS_FILE}.`);
  for (const f of [path.join(HERE, "voices", name), path.join(os.homedir(), ".herdr", "voices", name)]) if (fs.existsSync(f)) return f;
  throw new Stopped(`There's no voice maker called ${name}`, `Correct "listen": { "voice" } in ~/${SETTINGS_FILE}.`);
}
// Its line about where the script goes, asked once for each version of the program.
function about() {
  let f; try { f = voice(); } catch (e) { return `${e.message}.`; }
  const kept = path.join(ROOT, "about.json"), at = `${f} ${fs.statSync(f).mtimeMs}`, k = read(kept);
  if (k?.at === at && k.about) return k.about;
  const r = spawnSync(f, ["--about"], { encoding: "utf8", timeout: 10000 });
  const line = String(r.stdout ?? "").trim().split("\n")[0].slice(0, 200);
  if (r.status !== 0 || !line) return "Its voice maker doesn't say where the script goes.";
  fs.mkdirSync(ROOT, { recursive: true, mode: 0o700 });
  write(kept, { at, about: line });
  return line;
}

// --- a spec's folder ---

const dirOf = (ws, id) => path.join(ROOT, ws, keyOf(id));
const at = (dir) => ({ dir, begun: path.join(dir, ".begun.json"), state: path.join(dir, "state.json"), script: path.join(dir, "script.json"), sound: path.join(dir, "episode.m4a"), lock: path.join(dir, ".making") });
function show(ws, id) {
  const p = at(dirOf(ws, id)), script = read(p.script);
  let s = read(p.state);
  const busy = Boolean(s && BUSY.includes(s.state)), going = alive(ownerOf(p.lock));
  // Pressed, and its job hasn't said a word yet: what's kept is still the episode before.
  if (going ? !busy : alive(read(p.begun))) s = { state: "writing" };
  // Its job is gone without a last word (the computer went off, or it was stopped from outside).
  else if (busy && !going) s = { state: "failed", why: "It stopped before it was done", todo: "Try again." };
  if (s?.state === "ready" && !fs.existsSync(p.sound)) s = { state: "none" };
  return answer(s, { about: about(), episode: s && s.state !== "none" ? script?.episode ?? null : null, file: p.sound });
}
function start(ws, id) {
  if (process.platform !== "darwin") throw new Error("Listen works on macOS only for now");
  if (settings().experimental?.listen !== true) throw new Error("Listen is off: turn it on in Settings > Experimental");
  const p = at(dirOf(ws, id));
  fs.mkdirSync(p.dir, { recursive: true, mode: 0o700 });
  if (!alive(ownerOf(p.lock)) && !alive(read(p.begun))) {
    const child = spawn(process.execPath, [SELF, "job", id, "--workspace", ws], { detached: true, stdio: "ignore", cwd: os.homedir() });
    child.unref();
    write(p.begun, { pid: child.pid, started: started(child.pid) });
  }
  return show(ws, id);
}

// --- the job ---

// What the job has running. It ends with the job, however the job ends (reap, for one that was killed outright).
const locks = [];
let running = null;
function run(bin, args, options) {
  const child = spawn(bin, args, { ...options, detached: true });
  running = child.pid ? { pid: child.pid, started: started(child.pid) } : null;
  for (const l of locks) { const o = ownerOf(l); if (o?.pid === process.pid) write(path.join(l, "owner.json"), { ...o, child: running }); }
  child.on("close", () => { running = null; });
  return child;
}
const endOf = (child) => { try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); } };

function ask(model, prompt, schema) {
  const bin = claudeBin();
  if (!bin) throw new Stopped("Claude isn't on this computer", "Install Claude Code, then try again.");
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-listen-"));
  return new Promise((resolve, reject) => {
    const child = run(bin, ["-p", "--tools", "", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--setting-sources", "", "--settings", JSON.stringify(ISOLATED_SETTINGS),
      "--disable-slash-commands", "--no-session-persistence", "--model", model, "--output-format", "json", "--json-schema", JSON.stringify(schema)], { cwd, env: envFor("main"), stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.setEncoding("utf8").on("data", (d) => { out += d; });
    child.stderr.setEncoding("utf8").on("data", (d) => { if (err.length < 8000) err += d; });
    child.stdin.on("error", () => {});
    child.stdin.end(prompt);
    const t = setTimeout(() => endOf(child), AGENT_MS);
    const done = (code) => {
      clearTimeout(t);
      fs.rmSync(cwd, { recursive: true, force: true });
      const r = parseReviewOutput(out);
      if (code === 0 && r.ok) return resolve(r.review);
      const said = `${r.error ?? ""}\n${err}`;
      if (saysSignedOut(said)) return reject(new Stopped("Claude isn't signed in", "Sign in to Claude, then try again."));
      if (planLimit(said)) return reject(new Stopped("Claude's plan limit is reached", "Try again once it resets."));
      reject(new Stopped(code === null ? "The agent took too long" : "The agent didn't answer", "Try again."));
    };
    child.on("error", () => done(1));
    child.on("close", done);
  });
}

export function readSpec(ws, id) {
  const r = spawnSync(process.execPath, [SPEC, "spec", "show", id, "--workspace", ws, "--json"], { encoding: "utf8", timeout: 60000, maxBuffer: 32e6 });
  let j = null; try { j = JSON.parse(r.stdout); } catch { /* said below */ }
  if (!j?.text) throw new Stopped("The spec can't be read", "Look at it in Specs, then try again.");
  const spec = { title: j.title, text: j.text, decisions: j.decisions ?? [] };
  // The ones the spec itself brings (Proposes), whatever became of them since.
  spec.decisions = spec.decisions.map((d) => ({ title: d.title, status: d.status, proposed: d.own === true }));
  spec.sha = createHash("sha256").update(JSON.stringify([spec.title, spec.text])).digest("hex");
  return spec;
}

// The comparison is the one gate before the voices, so an answer without its lists isn't a pass. A key it quotes isn't kept.
function strings(v) {
  if (!Array.isArray(v)) throw new Stopped("The agent that checks the script gave no answer", "Try again.");
  return v.filter((x) => typeof x === "string" && x.trim()).map((x) => withoutKeys(x.trim()).slice(0, 400));
}
export async function makeScript(spec, step, most) {
  let episode = null, wrong = [], unnamed = [];
  for (let round = 0; round < 2; round++) {
    step("writing");
    episode = episodeFrom(await ask(WRITER, writePrompt(spec, { most, before: episode, wrong: [...wrong, ...unnamed.map((x) => `Nowhere named: ${x}.`)] }), SCRIPT_SCHEMA), spec.title);
    step("checking");
    wrong = scriptProblems(episode);
    unnamed = [];
    if (episode.turns.length) {
      const found = await ask(CHECKER, checkPrompt(spec, episode), CHECK_SCHEMA);
      wrong.push(...strings(found.wrong));
      unnamed = strings(found.unnamed);
    }
    if (!wrong.length && !unnamed.length) break;
  }
  if (!wrong.length && unnamed.length) { episode = withUnnamed(episode, unnamed); wrong = scriptProblems(episode); }
  return { episode, wrong };
}

// How long a sound file is and whether something is spoken in it, by the Mac's own tools.
function measure(file, tmp) {
  if (!fs.existsSync(file)) return { there: false };
  const seconds = Number(/estimated duration: ([\d.]+)/.exec(spawnSync("afinfo", [file], { encoding: "utf8", timeout: 30000 }).stdout ?? "")?.[1] ?? 0);
  if (!(seconds > 0)) return { there: true, seconds: 0 };
  const wav = path.join(tmp, "listen.wav");
  if (spawnSync("afconvert", ["-f", "WAVE", "-d", "LEI16@8000", "-c", "1", file, wav], { timeout: 120e3 }).status !== 0) return { there: true, seconds: 0 };
  const b = fs.readFileSync(wav), data = b.indexOf("data") + 8;
  const samples = new Int16Array((b.length - data) >> 1);
  for (let i = 0; i < samples.length; i++) samples[i] = b.readInt16LE(data + i * 2);
  return { there: true, seconds, isSilent: silent(samples, 8000) };
}
async function makeSound(maker, episode, p) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-listen-"));
  try {
    const script = path.join(tmp, "episode.json"), out = path.join(tmp, "episode.m4a");
    write(script, episode);
    const r = await new Promise((resolve) => {
      const child = run(maker, ["--script", script, "--out", out], { stdio: ["ignore", "pipe", "ignore"], cwd: tmp });
      let said = "", late = false;
      const t = setTimeout(() => { late = true; endOf(child); }, VOICE_MS);
      child.stdout.setEncoding("utf8").on("data", (d) => { said += d; });
      child.on("error", () => { clearTimeout(t); resolve(null); });
      child.on("close", () => { clearTimeout(t); let j = null; try { j = JSON.parse(said.trim().split("\n").pop()); } catch { /* said nothing usable */ } resolve(late ? { ok: false, why: "The voices took too long", todo: "Try again." } : j); });
    });
    if (!r) throw new Stopped("The voice maker didn't answer", "Try again.");
    if (!r.ok) throw new Stopped(String(r.why ?? "The voices couldn't be made").slice(0, 200), r.todo ? String(r.todo).slice(0, 200) : null);
    const m = measure(out, tmp), bad = soundProblem(m, episode);
    // Too long: the same script would be so again, so the next one is written, and shorter.
    if (bad && m.seconds > SECONDS_MAX) write(p.script, { ...read(p.script), passed: false, most: shorter(episode, m.seconds) });
    if (bad) throw new Stopped(bad, "Try again.");
    // Beside the old one first: a copy that breaks off leaves the old one whole.
    fs.copyFileSync(out, `${p.sound}.new`);
    fs.chmodSync(`${p.sound}.new`, 0o600);
    fs.renameSync(`${p.sound}.new`, p.sound);
    return { seconds: m.seconds, ...(typeof r.note === "string" && r.note ? { note: r.note.slice(0, 200) } : {}) };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

async function job(ws, id) {
  const p = at(dirOf(ws, id)), turn = path.join(ROOT, ".turn");
  fs.mkdirSync(p.dir, { recursive: true, mode: 0o700 });
  const owner = { pid: process.pid, started: started(process.pid), title: id };
  const before = read(p.state);
  if (!take(p.lock, owner)) return;               // another press was first: it's that one's episode
  locks.push(p.lock, turn);
  fs.rmSync(p.begun, { force: true });
  const step = (state, more = {}) => write(p.state, { state, ...more });
  process.on("exit", () => { reap({ child: running }); drop(turn); drop(p.lock); });
  for (const s of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(s, () => process.exit(1));
  try {
    step("writing");
    const maker = voice();                         // a wrong name is said before anything is written
    owner.title = readSpec(ws, id).title;
    while (!take(turn, owner)) { step("waiting", { waitsFor: ownerOf(turn)?.title ?? null }); await new Promise((r) => setTimeout(r, 1000)); }
    const spec = readSpec(ws, id);                 // as it is now: it may have changed while this one waited
    const kept = read(p.script);
    let episode = before?.state !== "ready" && kept?.passed && kept.spec === spec.sha ? kept.episode : null;
    if (!episode) {
      fs.rmSync(p.script, { force: true });
      const r = await makeScript(spec, step, kept?.most);
      // A script with a key in it isn't kept or shown either.
      write(p.script, { spec: spec.sha, ...(kept?.most ? { most: kept.most } : {}), passed: !r.wrong.length, episode: r.episode });
      if (r.wrong.length) { if (scriptProblems(r.episode).some((w) => /looks like a key/.test(w))) fs.rmSync(p.script, { force: true }); step("wrong", { wrong: r.wrong }); return; }
      episode = r.episode;
    }
    step("voices");
    const sound = await makeSound(maker, episode, p);
    step("ready", { ...sound, made_at: new Date().toISOString(), spec: spec.sha });
  } catch (e) {
    step("failed", e instanceof Stopped ? { why: e.why, todo: e.todo } : { why: "Something went wrong", todo: "Try again." });
    if (!(e instanceof Stopped)) try { fs.writeFileSync(path.join(p.dir, "error.txt"), String(e?.stack ?? e), { mode: 0o600 }); } catch { /* the page says it failed */ }
  }
}

export async function main(argv) {
  const words = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--workspace"), [cmd, id] = words;
  const ws = argv[argv.indexOf("--workspace") + 1];
  try {
    if (!["show", "start", "job"].includes(cmd)) throw new Error("herdr-ws-listen show|start <spec id> --workspace <ws>");
    if (!keyOf(id)) throw new Error("Which spec? Give its id, like acme/order-emails");
    if (!argv.includes("--workspace") || !validWs(ws)) throw new Error("Which workspace? Give --workspace <id>");
    if (cmd === "job") return await job(ws, id);
    console.log(JSON.stringify(cmd === "show" ? show(ws, id) : start(ws, id)));
  } catch (e) {
    console.log(JSON.stringify({ ok: false, error: String(e?.message ?? e) }));
    process.exitCode = 2;
  }
}
