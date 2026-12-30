// A spec's episode on a phone (herdr-ws-listen): how far it is, making one, stopping it, and its sound. What an answer
// says and what a press does are ../listen/facts.js's rules; here is who may have it.
//
//   listen { ws, spec, follow? }                  how far it is, with its script. follow: the nudge "listen" after a step
//   listen_start { ws, spec, act, text, sig }     Listen, Make a new one, Try again, Write it again. Signed (actsigned.js do listen)
//   listen_stop { ws, spec, act, job }            stop the one being made
//   bytes { what: "sound", ws, spec, mark, from? }   the sound of the episode with that sum, through bytes.js
//
// The command is this copy's own, run with the person's PATH, never through a window or the engine. So one that's made
// goes on when the line drops, when this program starts again and with no window open. A start and a stop count once or
// not at all (does.js): the command writes the press into the spec's folder before it does anything, and that says later
// what became of it. While one that a phone asked for is made, the Mac doesn't fall asleep by itself.

import crypto from "node:crypto";
import fs from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BUSY, VOICE, forPhone, keyOf, pressStart, seenParts, unpathed } from "../listen/facts.js";
import { alive, asksOf, at, dirIn, jobId, ownerOf, read } from "../listen/files.js";
import { parseJsonc } from "../specfacts.js";
import { SETTINGS_FILE } from "../settingsfacts.js";
import { programEnv } from "./accounts.js";
import { masked } from "./does.js";
import { no as stop, short } from "./homes.js";

const EVERY = 400;           // ms between two looks at the files of what phones follow
const WITHIN = 19000;        // ms one run of the command may take
const GRACE = 15000;         // ms after this program begins, until a press that was begun and left no trace never came. Its command takes none older
const MOST = 8 * 1024 * 1024; // of a sound: 6 minutes are some 7 MB
const BIN = fileURLToPath(new URL("../bin/herdr-ws-listen", import.meta.url));
const no = (why, more) => ({ is: "no", why, ...more });
const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
const stampOf = (f) => { try { const s = fs.statSync(f, { bigint: true }); return `${s.ino} ${s.mtimeNs} ${s.size}`; } catch { return null; } };
const there = (o) => { if (!o?.pid) return false; try { process.kill(o.pid, 0); return true; } catch { return false; } };
const short60 = (t) => short(masked(String(t ?? "")), 60);
// macOS's own: it holds the Mac awake until that process ends, also after this program has.
const caffeinate = (pid) => spawn("/usr/bin/caffeinate", ["-i", "-w", String(pid)], { detached: true, stdio: "ignore" }).on("error", () => {}).unref();

export class Listens {
  // dir: ~/.herdr/phone. env: added to the command's, for a test. keeps(pid): holds the Mac awake while that job runs.
  constructor({ reads, does, dir, home, node = process.execPath, bin = BIN, env = {}, keeps = caffeinate, every = EVERY, within = WITHIN, grace = GRACE, now = Date.now, log = () => {} }) {
    Object.assign(this, { reads, does, dir, home, node, bin, env, keeps, every, within, grace, now, log, gate: reads.gate, born: now(), following: new Map(), ends: new WeakSet(), turns: new Map(), awake: new Set(), ran: new Map(), said: new Map(), count: now(), kept: null, timer: null, children: new Set() });
    this.gate.add("listen", "one", (_p, a, line, [w], _now, since) => this.listen(w, a, line, since), null, false, { what: "listen", key: (_a, [w]) => w.id })
      .add("listen_start", "one", (phone, a, _l, [w], _now, since) => this.start(phone, w, a, since), null, false, null, true)
      .add("listen_stop", "one", (phone, a, _l, [w], _now, since) => this.halt(phone, w, a, since), null, false, null, true);
    does.kind("listen", { off: "listen", judge: (x) => this.judge(x), tells: (x) => this.tells(x), nows: (x) => this.nows(x) });
    reads.files.sound = { find: (args, now) => this.find(args, now), may: (args, now) => this.may(args, now) };
    reads.files.bytes.from("sound", (args) => this.sound(args));
  }
  stop() {
    clearInterval(this.timer);
    this.timer = null;
    this.following.clear();
    for (const c of this.children) this.end(c); // the looks. The job that makes an episode is its own and goes on
  }

