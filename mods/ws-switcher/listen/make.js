// herdr-ws-listen: a spec as a spoken episode of two voices, for the Specs view. Nothing starts by itself: start is a
// press on Listen, and show only reads. Playing one: play.js, which says its own verbs.
//
//   herdr-ws-listen show <spec id> --workspace <ws> [--json]     how far the spec's episode is, and its script
//   herdr-ws-listen start <spec id> --workspace <ws> [--json]    make it, or join the one being made; answers at once
//   herdr-ws-listen stop <spec id> --workspace <ws> [--json]     stop the one being made; answers at once
//   herdr-ws-listen forget <spec id> --workspace <ws>            the spec is deleted: its episode and script go
//
// start leaves a job of its own behind (job <spec id>), so an episode goes on when the window that asked is closed:
//   writing   an agent writes the script from the spec
//   checking  a second one, that didn't write it, compares it with the spec; what it finds is corrected and compared once
//             more. Still wrong: it isn't spoken (state wrong)
//   voices    the voice maker gets the script and gives back a sound file, which is listened to by measure before it counts
// A script that passed is kept: when only the voices failed, or it was stopped, the next start goes on from there, unless
// the spec changed. One episode is made at a time on this computer; another one waits (state waiting). An episode that's
// there stays, with its script, until a new one is whole. Stop, and the switch turned off, end the agents at once; the
// voice maker is asked to end (SIGTERM) and has 30 s, then it and its process group are ended for good.
//
// Kept in ~/.herdr/listen/<workspace>/<home>__<slug>/ (only the person's own user reads it): state.json, script.json,
// episode.m4a, and job.json and next.json for the one being made (files.js). The voice maker is a program in voices/ here, or in ~/.herdr/voices/, named by "listen": { "voice" } in
// ~/.herdr/settings.jsonc (brave when it says nothing): voices/brave says what one gets and gives back.
// The agents here are Claude without tools, settings, hooks or files: they get the spec in their prompt and answer in JSON.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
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
import { ROOT, at, alive, dirOf, drop, ownerOf, read, reap, runFolder, soundThere, started, sweepRunFolders, take, write } from "./files.js";
import { GONE, PLAY_VERBS, endPlaying, playCommand } from "./play.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SPEC = path.join(HERE, "..", "bin", "herdr-ws-spec"), SELF = path.join(HERE, "..", "bin", "herdr-ws-listen");
const AGENT_MS = 5 * 60e3, VOICE_MS = 6 * 60e3;
// How long a voice maker that's asked to end has (a test makes it short).
const GRACE_MS = Number(process.env.HERDR_LISTEN_GRACE_MS) || 30e3;
// Who writes and who compares: two models, so the second doesn't share the first one's blind spots.
const WRITER = "sonnet", CHECKER = "opus";

class Stopped extends Error { constructor(why, todo = null) { super(why); this.why = why; this.todo = todo; } }
const settings = () => { try { return parseJsonc(fs.readFileSync(path.join(os.homedir(), SETTINGS_FILE), "utf8")) ?? {}; } catch { return {}; } };
// Turned off while one is made. A file that's half written says nothing.
function switchedOff() {
  let text; try { text = fs.readFileSync(path.join(os.homedir(), SETTINGS_FILE), "utf8"); } catch (e) { return e.code === "ENOENT"; }
  try { const j = parseJsonc(text); return Boolean(j) && typeof j === "object" && j.experimental?.listen !== true; } catch { return false; }
}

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

// --- where a spec's episode stands ---

