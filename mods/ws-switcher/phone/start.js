// A phone starts an agent: once, or not at all, whatever ends in between.
//
//   start { ws, text, task?, pics?, sig? }   the start as startsigned.js writes it, in base64, and beside it what was typed, and
//                                     which pictures go with it: the text has their sums
//   start_did { ws, act }             what became of the start with that number
//
// What the text says is compared with what's true here, right before it runs: its phone, its workspace, this Mac, what would
// be started, whether it asks before it acts, the folder. It counts for five minutes, and each number once (presses.js, one
// list with the settings). What's refused before its number is looked up isn't written down.
//
// The order that keeps it at one: the press is on the disk as begun, then the engine is asked, once. An answer that never
// came, or a program that ended here, says nothing about whether it runs: then the session's label is looked for (every one
// carries its phone and its number, phonestartfacts.js). It's there: it started. It isn't: nobody can tell, and that's what
// the phone hears. Nothing is ever asked of the engine a second time.
//
// For its first ten seconds a session is looked at four times a second (startlook.js), on a connection of its own. The line
// that asked hears what's new. One that ended by then is taken away again, and the start was none.
//
// ~/.herdr/phone/sets.jsonl keeps the text and its signature, with the task's sum in it and never the task. The task is in
// ~/.herdr/phone/tasks/<phone>-<act> until the launcher has read it, so no list of the Mac's programs shows it there. No task, no
// path and no word of the engine goes into worker.log.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { unbase64, LONGEST } from "../signfacts.js";
import { partsOf, otherVersion, TASK_LONGEST } from "../startsigned.js";
import { labelsOf, startOf } from "../phonestartfacts.js";
import { agentArgv } from "../agentargv.js";
import { withPictures } from "../picfacts.js";
import { no as stop } from "./homes.js";
import { plain } from "./acts.js";
import { keyOf } from "./book.js";
import { Wire } from "./wire.js";
import { mask } from "./secret.js";
import { lookOf, saidOf } from "./startlook.js";

const FOR = 300000, AHEAD = 60000;       // how old a start may be, and how far ahead of this Mac's clock
const TEXT = Math.ceil(LONGEST / 3) * 4; // the longest it may be, in base64
const ANSWER = 2000;    // the longest a phone waits for an answer
const EARLY = 1500;     // from the run: how long an answer waits for one that ends at once
const LOOKS = 10000, EACH = 250; // for how long, and how often, a new session is looked at
const NEWS = 40;        // how often it's looked whether the lists have it
const LEFT = 60000;     // a task or a preset's copy nobody read by then goes: a shell may take a while to begin
const SHARE = 2000;     // ms for a folder's own answer
const AGAIN = 5;        // how often all of it is read again because a file changed meanwhile