  // --- this Mac's settings and files ---

  // Half written, it says what it said.
  settings() {
    const f = path.join(this.home, SETTINGS_FILE), stamp = stampOf(f);
    if (this.kept?.stamp === stamp) return this.kept.value;
    let value = this.kept?.value ?? {};
    try { value = stamp === null ? {} : parseJsonc(fs.readFileSync(f, "utf8")) ?? {}; } catch { return value; }
    this.kept = { stamp, value };
    return value;
  }
  off() { return process.platform !== "darwin" || this.settings().experimental?.listen !== true; }
  files(ws, spec) { return at(dirIn(this.home, ws, spec)); }

  // --- the command ---

  end(child) { try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); } }
  // One run of herdr-ws-listen: its answer.
  command(ws, words) {
    return new Promise((done, fail) => {
      const env = { ...programEnv(this.home, this.dir), ...this.env };
      env.PATH = `${env.PATH}:${path.dirname(this.node)}`; // the voice maker is a node script, found by name
      const child = spawn(this.node, [this.bin, ...words, "--workspace", ws], { cwd: this.home, env, detached: true, stdio: ["ignore", "pipe", "ignore"] });
      let out = "";
      const late = setTimeout(() => this.end(child), this.within);
      if (words[0] === "show") this.children.add(child); // a start or a stop is left to finish when this program ends
      child.stdout.setEncoding("utf8").on("data", (d) => { out += d; });
      child.on("error", (e) => { clearTimeout(late); this.children.delete(child); fail(stop("failed", `herdr-ws-listen: ${e.code}`)); });
      child.on("close", () => {
        clearTimeout(late);
        this.children.delete(child);
        let j = null; try { j = JSON.parse(out.trim().split("\n").at(-1)); } catch { /* said below */ }
        if (j) done(j); else fail(stop("failed", `herdr-ws-listen ${words[0]}: no answer`));
      });
    });
  }
  // One start or stop of a spec at a time: each reads and writes its list of presses.
  turn(key, fn) {
    const mine = (this.turns.get(key) ?? Promise.resolve()).then(fn, fn);
    const after = mine.catch(() => {}).then(() => { if (this.turns.get(key) === after) this.turns.delete(key); });
    this.turns.set(key, after);
    return mine;
  }

  // --- the calls ---

  // As the call "spec" finds it: in a workspace that's off, in a file that belongs to one, or not there, all the same.
  async record(ws, spec, since) {
    await this.reads.ready();
    const { x } = await this.reads.papers.wanting(ws.id, () => this.reads.papers.find(ws, spec, "specs", since + this.within)).catch((e) => { throw e?.word === "not_there" ? this.gone(ws.id) : e; });
    if (!keyOf(x.r.id)) throw stop("not_there");
    return x;
  }
  // What a spec that isn't found is. While Specs is off nobody knows, and a phone that hears "not_there" deletes its copy.
  gone(ws) {
    const p = this.reads.papers;
    return this.gate.look().on.some((d) => d.id === ws) && p.isRead(ws) && p.kept.get(ws).on === false ? stop("failed", "Specs is off") : stop("not_there");
  }
  // A spec this phone may be told of by now, or null.
  told(ws, spec, now = this.gate.look()) {
    const def = now.on.find((d) => d.id === ws);
    return def ? this.reads.papers.of(def, now, (x) => x.r.id === spec).specs[0] ?? null : null;
  }
  async listen(ws, { spec, follow }, line, since) {
    const x = await this.record(ws, spec, since);
    // From before it's read, so nothing that happens meanwhile is missed.
    if (follow === true) this.follow(line, ws.id, x.r.id);
    return this.answer(ws.id, x.r.id);
  }
  async answer(ws, spec) {
    if (this.off()) return { off: "listen" };
    const shown = await this.command(ws, ["show", spec]);
    if (this.off()) return { off: "listen" };
    // Looked at again: it may have been switched off or deleted while the command ran.
    if (!this.told(ws, spec)) throw this.gone(ws);
    if (shown.ok === false) throw stop("failed", `herdr-ws-listen: ${shown.error}`);
    const say = (t) => unpathed(masked(String(t ?? "")));
    const other = shown.state === "waiting" && shown.waitsIn ? this.told(shown.waitsIn, shown.waitsId) : null;
    const told = forPhone(shown, { waitsFor: other ? say(other.r.title) : null, say });
    told.seen = sha(JSON.stringify(seenParts(told, this.settings().listen?.voice ?? VOICE)));
    return { n: this.numbered(`${ws} ${spec}`, JSON.stringify(told)), ...told };
  }
  // The same number as long as it says the same.
  numbered(key, text) {
    const had = this.said.get(key), n = had?.text === text ? had.n : ++this.count;
    this.said.delete(key);
    this.said.set(key, { text, n });
    if (this.said.size > 200) this.said.delete(this.said.keys().next().value);
    return n;
  }

  async start(phone, ws, { spec, act, text, sig }, since) {
    const x = await this.record(ws, spec, since), id = x.r.id;
    return this.does.once({ phone, ws: ws.id, what: "listen", act, asked: ["start", id, text ?? null] }, (run) => this.turn(`${ws.id} ${id}`, async () => {
      run.entry.of = id; // for nows(), never on the disk
      const { p, why } = this.does.signed(run, { text, sig }, "listen");
      if (why) return no(why);
      if (p.item !== id) return no("text");
      const now = await this.answer(ws.id, id);
      if (now.off) return no("off", { off: "listen" });
      const how = pressStart({ state: now.state, seen: now.seen, about: sha(now.about) }, p);
      // "join": that one, and none of its own once it's over.
      const joins = how === "join" ? ["--job", now.job] : [];
      if (how === "busy") return no("busy");
      if (how === "changed") return no("changed");
      await this.still(ws, x);
      if (this.off()) return no("off", { off: "listen" });
      run.begin({ look: { what: "listen", on: short60(x.r.title), how: "made" }, by: { spec: id, do: "start" } });
      // From here on nothing is said of it that the folder doesn't say: an error would count the press as one that never came.
      const r = await this.command(ws.id, ["start", id, ...joins, ...this.asked(phone, act)]).catch((e) => this.log("listen: starting:", e?.message));
      if (r?.busy) return no("busy");
      if (r?.changed) return no("changed");
      if (!r || r.ok === false) return null;
      this.keepAwake(ws.id, id);
      return { is: "in", joined: r.joined === true };
    }));
  }
  async halt(phone, ws, { spec, act, job }, since) {
    const x = await this.record(ws, spec, since), id = x.r.id;
    return this.does.once({ phone, ws: ws.id, what: "listen", act, asked: ["stop", id, job ?? null] }, (run) => this.turn(`${ws.id} ${id}`, async () => {
      run.entry.of = id;
      const now = await this.answer(ws.id, id);
      if (now.off) return no("off", { off: "listen" });
      if (typeof job !== "string" || now.job !== job) return no("changed");
      await this.still(ws, x);
      run.begin({ look: { what: "listen", on: short60(x.r.title), how: "stopped" }, by: { spec: id, do: "stop" } });
      const r = await this.command(ws.id, ["stop", id, "--job", job, ...this.asked(phone, act)]).catch((e) => this.log("listen: stopping:", e?.message));
      if (r?.changed) return no("changed");
      return !r || r.ok === false ? null : { is: "in" };
    }));
  }
  // The press, for the command to write down. Later than the grace it doesn't: a program that began after this one may
  // by then have said that it never came.
  asked(phone, act) { return ["--ask", `${phone.id}-${act}`, "--until", String(this.now() + this.grace)]; }
  // Right before the deed: looked up anew, because its file may lead somewhere else by now.
  async still(ws, x) { if (!(await this.reads.papers.still(ws, x))) throw this.gone(ws.id); }

  // Its press is written down by the command itself, so its folder says whether it counted.
  judge(x) {
    if (!x.by?.spec) return { is: "never" };
    if (asksOf(this.files(x.ws, x.by.spec)).includes(`${x.phone}-${x.act}`)) {
      // The program that started it may have ended before it held the Mac awake.
      if (x.by.do === "start") this.keepAwake(x.ws, x.by.spec);
      return { is: "in" };
    }
    // A command that was started right before this program ended may still be on its way.
    return this.now() - this.born < this.grace ? { is: "unsure", later: true } : { is: "never" };
  }
  // How it is by now, or null once the spec can't be told. An answer is never kept with a press.
  async asItIs(ws, spec) { return spec && this.told(ws, spec) ? this.answer(ws, spec).catch(() => null) : null; }
  async nows(x) { return x.why === "changed" ? { now: await this.asItIs(x.ws, x.of) } : {}; }
  async tells(x) {
    const b = x.by, listen = await this.asItIs(x.ws, b?.spec);
    return { ...(b?.do === "stop" ? {} : { joined: x.more?.joined === true }), ...(listen ? { listen } : {}) };
  }

  keepAwake(ws, spec) {
    // A job that was killed leaves its lock until the next one has taken it over.
    const p = this.files(ws, spec), o = [ownerOf(p.lock), read(p.begun)].find(alive);
    if (!o || this.awake.has(jobId(o))) return;
    this.awake.add(jobId(o));
    this.keeps(o.pid);
  }

  // Whether that job runs. `ps` says once whether the process with its number is still it; after that the number will do.
  runs(o) {
    if (!there(o)) return false;
    const id = jobId(o);
    if (!this.ran.has(id)) this.ran.set(id, alive(o));
    return this.ran.get(id);
  }

  // --- what a phone follows ---

  follow(line, ws, spec) {
    this.following.set(line, { ws, spec, was: this.glance(ws, spec) });
    if (!this.ends.has(line)) { this.ends.add(line); line.onEnd(() => this.following.delete(line)); }
    if (!this.timer) { this.timer = setInterval(() => this.look(), this.every); this.timer.unref?.(); }
  }
  // What the files of its episode say, by their stamps and the job's words. No program runs for it, but once for a new job.
  glance(ws, spec) {
    const p = this.files(ws, spec), job = read(p.job);
    const other = job?.state === "waiting" && job.waitsIn ? this.told(job.waitsIn, job.waitsId)?.r.title ?? null : null;
    return JSON.stringify([this.off(), job && [job.state, job.why, job.todo, job.note, job.wrong], other, BUSY.includes(job?.state) && [ownerOf(p.lock), read(p.begun)].some((o) => this.runs(o)), fs.existsSync(p.stop), [p.state, p.script, p.next, p.sound].map(stampOf)]);
  }
  look() {
    for (const [line, f] of this.following) {
      try {
        if (line.over || !this.gate.hears(line, "listen", f.ws) || !this.told(f.ws, f.spec)) { this.following.delete(line); continue; }
        const is = this.glance(f.ws, f.spec);
        if (is === f.was) continue;
        f.was = is;
        this.gate.nudge("listen", f.ws, line);
      } catch (e) { this.log("listen: a look:", e?.message); }
    }
    if (!this.following.size) { clearInterval(this.timer); this.timer = null; }
  }

  // --- the sound ---

  async find({ ws, spec, of, conv, session, place, item }, now) {
    const def = now.on.find((d) => d.id === ws);
    if (!def || typeof spec !== "string" || [of, conv, session, place, item].some((v) => v !== undefined)) return null;
    try { return { ws, spec: (await this.record(def, spec, Date.now())).r.id }; } catch (e) { if (e?.word === "not_there") return null; throw e; }
  }
  may({ ws, spec }, now) { return Boolean(this.told(ws, spec, now)); }
  // The file is opened once and read whole, so one that's made anew meanwhile doesn't mix with it.
  async sound({ ws, spec, mark, from = 0 }) {
    if (this.off()) return { head: { off: "listen" } };
    const p = this.files(ws, spec);
    let bytes, h;
    try {
      h = await fs.promises.open(p.sound, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
      const s = await h.stat();
      if (!s.isFile()) throw stop("changed");
      if (s.size > MOST) throw stop("too_long");
      bytes = await h.readFile();
    } catch (e) { throw e?.word ? e : stop("changed"); } finally { await h?.close(); }
    if (sha(bytes) !== mark || !Number.isInteger(from) || from < 0 || from > bytes.length) throw stop("changed");
    const state = read(p.state);
    return {
      head: { size: bytes.length - from, whole: bytes.length, mark, seconds: state?.mark === mark ? state.seconds : null, kind: "sound" },
      read: async (at_, most) => bytes.subarray(from + at_, from + at_ + most),
      check: async () => (this.off() ? "failed" : null),
    };
  }
}