// Who is at it now: the job with the lock, or one that's pressed and hasn't said a word yet.
function ownerNow(p) {
  const o = ownerOf(p.lock);
  if (alive(o)) return o;
  const b = read(p.begun);
  return alive(b) ? b : null;
}
const wordFor = (p, o) => { const m = read(p.stop); return o && m?.pid === o.pid && m.started === o.started ? m : null; };
// Whether the spec says something else than when the episode was made. readSpec takes what it says, not its front
// matter; a spec that can't be read is left unmarked.
function changed(ws, id, sha) {
  if (!sha) return false;
  try { return readSpec(ws, id).sha !== sha; } catch { return false; }
}
function look(ws, id) {
  const p = at(dirOf(ws, id));
  // Who is at it is looked at first: a job that ends in between has then written its last word.
  const owner = ownerNow(p), state = read(p.state);
  // (before job.json, how it went was kept in the state)
  let job = read(p.job) ?? (state && state.state !== "ready" ? state : null);
  const say = (s, more) => answer(s, { about: about(), file: p.sound, ...more });
  if (owner && BUSY.includes(job?.state)) return say(wordFor(p, owner) ? { state: "stopping" } : job);
  // Its job is gone without a last word (the computer went off, or it was stopped from outside).
  if (BUSY.includes(job?.state)) job = { state: "failed", why: "It stopped before it was done", todo: "Try again." };
  const stopped = job?.state === "stopped" ? job.note : "";
  const outcome = ["failed", "wrong"].includes(job?.state) ? job : null;
  const ready = state?.state === "ready" ? state : null;
  const script = read(p.script)?.episode ?? null, next = read(p.next);
  if (ready && soundThere(p)) return say(ready, { episode: script, stopped, remake: outcome && { ...outcome, kept: next?.passed }, old: changed(ws, id, ready.spec) });
  if (outcome) return say(outcome, { episode: next?.episode ?? script, stopped });
  if (ready) return say({ state: "failed", why: GONE, todo: "Try again to make a new one." }, { episode: next?.episode ?? script, stopped });
  return say(null, { stopped });
}
// Nothing is made and nothing sounds without the experiment, on the Mac.
function on() {
  if (process.platform !== "darwin") throw new Error("Listen works on macOS only for now");
  if (settings().experimental?.listen !== true) throw new Error("Listen is off: turn it on in Settings > Experimental");
}
function start(ws, id) {
  on();
  const p = at(dirOf(ws, id));
  fs.mkdirSync(p.dir, { recursive: true, mode: 0o700 });
  if (!ownerNow(p)) {
    write(p.job, { state: "writing" });
    const child = spawn(process.execPath, [SELF, "job", id, "--workspace", ws], { detached: true, stdio: "ignore", cwd: os.homedir() });
    child.unref();
    write(p.begun, { pid: child.pid, started: started(child.pid) });
  }
  return look(ws, id);
}
// The word is for the job that runs now, so a later press isn't stopped by it. No job: nothing happens.
function stop(ws, id) {
  const p = at(dirOf(ws, id)), o = ownerNow(p);
  if (o) write(p.stop, { pid: o.pid, started: o.started });
  return look(ws, id);
}
// A deleted spec: what plays of it ends, what's made of it is stopped, and its folder goes, by its job when one is at it.
function forget(ws, id) {
  const p = at(dirOf(ws, id));
  endPlaying(ws, id);
  const o = ownerNow(p);
  if (!o) fs.rmSync(p.dir, { recursive: true, force: true });
  else {
    write(p.stop, { pid: o.pid, started: o.started, gone: true });
    for (const name of fs.readdirSync(p.dir)) {
      const f = path.join(p.dir, name);
      if (![p.lock, p.stop, p.begun, p.job].includes(f)) fs.rmSync(f, { recursive: true, force: true });
    }
  }
  return { ok: true };
}

// --- the job ---

// What the job has running. It ends with the job, however the job ends (reap, for one that was killed outright).
const locks = [], folders = new Set();
let running = null, live = null, stopped = false, note = "";
let halted = () => stopped;
const newFolder = () => { const d = runFolder(); folders.add(d); return d; };
const gone = (d) => { fs.rmSync(d, { recursive: true, force: true }); folders.delete(d); };
function run(bin, args, options, voiceMaker = false) {
  const child = spawn(bin, args, { ...options, detached: true });
  running = child.pid ? { pid: child.pid, started: started(child.pid) } : null;
  live = { child, voiceMaker };
  for (const l of locks) { const o = ownerOf(l); if (o?.pid === process.pid) write(path.join(l, "owner.json"), { ...o, child: running }); }
  child.on("close", () => { running = null; live = null; });
  return child;
}
const endOf = (child) => { try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); } };
function stopNow() {
  if (stopped) return;
  stopped = true;
  if (!live) return;
  const { child, voiceMaker } = live;
  if (!voiceMaker) return endOf(child);
  child.kill("SIGTERM");
  const t = setTimeout(() => { endOf(child); child.stdout?.destroy(); }, GRACE_MS);
  child.on("close", () => clearTimeout(t));
}
const check = () => { if (halted()) throw new Stopped("Stopped"); };