const no = (why, more) => ({ is: "no", why, ...more });
const nameOf = ({ phone, act }) => `${phone} ${act}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (p, ms, or) => { let t; return Promise.race([p, new Promise((r) => { t = setTimeout(r, ms, or); })]).finally(() => clearTimeout(t)); };
const clock = () => performance.now(); // for how long something takes: the Mac's own clock may be set meanwhile
const newId = (what) => `${what}${crypto.randomBytes(16).toString("hex")}`;
const word = (v) => (v === "-" ? null : v);

export class Start {
  // reads: reads.js. starts: starts.js. presses: setting.js's. socket(): the engine's. book: book.js. dir: ~/.herdr/phone.
  // used(number): whether a check of an account had it. refuses(phone id): why it may not come in, or null. chat: chatlive.js. look: startlook.js's. times, shell: for a test.
  constructor({ reads, starts, presses, socket, book, dir, refuses, used = () => false, chat = null, look = lookOf, now = Date.now, log = () => {}, times = {}, shell = null }) {
    Object.assign(this, { reads, starts, presses, socket, book, dir, refuses, used, chat, lookOf: look, now, log, shell, times: { answer: ANSWER, early: EARLY, looks: LOOKS, each: EACH, ...times } });
    Object.assign(this, { gate: reads.gate, tasks: `${dir}/tasks`, runs: new Map(), judged: new WeakSet(), stopped: false, pictures: null, shut: null, adds: null }); // pictures: picput.js, shut(id, made): whether a phone closed it (close.js), adds(ws id, a task's sum): back.js, all put there by the worker
    // Whether a signature is this phone's for these bytes: (phone, bytes, sig) => null or why not (startsig.js). Without it
    // no signature counts, and what needs one can't start.
    this.verify = null;
    // What a phone may start, by the word `do`: find(def, parts, phone) as starts.one() answers (still() may be left out), and after(parts, session, phone).
    this.more = new Map([["start", { find: (def, p) => this.starts.one(def, p.who, p.place, { model: word(p.model), effort: word(p.effort) }) }]]);
    presses.judge("start", (x) => this.says(x));
    this.gate.add("start", "one", (phone, a, line, [ws]) => this.start(phone, a, ws, line)).add("start_did", "one", (phone, a, line, [ws]) => this.did(phone, a, ws, line));
  }

  // --- a start ---

  async start(phone, { text, task, pics, sig }, ws, line) {
    const until = clock() + this.times.answer, bytes = typeof text === "string" && text.length <= TEXT ? unbase64(text) : null, p = bytes && partsOf(bytes);
    if (!p) return no(bytes && otherVersion(bytes) ? "version" : "text");
    const kind = this.more.get(p.do), bad = kind ? this.typed(p, task ?? null, pics ?? []) : "text";
    if (bad) return no(bad);
    if (p.phone !== phone.id) return no("phone");
    if (p.ws !== ws.id) return no("text");
    if (this.mac() !== p.mac) return no("mac");
    const key = keyOf(this.book, phone.id);
    if (!key) return no("phone");
    // Only nothing at all is no signature: whatever else came has to be this phone's.
    const signed = sig !== undefined && sig !== null, wrong = signed ? (this.verify ? await this.verify(phone, bytes, sig) : "signature") : null;
    if (wrong) return no(wrong);
    if (this.used(p.n)) return no("number");
    const id = { act: p.n, phone: phone.id, ws: ws.id, what: "start" };
    // By its own words it needs one, so nothing has to be looked up, and its number stays free. When only the text says that
    // it asks, that's found out under its number, and it's "changed".
    if (!signed && p.asks !== "yes" && !this.presses.of(id)) return no("signature");
    // The number stays free, so the phone sends what's missing and presses Start again.
    const brings = { sums: p.pics === "-" ? [] : p.pics.split(","), pics: pics ?? [] }, lacks = this.presses.of(id) ? [] : this.brought(phone.id, ws.id, brings).lacks;
    if (lacks.length) return no("pictures", { pics: lacks });
    const typed = p.task === "-" ? "" : task;
    const done = this.presses.once(id, ["start", text], (x) => this.make({ x, p, text, task: typed, brings, sig: signed ? sig : null, signed, key, kind, phone, lines: new Map(), wakes: new Set(), says: { is: "running" }, ranAt: null, over: false }));
    done.then((r) => { if (r.is === "no") this.log(`${phone.id}: a start didn't count: ${r.why}`); }, () => {});
    const run = this.runs.get(nameOf(id));
    return run?.text === text ? this.heard(run, line, until, done) : this.final(id, await done);
  }
  // The files of the pictures that a start names, in their order, and which of them aren't here whole, or aren't those of its text.
  // now: they go in at once, so their bytes themselves are looked at.
  brought(phone, ws, { sums, pics }, now = false) {
    const all = pics.map((pic, i) => { const g = this.pictures?.get(phone, ws, pic); return g && g.sum === sums[i] && (!now || this.pictures.same(phone, pic, g)) ? g.file : null; });
    return { files: all, lacks: pics.filter((_, i) => all[i] === null) };
  }
  // Why what came beside a text can't be what it names, or null. A task of only blanks is none.
  typed(p, task, pics) {
    if (!Array.isArray(pics) || (p.pics === "-" && pics.length)) return "text";
    if (p.pics !== "-" && pics.length !== p.pics.split(",").length) return "pictures";
    if (task !== null && typeof task !== "string") return "text";
    if (p.task === "-") return task?.trim() ? "text" : null;
    if (!task?.isWellFormed() || !task.trim() || task.includes("\0")) return "text";
    if (Buffer.byteLength(task) > TASK_LONGEST) return "long";
    return crypto.createHash("sha256").update(task).digest("hex") === p.task ? null : "text";
  }
  mac() { try { return fs.readFileSync(`${this.dir}/hostkey`, "utf8").trim().split(/\s+/)[1] ?? null; } catch { return null; } }
  on(id) { const d = this.gate.look().on.find((x) => x.id === id); if (!d) throw stop("not_there"); return d; }
  clockOk(p) { const age = this.now() - p.at; return age <= FOR && age >= -AHEAD; }

  // Under its number, from here on. What it answers is for presses.js: null means that it was begun and nobody knows more.
  async make(run) {
    const { x } = run, k = nameOf(x);
    this.runs.set(k, run);
    let r = null;
    try {
      r = await this.tries(run);
      if (r?.is === "no") x.more = { ...(r.said !== undefined && { said: r.said }), ...(r.code !== undefined && { code: r.code }), ...(r.open !== undefined && { open: r.open }), ...(r.pics && { pics: r.pics }) };
      return r;
    } catch (e) {
      // Once it's begun no error may say that it wasn't: a word would make the press one that never counted.
      if (x.state !== "begun") throw e;
      this.log("a start that was begun:", e?.kind ?? e?.code ?? e?.name);
      return null;
    } finally {
      run.wire?.close();
      run.over = true;
      // Behind presses.js, which notes the end first.
      setImmediate(() => { this.runs.delete(k); if ([...run.lines.values()].some((said) => said !== null)) this.told(run); });
    }
  }
  async tries(run) {
    const { x, p, phone } = run;
    if (!this.clockOk(p)) return no("clock");
    this.on(x.ws);
    if (await this.reads.engine.known() !== "running") return no("engine");
    try { run.wire = await new Wire(this.socket() ?? "").connect(); } catch { return no("engine"); }
    const as = (v, now, list) => v === (now ?? "-") || (list ?? []).includes(v);
    let def, f;
    // Reading it takes a while. When one of its files isn't what it was at the end of that, all of it is read again.
    for (let i = 0; !f || f.still?.() === false; i++) {
      if (i === AGAIN) return no("changed");
      def = this.on(x.ws);
      f = await run.kind.find(def, p, phone);
      if (f.why) return no(f.why, f.open !== undefined && { open: f.open });
      const { row } = f;
      if (row.sum !== p.sum || row.asks !== p.asks || !as(p.model, row.model, row.models) || !as(p.effort, row.effort, row.efforts) || (run.task && row.task === "after") || (run.brings.pics.length && !row.pics)) return no("changed");
      if (row.sign && !run.signed) return no("signature");
      if (!(await this.stands(f.place.at))) return no("place");
    }
    // From here to the call that runs it nothing waits, so nobody can change or switch off anything in between. What the
    // launcher reads of a preset later, behind the shell's own start, is a copy of the text that was compared here.
    const { row, place } = f;
    run.app = row.app;
    const { files, lacks } = this.brought(x.phone, x.ws, run.brings, true);
    if (lacks.length) return no("pictures", { pics: lacks });
    const more = run.task ? this.adds?.(x.ws, p.task) : null; // a card's steps that nobody was there for (back.js): their pictures go along, and the card names who has them
    run.given = withPictures(row.app, run.task, [...files, ...(row.pics ? more?.files ?? [] : [])]);
    const space = this.reads.sessions.spaceFor(def, place.at) ?? newId("sp"), labels = labelsOf({ ws: x.ws, phone: x.phone, act: x.act, name: row.name, space, tab: newId("tb") });
    run.begun = more && ((it) => more.begun(it, row.name));
    const file = `${this.tasks}/${x.phone}-${x.act}`, { argv, task: whole, checked } = f.launch(run.given), at = launcherIn(argv), copy = `${file}.preset`;
    // The launcher hands it to these four as it has to be.
    const task = at < 0 || !["claude", "codex", "agy", "pi"].includes(row.app) ? plain(whole) : whole;
    let begun = false;
    try {
      const own = at < 0 ? [] : [...(checked !== undefined ? ["--checked", copy] : []), ...(task ? ["--task-file", file] : [])];
      const cmd = at < 0 ? (task ? [...argv, task] : argv) : [...argv.slice(0, at + 1), ...own, ...argv.slice(at + 1)];
      if (own.includes("--checked")) this.keep(copy, checked);
      if (own.includes("--task-file")) this.keep(file, task);
      this.on(x.ws);
      const shut = this.refuses(x.phone);
      if (shut && shut !== "removed") throw stop("failed", "the phones are shut out");
      if (shut || keyOf(this.book, x.phone) !== run.key) return no("phone");
      if (!this.clockOk(p)) return no("clock"); // the Mac may have slept in the middle
      if (run.wire.over || this.stopped) return no("engine");
      more?.takes(labels["herdr.tab"]);
      this.presses.begin(x, { was: null, to: null, by: { text: run.text, ...(run.sig !== null && { sig: run.sig }) }, look: { what: p.do, on: row.name, how: place.own ? null : place.name } });
      begun = true;
      if (files.length) this.pictures.sent(x.phone, x.ws, run.brings.pics);
      run.ranAt = clock();
      const params = { argv: agentArgv(cmd, { shell: this.shell ?? os.userInfo().shell, login: true, exit: true }), cwd: place.at, keep: true, no_parent: true, labels };
      const asked = run.wire.call("terminal.run", params, (r) => (typeof r?.address === "string" && Number.isFinite(r.created_ms) ? { id: r.address, made: r.created_ms } : null));
      let it = null;
      try { it = await asked; } catch (e) {
        // Its own no: nothing runs. No answer, or half a one, says nothing.
        if (typeof e?.kind === "string" && !["late", "gone"].includes(e.kind)) { begun = false; return no(e.kind === "spawn_failed" && !(await this.stands(place.at)) ? "place" : "engine"); }
      }
      it ??= await this.found(run);
      if (!it) return null;
      const r = await this.watch(run, it);
      if (r.is === "no") begun = false;
      return r;
    } finally { if (!begun) for (const f of [file, copy]) this.gone(f); more?.ends(begun); }
  }

  // Whether a folder is there and still that very one.
  async stands(at) {
    const look = async () => { try { const [real, s] = await Promise.all([fs.promises.realpath(at), fs.promises.stat(at)]); return real === at && s.isDirectory(); } catch { return false; } };
    return within(look(), SHARE, false);
  }
  keep(file, task) {
    fs.mkdirSync(this.tasks, { recursive: true, mode: 0o700 });
    fs.chmodSync(this.tasks, 0o700);
    fs.writeFileSync(file, task, { flag: "wx", mode: 0o600 });
  }
  gone(file) { try { fs.rmSync(file, { force: true }); } catch (e) { this.log("a task that's over:", e?.code ?? e?.name); } }

  // --- its first ten seconds ---

  // The terminal of a start in the engine's list, by its label: { id, made, live, … }, or null.
  terminal({ ws, phone, act }) {
    for (const t of this.reads.engine.terminals.values()) { const s = t.id.includes("/") ? null : startOf(t.labels); if (s && s.ws === ws && s.phone === phone && s.act === act) return t; }
    return null;
  }
  // The engine didn't answer: whether its list has it by the end of those seconds. Then it's looked at like any other.
  async found(run) {
    let t = null;
    while (!(t = this.terminal(run.x)) && !this.stopped && clock() - run.ranAt < this.times.looks) await sleep(NEWS);
    if (!t) return null;
    run.wire.close();
    try { run.wire = await new Wire(this.socket() ?? "").connect(); } catch {}
    return { id: t.id, made: t.made };
  }

  // Answers { is: "in", … }, or { is: "no", … } once it's over already and gone.
  async watch(run, it) {
    const { x, task, given, phone } = run, { pics } = run.brings, { engine, sessions } = this.reads, wire = () => !run.wire.over;
    let how = "begins", before = null, worked = false, listed = false, next = 0, there = true;
    const isIn = () => {
      listed = true;
      run.at = this.now();
      if (run.p.do === "start") this.chat?.starts?.(it, run.app);
      if (given) try { this.chat?.went({ id: phone.id, name: phone.name }, { id: it.id, made: it.made, conv: null }, { n: x.act, text: task, at: run.at, first: true, ...(pics.length && { pics }) }); } catch (e) { this.log("a start's first message:", e?.name ?? "?"); }
      try { run.begun?.(it); run.kind.after?.(run.p, it, phone); } catch (e) { this.log("after a start:", e?.name ?? "?"); }
    };
    while (!this.stopped && clock() - run.ranAt < this.times.looks) {
      if (there && wire() && clock() >= next) {
        next = clock() + this.times.each;
        let t = null, screen = "";
        try { [t, screen] = await Promise.all([run.wire.get(it.id), run.wire.read(it.id)]); } catch (e) { if (e?.kind === "not_found") there = false; }
        if (this.shut?.(it.id, it.made)) break; // that isn't one that failed. Asked behind the look: it may have ended meanwhile
        if (t && t.made === it.made) {
          worked ||= t.report?.state === "working" || engine.terminals.get(it.id)?.status?.state === "working";
          const o = { screen, task: given, live: t.live, shellInFront: t.front !== null && t.front === t.pid, report: t.report, worked, before, now: clock() };
          const r = (await run.kind.look?.(o, run.p, it)) ?? this.lookOf(o);
          if (r.why) {
            const said = saidOf(screen, { task: given, home: this.reads.home, mask });
            engine.begins(it.id, null);
            await this.clear(run, it);
            return no(r.why, r.open !== undefined ? { open: r.open } : { said, ...(r.why === "ended" && { code: r.code }) });
          }
          before = r.seen;
          how = r.how;
          engine.begins(it.id, how);
        }
      }
      // The app opens the session at once, so the list of its workspace has to have it.
      if (!listed && sessions.by.get(x.ws)?.some((r) => r.id === it.id && r.made === it.made)) isIn();
      if (listed) this.tell(run, { is: "in", session: it.id, made: it.made, at: run.at, how });
      if (listed && !(there && wire())) break; // it was taken away on the Mac, or the engine is gone: that isn't the start's any more
      await sleep(NEWS);
    }
    if (!listed) isIn(); // it runs, wherever it's listed
    return { is: "in", now: { ...it, at: run.at, how } };
  }
  // Takes one away that's over: that terminal alone, by its address, its time and its label.
  async clear(run, { id, made }) {
    let w = run.wire;
    try {
      if (w.over) w = run.wire = await new Wire(this.socket() ?? "").connect();
      const { x } = run, mine = await w.call("terminal.get", { terminal: id }, (t) => { const s = startOf(t?.labels); return t?.created_ms === made && s?.ws === x.ws && s.phone === x.phone && s.act === x.act; });
      if (!mine) return;
      await w.call("terminal.kill", { terminal: id }, () => null).catch(() => {});
      for (let i = 0; i < 40; i++) { // only a finished one can be removed
        try { return await w.call("terminal.rm", { terminal: id }, () => null); } catch (e) { if (e?.kind === "not_found" || w.over) return; }
        await sleep(50);
      }
      this.log("a session that ended at once is still there");
    } catch (e) { if (e?.kind !== "not_found") this.log("a session that ended at once:", e?.kind ?? e?.name); }
  }

  // --- what a phone hears ---

  tell(run, says) {
    if (JSON.stringify(says) === JSON.stringify(run.says)) return;
    run.says = says;
    this.told(run);
  }
  told(run) {
    for (const wake of run.wakes) wake();
    // After the answer that's on its way, and never of a workspace that was switched off meanwhile.
    setImmediate(() => {
      const says = run.over ? this.final(run.x, null) : run.says, text = JSON.stringify(says);
      for (const [line, said] of run.lines) {
        if (said === null || said === text) continue;
        run.lines.set(line, text);
        if (!line.over && this.gate.look().on.some((d) => d.id === run.x.ws)) line.say({ event: "start", act: run.x.act, ...says });
      }
    });
  }
  // What's known of a start that's under way, within two seconds: at once when it shows that it's up or over. From then on
  // this line hears what's new.
  async heard(run, line, until, done = null) {
    let end = null;
    (done ?? run.x.going ?? Promise.resolve(null)).then((r) => { end = { r }; for (const w of run.wakes) w(); }, (e) => { end = { e }; for (const w of run.wakes) w(); });
    if (!run.lines.has(line)) run.lines.set(line, null);
    for (;;) {
      if (end?.e) { run.lines.delete(line); throw end.e; }
      const { says } = run, now = clock(), early = (run.ranAt ?? now) + this.times.early;
      const out = end ? this.final(run.x, end.r) : (says.is === "in" && (says.how !== "begins" || now >= early)) || now >= until ? says : null;
      if (out) { run.lines.set(line, JSON.stringify(out)); return out; }
      let wake;
      const news = new Promise((r) => { wake = r; });
      run.wakes.add(wake);
      await within(news, Math.max(1, Math.min(until, says.is === "in" ? early : Infinity) - now));
      run.wakes.delete(wake);
    }
  }

  // The answer about one that's over, or was before this program began. r: what presses.js said of it, null: ask its entry.
  final(id, r) {
    const x = this.presses.of(id);
    r ??= x?.state === "in" ? { is: "in", at: x.at, now: x.now } : x?.state === "no" ? no(x.why) : { is: x?.state === "void" ? "never" : "unsure" };
    if (r.is === "in") {
      const t = x && this.terminal(x), was = x?.now ?? {}, at = was.at ?? r.at;
      // With the engine away nobody can say that it ended: its sessions are there again with the next one.
      if (!t && was.id && this.reads.engine.state !== "running") return { is: "in", session: was.id, made: was.made, at, how: was.how ?? "begins" };
      if (!t?.live || (was.made && was.made !== t.made)) return { is: "in", session: null, made: null, at, how: null };
      const how = this.reads.engine.how?.(t), state = t.status?.state;
      return { is: "in", session: t.id, made: t.made, at, how: how ?? (state === "blocked" ? "asks" : state ? "up" : was.how ?? "begins") };
    }
    if (r.is === "no") return x?.state === "no" && x.why === r.why ? { ...no(r.why), ...x.more } : r;
    // Begun, and whether it's there can't be looked up yet.
    return r.is === "unsure" && x?.state === "begun" && this.reads.engine.state === null ? { is: "running" } : { is: r.is };
  }

  async did(phone, { act }, ws, line) {
    const until = clock() + this.times.answer, id = { act, phone: phone.id, ws: ws.id }, run = this.runs.get(nameOf(id)), had = this.presses.of(id);
    if (this.used(act)) return { is: "never" }; // an account's check has it, so no start can
    if (run) return run.x.ws === ws.id ? this.heard(run, line, until) : { is: "never" };
    if (had?.what && had.what !== "start") return { is: "never" }; // it's another press's, so no start can have it
    if (had && ["begun", "in"].includes(had.state)) await within(this.reads.ready().catch(() => {}), this.times.answer - 200);
    return this.final(id, await this.presses.did(id));
  }

  // --- after a crash ---

  // Begun, and never ended here. "Not there" is no "never": it may have run and be gone.
  says(x) {
    if (this.reads.engine.state !== "running") return { is: "unsure", later: true };
    const t = this.terminal(x);
    return t ? { is: "in", now: { id: t.id, made: t.made } } : { is: "unsure" };
  }
  // The `who` of a phone's last start in a workspace, or null.
  last(phone, ws) {
    const id = phone?.id ?? phone;
    let last = null;
    for (const x of this.presses.known()?.values() ?? []) if (x.what === "start" && x.state === "in" && x.phone === id && x.ws === ws && !(last?.at > x.at)) { const p = this.parts(x); if (p?.do === "start") last = { at: x.at, who: p.who }; }
    return last?.who ?? null;
  }
  parts(x) { const b = unbase64(x.by?.text); return b && partsOf(b); }

  // At the worker's start and every few seconds: those begun are judged as soon as the engine's list is there, once each, and tasks nobody read go.
  look() {
    if (this.reads.engine.state === "running") for (const x of [...this.presses.known()?.values() ?? []]) if (x.what === "start" && x.state === "begun" && !x.going && !this.judged.has(x)) { this.judged.add(x); this.presses.settle(x); }
    let names = [];
    try { names = fs.readdirSync(this.tasks); } catch {}
    for (const n of names) {
      const file = path.join(this.tasks, n);
      try { if (Math.abs(Date.now() - fs.statSync(file).mtimeMs) >= LEFT) this.gone(file); } catch {}
    }
  }
  stop() { this.stopped = true; for (const run of this.runs.values()) run.wire?.close(); }
}
// Where the launcher stands in a command, behind the assignments in front of it, or -1.
function launcherIn(argv) {
  let i = argv[0] === "env" ? 1 : 0;
  while (/^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i] ?? "")) i++;
  return String(argv[i] ?? "").split("/").at(-1) === "herdr-ws-agent" ? i : -1;
}
