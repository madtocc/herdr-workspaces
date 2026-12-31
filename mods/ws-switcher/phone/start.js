// A phone starts an agent: once, or not at all, whatever ends in between.
//
//   start { ws, text, task?, pics?, name?, sig? }   the start as startsigned.js writes it, in base64, and beside it what was typed,
//                                     which pictures go with it, and the name it was given: the text has their sums
//                                     hand: { of, what, seen }   what the task hands over (trouble.js), as trouble_look showed it. Nobody else has it from
//                                     before the agent is asked for until it's over, and when none runs it's given back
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
// A start on a card (cardrun.js) is under the card's lock from before it's read until the card names its agent, and has steps before the
// agent: its worktree, then the project's script, or `ready` when it has neither. Each is on the disk before it's done. One that ended in those is
// `never`, because no agent was asked for; from `run` on the label decides. After each everything is compared once more, for the folder
// that's there then. What Git or the script does may outlive this program: until it ended, the next one says that it runs.
//
// Any other kind may have such steps too, without a lock, and an undo() that takes back what they made. It's asked before a phone hears
// that nothing runs: on every no, also the engine's own, and by the next program for one that ended before `run`. After `run` a no is
// first written down as one more step, `undo`, so it's still known to be a no when this program ends in the middle. As long as nobody can
// tell whether an agent runs, nothing is undone: it may be at work in there. So for these kinds a session that has to go again is a no only once it's
// gone and its program ended; until then the start runs, and after ten seconds of asking nobody can tell. One that a program left behind right after
// `run` runs for its first ten seconds, too: its session may only not be listed yet.
//
// ~/.herdr/phone/sets.jsonl keeps the text and its signature, with the task's sum in it and never the task, and whose a card's lock is. The task is in
// ~/.herdr/phone/tasks/<phone>-<act> until the launcher has read it, so no list of the Mac's programs shows it there. No task, no
// path and no word of the engine goes into worker.log.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { unbase64, LONGEST } from "../signfacts.js";
import { partsOf, otherVersion, cardOf, NEW, TASK_LONGEST } from "../startsigned.js";
import { rows } from "./left.js";
import { labelsOf, labelsWith, startOf } from "../phonestartfacts.js";
import { agentArgv } from "../agentargv.js";
import { withPictures } from "../picfacts.js";
import { no as stop } from "./homes.js";
import { plain } from "./acts.js";
import { keyOf } from "./book.js";
import { Wire } from "./wire.js";
import { mask } from "./secret.js";
import { Held } from "../cardhold.js";
import { lookOf, saidOf } from "./startlook.js";
import { cleaned, lengthOf, LONGEST as NAME_LONGEST } from "./namefacts.js";

const FOR = 300000, AHEAD = 60000;       // how old a start may be, and how far ahead of this Mac's clock
const TEXT = Math.ceil(LONGEST / 3) * 4; // the longest it may be, in base64
const ANSWER = 2000;    // the longest a phone waits for an answer
const EARLY = 1500;     // from the run: how long an answer waits for one that ends at once
const LOOKS = 10000, EACH = 250; // for how long, and how often, a new session is looked at
const COMING = 1500;    // how long the session of another start on the same card may take to be there
const NAMED = 1500;     // how long an answer waits for the card to be written
const NEWS = 40;        // how often it's looked whether the lists have it
const LEFT = 60000;     // a task or a preset's copy nobody read by then goes: a shell may take a while to begin
const SHARE = 2000;     // ms for a folder's own answer
const AGAIN = 5;        // how often all of it is read again because a file changed meanwhile

const SLOW = ["tree", "setup"];           // steps with a time of their own; to a phone all others are `begins`
const ASKS = ["yes", "unknown", "never"]; // whether an agent asks before it acts, the best first