function ask(model, prompt, schema) {
  const bin = claudeBin();
  if (!bin) throw new Stopped("Claude isn't on this computer", "Install Claude Code, then try again.");
  check();
  const cwd = newFolder();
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
      gone(cwd);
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
  const bytes = fs.statSync(file).size;
  const wav = path.join(tmp, "listen.wav");
  if (spawnSync("afconvert", ["-f", "WAVE", "-d", "LEI16@8000", "-c", "1", file, wav], { timeout: 120e3 }).status !== 0) return { there: true, seconds: 0 };
  const b = fs.readFileSync(wav), data = b.indexOf("data") + 8;
  const samples = new Int16Array((b.length - data) >> 1);
  for (let i = 0; i < samples.length; i++) samples[i] = b.readInt16LE(data + i * 2);
  return { there: true, seconds, bytes, isSilent: silent(samples, 8000) };
}
// The new sound is left beside the old one (episode.m4a.new): the job puts it in its place.
async function makeSound(maker, episode, p) {
  check();
  const tmp = newFolder();
  try {
    const script = path.join(tmp, "episode.json"), out = path.join(tmp, "episode.m4a");
    write(script, episode);
    const r = await new Promise((resolve) => {
      const child = run(maker, ["--script", script, "--out", out], { stdio: ["ignore", "pipe", "ignore"], cwd: tmp }, true);
      let said = "", late = false;
      const t = setTimeout(() => { late = true; endOf(child); }, VOICE_MS);
      child.stdout.setEncoding("utf8").on("data", (d) => { said += d; });
      child.on("error", () => { clearTimeout(t); resolve(null); });
      // Asked to end, it may leave something of its own behind: its group goes with it.
      child.on("close", () => { clearTimeout(t); if (stopped) endOf(child); let j = null; try { j = JSON.parse(said.trim().split("\n").pop()); } catch { /* said nothing usable */ } resolve(late ? { ok: false, why: "The voices took too long", todo: "Try again." } : j); });
    });
    // Something to know all the same, also after a stop (a tab that stayed open).
    if (typeof r?.note === "string") note = r.note.slice(0, 200);
    check();
    if (!r) throw new Stopped("The voice maker didn't answer", "Try again.");
    if (!r.ok) throw new Stopped(String(r.why ?? "The voices couldn't be made").slice(0, 200), r.todo ? String(r.todo).slice(0, 200) : null);
    const m = measure(out, tmp), bad = soundProblem(m, episode);
    // Too long: the same script would be so again, so the next one is written, and shorter.
    if (bad && m.seconds > SECONDS_MAX) write(p.next, { ...read(p.next), passed: false, most: shorter(episode, m.seconds) });
    if (bad) throw new Stopped(bad, "Try again.");
    // Beside the old one first: a copy that breaks off leaves the old one whole.
    fs.copyFileSync(out, `${p.sound}.new`);
    fs.chmodSync(`${p.sound}.new`, 0o600);
    return { seconds: m.seconds, ...(note ? { note } : {}) };
  } finally { gone(tmp); }
}

async function job(ws, id) {
  const p = at(dirOf(ws, id)), turn = path.join(ROOT, ".turn");
  fs.mkdirSync(p.dir, { recursive: true, mode: 0o700 });
  const owner = { pid: process.pid, started: started(process.pid), title: id };
  if (!take(p.lock, owner)) return;               // another press was first: it's that one's episode
  locks.push(p.lock, turn);
  fs.rmSync(p.begun, { force: true });
  process.on("exit", () => { reap({ child: running }); for (const d of folders) gone(d); drop(turn); drop(p.lock); });
  for (const s of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(s, () => process.exit(1));
  halted = () => { if (!stopped && wordFor(p, owner)) stopNow(); return stopped; };
  // Off at two looks in a row, so a settings file that is being rewritten stops nothing.
  let off = 0;
  const watch = setInterval(() => { off = switchedOff() ? off + 1 : 0; if (off >= 2) stopNow(); halted(); }, 200);
  const step = (state, more = {}) => { check(); write(p.job, { state, ...more }); };
  try {
    sweepRunFolders();
    const was = read(p.state);
    // The episode that's there stays as it is until a new one is whole. Without one, a kept script is the next one's.
    const old = was?.state === "ready" && soundThere(p) && Boolean(read(p.script)?.episode);
    if (was && was.state !== "ready") fs.rmSync(p.state, { force: true });
    if (!old && fs.existsSync(p.script)) { if (fs.existsSync(p.next)) fs.rmSync(p.script); else fs.renameSync(p.script, p.next); }
    step("writing");
    const maker = voice();                         // a wrong name is said before anything is written
    owner.title = readSpec(ws, id).title;
    while (!take(turn, owner)) { step("waiting", { waitsFor: ownerOf(turn)?.title ?? null }); await new Promise((r) => setTimeout(r, 500)); }
    check();
    const spec = readSpec(ws, id);                 // as it is now: it may have changed while this one waited
    const next = read(p.next);
    let episode = next?.passed && next.spec === spec.sha ? next.episode : null;
    if (!episode) {
      const most = next?.most ?? read(p.script)?.most;
      fs.rmSync(p.next, { force: true });
      const r = await makeScript(spec, step, most);
      check();
      // A script with a key in it isn't kept or shown either.
      write(p.next, { spec: spec.sha, ...(most ? { most } : {}), passed: !r.wrong.length, episode: r.episode });
      if (r.wrong.length) { if (scriptProblems(r.episode).some((w) => /looks like a key/.test(w))) fs.rmSync(p.next, { force: true }); step("wrong", { wrong: r.wrong }); return; }
      episode = r.episode;
    }
    step("voices");
    const sound = await makeSound(maker, episode, p);
    check();
    // Whole: it takes the old one's place.
    fs.renameSync(`${p.sound}.new`, p.sound);
    if (fs.existsSync(p.next)) fs.renameSync(p.next, p.script);
    write(p.state, { state: "ready", ...sound, made_at: new Date().toISOString(), spec: spec.sha });
    fs.rmSync(p.job, { force: true });
  } catch (e) {
    if (!halted()) {
      write(p.job, { state: "failed", ...(e instanceof Stopped ? { why: e.why, todo: e.todo } : { why: "Something went wrong", todo: "Try again." }) });
      if (!(e instanceof Stopped)) try { fs.writeFileSync(path.join(p.dir, "error.txt"), String(e?.stack ?? e), { mode: 0o600 }); } catch { /* the page says it failed */ }
    }
  } finally {
    clearInterval(watch);
    const word = wordFor(p, owner);
    if (stopped) {
      fs.rmSync(`${p.sound}.new`, { force: true });
      if (note) write(p.job, { state: "stopped", note }); else fs.rmSync(p.job, { force: true });
    }
    // The job's last word is written before the stop's goes, so nothing in between reads as still being made.
    if (word?.gone) fs.rmSync(p.dir, { recursive: true, force: true });
    else if (word) fs.rmSync(p.stop, { force: true });
    drop(turn); drop(p.lock);
  }
}

export async function main(argv) {
  const value = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] ?? "" : null);
  const words = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--workspace" && argv[i - 1] !== "--at"), [cmd, id] = words;
  const ws = value("--workspace");
  try {
    if (PLAY_VERBS.includes(cmd)) return console.log(JSON.stringify(playCommand(cmd, words.slice(1), { ws, from: value("--at"), on })));
    if (!["show", "start", "stop", "forget", "job"].includes(cmd)) throw new Error(`herdr-ws-listen show|start|stop|forget <spec id> --workspace <ws>, or ${PLAY_VERBS.join("|")}`);
    if (!keyOf(id)) throw new Error("Which spec? Give its id, like acme/order-emails");
    if (!validWs(ws)) throw new Error("Which workspace? Give --workspace <id>");
    if (cmd === "job") return await job(ws, id);
    if (cmd === "show") on();
    console.log(JSON.stringify(cmd === "show" ? look(ws, id) : cmd === "start" ? start(ws, id) : cmd === "stop" ? stop(ws, id) : forget(ws, id)));
  } catch (e) {
    console.log(JSON.stringify({ ok: false, error: String(e?.message ?? e) }));
    process.exitCode = 2;
  }
}