const no = (why, more) => ({ is: "no", why, ...more });
const nameOf = ({ phone, act }) => `${phone} ${act}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (p, ms, or) => { let t; return Promise.race([p, new Promise((r) => { t = setTimeout(r, ms, or); })]).finally(() => clearTimeout(t)); };
const clock = () => performance.now(); // for how long something takes: the Mac's own clock may be set meanwhile
const newId = (what) => `${what}${crypto.randomBytes(16).toString("hex")}`;
const word = (v) => (v === "-" ? null : v);
const sumOf = (v) => crypto.createHash("sha256").update(v).digest("hex");
// What goes in: what was typed, or the whole message that the Mac makes around it.
const whole = (f, typed) => (typeof f.text === "function" ? f.text(typed) : typed);
// Whether a start counts without a signature, by its own words: its agent asks before it acts, or there's none in it.
export const unsigned = (p) => p.asks === "yes" || (p.asks === "-" && p.who === "shell");

export class Start {
  // reads: reads.js. starts: starts.js. presses: setting.js's. socket(): the engine's. book: book.js. dir: ~/.herdr/phone.
  // used(number): whether a check of an account had it. refuses(phone id): why it may not come in, or null. chat: chatlive.js. look: startlook.js's. times, shell: for a test.
  constructor({ reads, starts, presses, socket, book, dir, refuses, used = () => false, chat = null, look = lookOf, now = Date.now, log = () => {}, times = {}, shell = null }) {
    Object.assign(this, { reads, starts, presses, socket, book, dir, refuses, used, chat, lookOf: look, now, log, shell, times: { answer: ANSWER, early: EARLY, looks: LOOKS, each: EACH, ...times } });
    Object.assign(this, { gate: reads.gate, tasks: `${dir}/tasks`, runs: new Map(), waits: new Map(), judged: new WeakSet(), undoing: new WeakSet(), undone: new WeakSet(), aways: new WeakSet(), unclear: new WeakSet(), whys: new WeakMap(), stopped: false, pictures: null, shut: null, adds: null, locks: null, owes: null, troubles: null }); // pictures: picput.js, shut(id, made): whether a phone closed it (close.js), adds(ws id, a task's sum): back.js, locks: { whose(ws id, a task's sum): back.js, take(ws id, card): cardstarts.js }, owes: owes.js, troubles: trouble.js, all put there by the worker
    // Whether a signature is this phone's for these bytes: (phone, bytes, sig) => null or why not (startsig.js). Without it
    // no signature counts, and what needs one can't start.
    this.verify = null;
    // What a phone may start, by the word `do`. A kind has
    //   find(def, parts, phone, { made, run })   as starts.one() answers. still() may be left out. text(typed): the whole message that the
    //     Mac makes around what was typed. launch() may answer { argv: null }: a shell, which the engine starts by itself
    // and may have
    //   prepare(run, found)   the next step before the agent: { made } when it did one, { is: "no", … }, or null when nothing is left to do.
    //     Each is on the disk before it's done: step(run, found, name, note)
    //   undo(press)           takes back what those made, by press.note, the last one's. When it throws it's asked again at the next look,
    //     and with `away` on what it throws (what it needs isn't there now) nobody can tell until it is. { left: true }: something of it stays
    //   goes(found, run)      { labels?, parent?, box?, name?, keep? }, at once. labels: for one that isn't a tab in its folder's space. run.tab: for herdr.tab.
    //     box: words that stand in front of its whole command, launcher and all. name: what its tab is called, in place of the agent's name: it's in
    //     the label alone. keep: false: the engine doesn't bring its terminal back when it was lost, and it ends with its agent, without a shell that stays
    //   look(seen, parts, session), after(parts, session, phone)
    //   runsOn(press), lets(press), keeps(press, more), kept(press), tidy()   for what outlives a program
    // One with a lock (cardrun.js) has lock(run), holds(run, def, found), owe(run, found, tab) and card(press, card) besides.
    this.more = new Map([["start", { find: (def, p) => this.starts.one(def, p.who, p.place, { model: word(p.model), effort: word(p.effort) }) }]]);
    presses.judge("start", (x) => this.says(x));
    this.gate.add("start", "one", (phone, a, line, [ws]) => this.start(phone, a, ws, line)).add("start_did", "one", (phone, a, line, [ws]) => this.did(phone, a, ws, line));
  }

  // --- a start ---

  async start(phone, { text, task, pics, name, sig, hand }, ws, line) {
    const until = clock() + this.times.answer, bytes = typeof text === "string" && text.length <= TEXT ? unbase64(text) : null, p = bytes && partsOf(bytes);
    if (!p) return no(bytes && otherVersion(bytes) ? "version" : "text");
    const kind = this.more.get(p.do), gives = hand ?? null, bad = !kind || (gives && (typeof gives !== "object" || p.do !== "start" || p.task === "-" || !this.troubles)) ? "text" : this.typed(p, task ?? null, pics ?? []) ?? this.named(p, name ?? null);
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
    if (!signed && !unsigned(p) && !this.presses.of(id)) return no("signature");
    // The number stays free, so the phone sends what's missing and presses Start again.
    const brings = { sums: p.pics === "-" ? [] : p.pics.split(","), pics: pics ?? [] }, lacks = this.presses.of(id) ? [] : this.brought(phone.id, ws.id, brings).lacks;
    if (lacks.length) return no("pictures", { pics: lacks });
    const typed = p.task === "-" ? "" : task;
    const done = this.presses.once(id, ["start", text, ...(gives ? [gives] : [])], (x) => this.make({ x, p, text, hand: gives && { of: gives.of, what: gives.what, seen: gives.seen }, task: typed, name: (p.name ?? "-") === "-" ? null : name, brings, sig: signed ? sig : null, signed, key, kind, phone, lines: new Map(), wakes: new Set(), says: { is: "running", ...(stepped(kind) && { step: p.way?.startsWith("new ") ? "tree" : "begins", since: this.now() }) }, ranAt: null, over: false, card: kind.lock ? cardOf(p.card).name : null }));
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
    // The Mac's own message isn't sent: it's compared once it's made. That of slices never is.
    if (p.do === "build" && task !== null) return "text";
    if (this.more.get(p.do)?.lock && task === null) return null;
    if (!task?.isWellFormed() || !task.trim() || task.includes("\0")) return "text";
    if (Buffer.byteLength(task) > TASK_LONGEST) return "long";
    return sumOf(task) === p.task ? null : "text";
  }
  // The same for a name. The phone tidies it by the same rule before it's signed, so one that would still change isn't it.
  named(p, name) {
    if ((p.name ?? "-") === "-") return p.name && name ? "text" : null;
    return typeof name === "string" && name && lengthOf(name) <= NAME_LONGEST && cleaned(name) === name && sumOf(name) === p.name ? null : "text";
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
      if (r?.is === "no") x.more = { ...(r.said !== undefined && { said: r.said }), ...(r.code !== undefined && { code: r.code }), ...(r.open !== undefined && { open: r.open }), ...(r.pics && { pics: r.pics }), ...Object.fromEntries(["held", "status", "late", "off", "hand", "now"].filter((k) => r[k] !== undefined).map((k) => [k, r[k]])) };
      if (r?.is === "no" && ["tree", "script"].includes(r.why)) run.kind.keeps?.(x, x.more);
      return r?.is === "no" && !(await this.takesBack(run, r.why)) ? null : r;
    } catch (e) {
      // Once it's begun no error may say that it wasn't: a word would make the press one that never counted.
      // But for one with a step before its agent: none runs, and it was told to stop.
      if (x.state !== "begun" || (e?.word && before(x) && await this.takesBack(run))) throw e;
      this.log("a start that was begun:", e?.kind ?? e?.code ?? e?.name);
      return null;
    } finally {
      run.wire?.close();
      // Nobody has a trouble whose agent doesn't run. When that can't be told it stays in its hands (trouble.js tick()).
      if (run.hand?.rec) await this.troubles.over(run.hand.rec, r?.is === "no" || x.state !== "begun");
      run.over = true;
      // When it isn't known whether one runs, the card's lock ends by itself.
      // While a script runs on without this program it stands on the script.
      if (run.lock && !run.left && (r?.is === "no" || x.state !== "begun" || before(x))) run.locked.then(() => run.lock.free());
      // Behind presses.js, which notes the end first.
      setImmediate(() => { this.runs.delete(k); if (x.state === "begun" && before(x)) for (const line of run.lines.keys()) this.waiting(x, line); if ([...run.lines.values()].some((said) => said !== null)) this.told(run); });
    }
  }
  // Before anyone hears that nothing runs: what its steps made is taken back. False: it isn't, so the start hasn't ended yet, and look()
  // asks again; why it's a no is kept for then, here alone, so after a restart it's `never`. Without a step that says so nothing on the disk tells a no after `run` from one that nobody knows.
  async takesBack({ x, kind }, why = null) {
    if (!kind.undo || x.state !== "begun") return true;
    if (!before(x)) try { this.presses.step(x, "undo"); } catch (e) { this.log("a start that's undone:", e?.code ?? e?.name); }
    try { await this.takes(kind, x); return true; } catch { if (why) this.whys.set(x, why); return !before(x); }
  }
  async takes(kind, x) {
    try { if ((await kind.undo(x))?.left) x.left = true; this.aways.delete(x); } catch (e) {
      if (!e?.away) this.aways.delete(x);
      if (!this.aways.has(x)) this.log("what a start left:", e?.kind ?? e?.code ?? e?.name);
      if (e?.away) this.aways.add(x);
      throw e;
    }
  }
  async tries(run) {
    const { x, p, phone, kind } = run, own = Boolean(kind.lock);
    if (!this.clockOk(p)) return no("clock");
    this.on(x.ws);
    if (await this.reads.engine.known() !== "running") return no("engine");
    try { run.wire = await new Wire(this.socket() ?? "").connect(); } catch { return no("engine"); }
    run.locked = Promise.resolve();
    const taken = run.hand && await this.troubles.begins(run, this.on(x.ws));
    if (taken) return taken;
    const held = own ? await kind.lock(run) : (run.hand ? run.hand.card : run.task) && this.locks ? await this.holds(run) : null;
    if (held) return held;
    const as = (v, now, list) => v === (now ?? "-") || (list ?? []).includes(v);
    let def, f, made = null;
    // Reading it takes a while. When one of its files isn't what it was at the end of that, all of it is read again.
    for (let i = 0; !f || f.still?.() === false; i++) {
      if (i === AGAIN) return no("changed");
      def = this.on(x.ws);
      const theirs = own ? await kind.holds(run, def) : null;
      if (theirs) return theirs;
      f = await kind.find(def, p, phone, { made, run });
      if (f.why) return no(f.why, { ...(f.open !== undefined && { open: f.open }), ...(f.off !== undefined && { off: f.off }), ...(f.status !== undefined && { status: f.status, said: f.said }) });
      const { row } = f;
      // A worktree made for it may ask more than the folder that was looked at: that's no worse than what was signed.
      if (row.sum !== p.sum || (made === null || p.asks === "-" || row.asks === "-" ? row.asks !== p.asks : ASKS.indexOf(row.asks) > ASKS.indexOf(p.asks)) || !as(p.model, row.model, row.models) || !as(p.effort, row.effort, row.efforts) || (row.task === "after" && whole(f, run.task)) || (run.brings.pics.length && !row.pics)) return no("changed");
      if (row.sign && !run.signed) return no("signature");
      if (!(await this.stands(f.place.at))) return no("place");
      if (own) {
        if (!run.task && sumOf(f.text) !== p.task) return no("text");
        run.task ||= f.text;
        const has = await kind.holds(run, def, f);
        if (has) return has;
      }
      if (kind.prepare) {
        let r;
        try {
          r = await kind.prepare(run, f);
          // From the next line on the lock counts without this program: one that ends here is found by the disk, and its lock freed.
          if (!r && own && x.state !== "begun") this.step(run, f, "ready");
        } catch (e) { if (own && e instanceof Held) return no("held", { held: this.heldBy(e) }); if (e?.syscall) return no("write"); throw e; }
        if (r?.is) return r;
        if (r) {
          // Git or a script may have run for minutes. The engine has nothing to say on a connection that asks nothing, and one that's silent is closed (wire.js SILENT).
          if (!(await this.joins(run))) return no("engine");
          made = r.made; f = null; i = -1; continue;
        }
      }
      const other = run.hand && await this.troubles.still(run, def); // somebody may have come meanwhile
      if (other) return other;
      try { await run.lock?.run(`tab:${run.tab ??= newId("tb")}`); } catch (e) { return !own ? no("held", { open: null }) : e instanceof Held ? no("held", { held: this.heldBy(e) }) : no("write"); }
    }
    // From here to the call that runs it nothing waits, so nobody can change or switch off anything in between. What the
    // launcher reads of a preset later, behind the shell's own start, is a copy of the text that was compared here.
    const { row, place } = f;
    run.app = row.app;
    const { files, lacks } = this.brought(x.phone, x.ws, run.brings, true);
    if (lacks.length) return no("pictures", { pics: lacks });
    const more = run.task && !own ? this.adds?.(x.ws, p.task) : null; // a card's steps that nobody was there for (back.js): their pictures go along, and the card names who has them
    run.given = withPictures(row.app, whole(f, run.task), [...files, ...(row.pics ? more?.files ?? [] : [])]);
    run.tab ??= newId("tb");
    const goes = kind.goes?.(f, run) ?? null, its = { ws: x.ws, phone: x.phone, act: x.act, name: goes?.name ?? row.name };
    const labels = goes?.labels ? labelsWith(its, goes.labels) : labelsOf({ ...its, space: this.reads.sessions.spaceFor(def, place.at) ?? newId("sp"), tab: run.tab });
    run.begun = more && ((it) => more.begun(it, row.name));
    const file = `${this.tasks}/${x.phone}-${x.act}`, { argv, task: words, checked } = f.launch(run.given), shell = argv === null, at = shell ? -1 : launcherIn(argv), copy = `${file}.preset`;
    // What was signed for as an agent isn't a shell, and what counted without a signature is nothing else.
    if (shell !== (p.who === "shell")) return no("changed");
    // The launcher hands it to these four as it has to be.
    const task = at < 0 || !["claude", "codex", "agy", "pi"].includes(row.app) ? plain(words) : words;
    let begun = false;
    try {
      const flags = at < 0 ? [] : [...(checked !== undefined ? ["--checked", copy] : []), ...(task ? ["--task-file", file] : [])];
      const cmd = shell ? null : at < 0 ? (task ? [...argv, task] : argv) : [...argv.slice(0, at + 1), ...flags, ...argv.slice(at + 1)];
      try {
        if (flags.includes("--checked")) this.keep(copy, checked);
        if (flags.includes("--task-file")) this.keep(file, task);
      } catch (e) { if (e?.syscall) return no("write"); throw e; }
      this.on(x.ws);
      const shut = this.barred(run);
      if (shut) return shut;
      if (this.leaves?.(place.at)) return no("busy"); // a worktree that's being taken away (trees.js)
      if (!SLOW.includes(x.step) && !this.clockOk(p)) return no("clock"); // the Mac may have slept in the middle. A worktree and its script have their own time
      if (run.wire.over || this.stopped) return no("engine");
      more?.takes(run.tab);
      try {
        if (own) kind.owe(run, f, run.tab);
        else if ((more || run.hand) && run.lock && this.owes) run.owed = this.owes.add({ act: x.act, phone: x.phone, ws: x.ws, card: run.card, token: run.token, from: null, old: run.old, set: { terminal: null, tab: run.tab }, was: {} });
        this.step(run, f, "run");
      } catch (e) { if ((own || x.state === "begun") && e?.syscall) return no("write"); throw e; }
      begun = true;
      if (files.length) this.pictures.sent(x.phone, x.ws, run.brings.pics);
      run.ranAt = clock();
      run.since = Date.now();
      run.shell = shell;
      // A shell is the engine's own, with its settings. In agentArgv() it would read as an agent that has ended.
      const params = { ...(!shell && { argv: agentArgv([...(goes?.box ?? []), ...cmd], { shell: this.shell ?? os.userInfo().shell, login: true, exit: true, stays: goes?.keep !== false }) }), cwd: place.at, keep: goes?.keep !== false, ...(goes?.parent ? { parent: goes.parent } : { no_parent: true }), labels };
      const asked = run.wire.call("terminal.run", params, (r) => { run.pid = Number.isInteger(r?.pid) ? r.pid : null; return typeof r?.address === "string" && Number.isFinite(r.created_ms) ? { id: r.address, made: r.created_ms } : null; });
      let it = null;
      try { it = await asked; } catch (e) {
        // Its own no: nothing runs. No answer, or half a one, says nothing.
        if (typeof e?.kind === "string" && !["late", "gone"].includes(e.kind)) { begun = false; return no(goes?.parent && e.kind === "not_found" ? "from" : e.kind === "spawn_failed" && !(await this.stands(place.at)) ? "place" : "engine"); }
      }
      it ??= await this.found(run);
      if (!it) return null;
      if (run.lock) run.locked = run.lock.agent(run.pid ?? this.reads.engine.terminals.get(it.id)?.pid ?? null, it.id).catch((e) => this.log("a card's lock:", e?.name));
      const r = await this.watch(run, it);
      if (r?.is === "no") begun = false;
      return r;
    } finally {
      if (!begun) for (const f of [file, copy]) this.gone(f);
      more?.ends(begun);
      if (run.owed) await (begun ? this.owes.leaves(run.owed) : this.owes.none(run.owed));
    }
  }
  // A new connection to the engine in place of the one the start has. False: nobody is there, or this program ends.
  async joins(run) {
    run.wire.close();
    if (this.stopped) return false;
    try { run.wire = await new Wire(this.socket() ?? "").connect(); } catch { return false; }
    if (this.stopped) run.wire.close(); // stop() closed the one before
    return !this.stopped;
  }
  // Its phone may not come in any more: what's said, or null.
  barred({ x, key }) {
    const shut = this.refuses(x.phone);
    if (shut && shut !== "removed") throw stop("failed", "the phones are shut out");
    return shut || keyOf(this.book, x.phone) !== key ? no("phone") : null;
  }
  // One step more, on the disk before it's done: tree, setup, ready, or run, the call to the engine itself. A kind without steps has that one alone, without a name.
  // note: what it takes to undo that step, never anything typed.
  step(run, f, name, note) {
    const { x, p } = run, own = Boolean(run.kind.lock), steps = stepped(run.kind);
    if (x.state === "begun") this.presses.step(x, name, note);
    else this.presses.begin(x, { was: null, to: null, by: { text: run.text, ...(run.sig !== null && { sig: run.sig }), ...(own && { token: run.token, card: run.card }) }, look: { what: p.do, on: f.row.name, how: own ? f.way : f.place.own && !NEW.includes(p.do) ? null : f.place.name, ...(own && { item: [f.task.id, f.task.title].filter(Boolean).join(" "), ...(p.do === "build" && { slices: p.slices.split(",") }) }) }, ...(steps && { step: name, note }) });
    if (steps) this.tell(run, { is: "running", step: stepOf(name), since: this.now() });
  }
  heldBy(e) { return this.more.get("card").cards.saidOf(e); }

  // One agent for a card: a task that its steps made, and one that hands over what's wrong with its pull request, takes the card's lock like any start on it (run.lock). Null: go on. Else what's
  // said: somebody has it. The session of one that's just coming is waited for a moment.
  async holds(run) {
    const { whose, take } = this.locks, { x, p } = run, who = () => (run.hand ? { card: run.hand.card, by: null } : whose(x.ws, p.task)), held = (t) => no("held", { open: t && this.gate.sessionAt(t.session, t.made) ? { session: t.session, made: t.made, ws: this.reads.sessions.at(t.session, t.made)?.ws ?? x.ws } : null });
    for (const until = clock() + COMING; ; await sleep(150)) {
      const c = who();
      if (!c) return null;
      if (c.by) return held(c.by);
      try { run.token = newId(""); run.lock = await take(x.ws, c.card, run.token); Object.assign(run, { card: c.card, old: c.old ?? null }); } catch (e) {
        if (!(e instanceof Held)) { this.log("a card's lock:", e?.message); return no("write"); }
        const t = e.address ? this.reads.engine.terminals.get(e.address) : null;
        if (t || this.stopped || clock() > until) return held(t && { session: t.id, made: t.made });
        continue;
      }
      const by = who()?.by; // whoever had it before may have been done in between
      return by ? held(by) : null;
    }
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

  // Answers { is: "in", … }, or { is: "no", … } once it's over already and gone. Null: it's over, and doesn't go.
  async watch(run, it) {
    const { x, task, given, phone } = run, { pics } = run.brings, { engine, sessions } = this.reads, wire = () => !run.wire.over;
    let how = "begins", before = null, worked = false, listed = false, next = 0, there = true, naming = null;
    const isIn = () => {
      listed = true;
      run.at = this.now();
      if (run.p.do !== "continue" && !run.shell) this.chat?.starts?.(it, run.app);
      if ((task || pics.length) && !run.shell) try { this.chat?.went({ id: phone.id, name: phone.name }, { id: it.id, made: it.made, conv: null }, { n: x.act, text: task, at: run.at, first: true, ...(pics.length && { pics }) }); } catch (e) { this.log("a start's first message:", e?.name ?? "?"); }
      // The card's lock is given back once the card names the agent. While that can't be written it stands on the agent.
      try {
        const named = run.begun?.(it);
        if (run.hand) this.troubles.runs(run.hand.rec, it);
        if (run.owed) naming = within(run.locked.then(() => this.owes.runs(run.owed, it)), NAMED).then(() => { naming = null; });
        else if (run.lock) Promise.all([named, run.locked]).then(([is]) => is !== false && run.lock.free());
        run.kind.after?.(run.p, it, phone); } catch (e) { this.log("after a start:", e?.name ?? "?"); }
    };
    while (!this.stopped && clock() - run.ranAt < this.times.looks) {
      if (there && wire() && clock() >= next) {
        next = clock() + this.times.each;
        let t = null, screen = "";
        try { [t, screen] = await Promise.all([run.wire.get(it.id), run.wire.read(it.id)]); } catch (e) { if (e?.kind === "not_found") there = false; }
        if (this.shut?.(it.id, it.made)) break; // that isn't one that failed. Asked behind the look: it may have ended meanwhile
        if (t && t.made === it.made) {
          for (const pid of [t.pid, t.front]) if (pid > 1) (run.pids ??= new Set()).add(pid);
          worked ||= t.report?.state === "working" || engine.terminals.get(it.id)?.status?.state === "working";
          const o = { screen, task: given, live: t.live, shellInFront: t.front !== null && t.front === t.pid, report: t.report, worked, before, now: clock() };
          const r = (await run.kind.look?.(o, run.p, it)) ?? this.lookOf(o);
          if (r.why) {
            const said = saidOf(screen, { task: given, home: this.reads.home, mask });
            engine.begins(it.id, null);
            if (!(await this.clear(run, it)) && NEW.includes(run.p.do)) {
              this.tell(run, { is: "running", ...(stepped(run.kind) && { step: "begins" }), since: this.now() });
              if (!(await this.clears(run, it))) { if (!this.stopped) this.unclear.add(x); return null; }
            }
            return no(r.why, r.open !== undefined ? { open: r.open } : { said, ...(r.why === "ended" && { code: r.code }) });
          }
          before = r.seen;
          how = r.how;
          engine.begins(it.id, how);
        }
      }
      // The app opens the session at once, so the list of its workspace has to have it.
      if (!listed && sessions.by.get(x.ws)?.some((r) => r.id === it.id && r.made === it.made)) isIn();
      if (listed && !naming) this.tell(run, { is: "in", session: it.id, made: it.made, at: run.at, how, ...this.cardSays(x) });
      if (listed && !(there && wire())) break; // it was taken away on the Mac, or the engine is gone: that isn't the start's any more
      await sleep(NEWS);
    }
    if (!listed) isIn(); // it runs, wherever it's listed
    await naming;
    return { is: "in", now: { ...it, at: run.at, how } };
  }
  // Again and again for as long as a start is looked at. False: it's there all the same.
  async clears(run, it) {
    for (const from = clock(); !this.stopped && clock() - from < this.times.looks; ) { await sleep(this.times.each); if (await this.clear(run, it)) return true; }
    return false;
  }
  // Takes one away that's over: that terminal alone, by its address, its time and its label. Answers whether it's gone, and its program ended.
  async clear(run, { id, made }) {
    let w = run.wire;
    try {
      if (w.over) w = run.wire = await new Wire(this.socket() ?? "").connect();
      const { x } = run, mine = await w.call("terminal.get", { terminal: id }, (t) => { const s = startOf(t?.labels); return t?.created_ms === made && s?.ws === x.ws && s.phone === x.phone && s.act === x.act; });
      if (!mine) return await this.ended(run);
      await w.call("terminal.kill", { terminal: id }, () => null).catch(() => {});
      for (let i = 0; i < 40; i++) { // only a finished one can be removed
        try { await w.call("terminal.rm", { terminal: id }, () => null); return await this.ended(run); } catch (e) { if (e?.kind === "not_found") return await this.ended(run); if (w.over) return false; }
        await sleep(50);
      }
      this.log("a session that ended at once is still there");
    } catch (e) { if (e?.kind === "not_found") return await this.ended(run); this.log("a session that ended at once:", e?.kind ?? e?.name); }
    return false;
  }
  // Whether nothing lives any more of the groups that its shell and the program in front of it lead. The engine only asks them to end. By when they
  // began, with two seconds to spare (Linux's ps may say it a second early): a number may be another program's by now.
  async ended(run) {
    if (!run.pids?.size) return true;
    const since = run.since - 2000, me = process.getuid();
    const all = await rows([1, ...run.pids], "-g"); // the Mac's first program is always there: without it ps said nothing
    return all.has(1) && ![...all.values()].some((p) => run.pids.has(p.pgid) && p.uid === me && Date.parse(p.started) >= since);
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

  // For a start on a card: { card: what the card says of its agent }.
  cardSays(x) {
    const p = this.parts(x), kind = this.more.get(p?.do);
    return kind?.lock ? { card: kind.card(x, cardOf(p.card).name) } : null;
  }
  kindOf(x) { return this.more.get(this.parts(x)?.do); }
  // What a kind kept of one that failed. One that failed before its first step has no text here to tell its kind by.
  kept(x) {
    const kind = this.kindOf(x);
    for (const k of kind ? [kind] : new Set(this.more.values())) { const more = k.kept?.(x); if (more) return more; }
    return {};
  }
  // The answer about one that's over, or was before this program began. r: what presses.js said of it, null: ask its entry.
  final(id, r) {
    const x = this.presses.of(id);
    if (x?.state === "no" && !x.more) x.more = this.kept(x);
    r ??= x?.state === "in" ? { is: "in", at: x.at, now: x.now } : x?.state === "no" ? no(x.why) : { is: x?.state === "void" ? "never" : "unsure" };
    if (r.is === "in") {
      const t = x && this.terminal(x), was = x?.now ?? {}, at = was.at ?? r.at, card = x && this.cardSays(x);
      const first = x && this.parts(x)?.who === "shell" ? "up" : "begins"; // while nothing else is known: a shell is up as soon as it's there
      // With the engine away nobody can say that it ended: its sessions are there again with the next one.
      if (!t && was.id && this.reads.engine.state !== "running") return { is: "in", session: was.id, made: was.made, at, how: was.how ?? first, ...card };
      if (!t?.live || (was.made && was.made !== t.made)) return { is: "in", session: null, made: null, at, how: null, ...card };
      const how = this.reads.engine.how?.(t), state = t.status?.state;
      return { is: "in", session: t.id, made: t.made, at, how: how ?? (state === "blocked" ? "asks" : state ? "up" : was.how ?? first), ...card };
    }
    const left = x?.left && { left: true };
    if (r.is === "no") return x?.state === "no" && x.why === r.why ? { ...no(r.why), ...x.more, ...left } : r;
    // What it began runs on without the program that began it. What that made can't be looked for now: nobody can tell.
    if (x?.state === "begun" && before(x)) return this.aways.has(x) ? { is: "unsure" } : { is: "running", step: stepOf(x.step), since: x.at };
    // Begun, and whether it's there can't be looked up yet.
    return r.is === "unsure" && x?.state === "begun" && (this.reads.engine.state === null || this.young(x)) ? { is: "running", ...(x.step && { step: "begins", since: x.at }) } : { is: r.is, ...(r.is === "never" && SLOW.includes(x?.step) && { step: x.step }), ...(r.is === "never" && left) };
  }

  async did(phone, { act }, ws, line) {
    const until = clock() + this.times.answer, id = { act, phone: phone.id, ws: ws.id }, run = this.runs.get(nameOf(id)), had = this.presses.of(id);
    if (this.used(act)) return { is: "never" }; // an account's check has it, so no start can
    if (run) return run.x.ws === ws.id ? this.heard(run, line, until) : { is: "never" };
    if (had?.what && had.what !== "start") return { is: "never" }; // it's another press's, so no start can have it
    if (had && ["begun", "in"].includes(had.state)) await within(this.reads.ready().catch(() => {}), this.times.answer - 200);
    let r = this.final(id, await this.presses.did(id));
    // Its session is listed any moment now.
    while (r.is === "running" && had && this.young(had) && !this.stopped && clock() < until) { await sleep(NEWS); r = this.final(id, await this.presses.did(id)); }
    // This line hears how one ends that another program began.
    if (had && ((r.is === "running" && this.young(had)) || (["running", "unsure"].includes(r.is) && had.state === "begun" && before(had)))) this.waiting(id, line);
    else if (had && had.state !== "begun" && this.waits.has(nameOf(id))) this.over(had); // it was settled by this very question: the others hear it too
    return r;
  }
  waiting(id, line) { this.waits.set(nameOf(id), (this.waits.get(nameOf(id)) ?? new Set()).add(line)); }

  // --- after a crash ---

  // Begun, and never ended here. "Not there" is no "never": it may have run and be gone.
  says(x) {
    if (before(x)) {
      const kind = this.kindOf(x);
      if (kind?.runsOn?.(x) || (kind?.undo && !this.undone.has(x))) return { is: "unsure", later: true };
      kind?.lets?.(x);
      return this.whys.has(x) ? { is: "no", why: this.whys.get(x) } : { is: "never" };
    }
    if (this.unclear.has(x)) return { is: "unsure" };
    if (this.reads.engine.state !== "running") return { is: "unsure", later: true };
    const t = this.terminal(x);
    return t ? { is: "in", now: { id: t.id, made: t.made } } : { is: "unsure", later: this.young(x) };
  }
  // Another program asked the engine for it less than ten seconds ago. Not the starts that were there before the seven new ones.
  young(x) { const age = this.now() - x.at; return x.state === "begun" && !before(x) && age >= 0 && age < this.times.looks && NEW.includes(this.parts(x)?.do); }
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
    for (const x of [...this.presses.known()?.values() ?? []]) {
      if (x.what !== "start" || x.state !== "begun" || x.going) continue;
      if (before(x)) { this.undoes(x); this.settles(x); } // no engine says anything of these
      else if (this.reads.engine.state === "running" && !this.judged.has(x)) {
        this.presses.settle(x);
        if (x.state === "begun" && this.young(x)) continue;
        this.judged.add(x);
        this.over(x);
      }
    }
    for (const kind of new Set(this.more.values())) kind.tidy?.();
    let names = [];
    try { names = fs.readdirSync(this.tasks); } catch {}
    for (const n of names) {
      const file = path.join(this.tasks, n);
      try { if (Math.abs(Date.now() - fs.statSync(file).mtimeMs) >= LEFT) this.gone(file); } catch {}
    }
  }
  settles(x) { this.presses.settle(x); if (x.state !== "begun") this.over(x); }
  // One that ended before its agent was asked for: what it made is taken back, once. Until that's through it runs, for a phone.
  undoes(x) {
    const kind = this.kindOf(x);
    if (!kind?.undo || this.stopped || this.undoing.has(x) || this.undone.has(x) || kind.runsOn?.(x)) return;
    this.undoing.add(x);
    const away = this.aways.has(x);
    this.takes(kind, x).then(() => { this.undone.add(x); if (x.state === "begun") this.settles(x); }, () => { if (!away && this.aways.has(x)) this.hears(x); }).finally(() => this.undoing.delete(x));
  }
  over(x) { this.hears(x); this.waits.delete(nameOf(x)); }
  // Those who wait for how it ends hear how it stands.
  hears(x) {
    const lines = this.waits.get(nameOf(x)) ?? [];
    if (this.gate.look().on.some((d) => d.id === x.ws)) for (const line of lines) if (!line.over) line.say({ event: "start", act: x.act, ...this.final(x, null) });
  }
  stop() { this.stopped = true; for (const run of this.runs.values()) run.wire?.close(); }
}
// It ended in a step before the engine was asked for the agent.
const before = (x) => Boolean(x?.step) && x.step !== "run";
// A kind that has steps before that.
const stepped = (kind) => Boolean(kind.lock || kind.prepare);
const stepOf = (name) => (SLOW.includes(name) ? name : "begins");
// Where the launcher stands in a command, behind the assignments in front of it, or -1.
function launcherIn(argv) {
  let i = argv[0] === "env" ? 1 : 0;
  while (/^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i] ?? "")) i++;
  return String(argv[i] ?? "").split("/").at(-1) === "herdr-ws-agent" ? i : -1;
}
