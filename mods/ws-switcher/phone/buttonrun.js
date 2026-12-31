// Starting, stopping and starting again one of a workspace's run buttons, for a phone. Each press counts once or not at all (does.js).
//
//   button_do { ws, act, button, do: "start", place?, seen }          or, for a command nobody allowed yet: { ws, do: "start", text, sig }
//   button_do { ws, act, button, do: "stop", session, made }
//   button_do { ws, act, button, do: "again", session, made, seen }   it's stopped, and started in the same place
//     { is: "in", run }, "running" with the step, or { is: "no", why, … }: gone, changed (now), allow (now), folder, runs (run), busy, stayed (run),
//     broken, engine, write, … ; stopped: true: the old one was stopped and no new one runs. allowed: true: the command is allowed now, and didn't run.
//
// A run is a terminal of the bottom panel, made as the bar makes one: with a window open its button turns green. It's the engine's, so it
// outlasts the line, the app and this program. The press's own number is the start's id: its exit file and a label name it, and
// by these two alone a start is judged after this program ended in the middle. What runs is the very string that was compared with
// what the phone showed. One start of a button at a time, whoever starts it: the lock is the one of a card's start (../cardhold.js).

import fs from "node:fs";
import { otherVersion, partsOf } from "../actsigned.js";
import { unbase64 } from "../signfacts.js";
import { RUN_LABEL, RUN_SPACE, RUN_AT, RUN_ACT, STOP_GRACE, allowedFile, allowCheck, exitFacts, lockName, panelArgv, runKey, seenText, withAllowed } from "../buttonfacts.js";
import { labelsFor, nextOrder, LABEL, ORDER } from "../drawerfacts.js";
import { Held } from "../cardhold.js";
import { going, runs } from "./buttons.js";
import { Front } from "./front.js";
import { sumOfText } from "./keptexts.js";
import { put, seen as onDisk, swap } from "./put.js";

const no = (why, more) => ({ is: "no", why, ...more });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const YOUNG = 10000;    // ms after which a start that left no trace never came
const LISTED = 3000, SETTLES = 1000, LOOKS = 100;
const NONE = new Set(["not_found", "refused", "invalid_params", "spawn_failed"]); // the engine's own no: nothing runs

export class ButtonRun {
  // buttons: buttons.js. texts: keptexts.js. lock(ws, name): cardstarts.js lock(). script: runbutton.sh beside the copy. grace: a test's own times.
  constructor({ reads, does, buttons, texts, lock, script, home, wait, grace = STOP_GRACE, front = (pid) => new Front(pid), signal = (group, sig) => process.kill(-group, sig), now = Date.now, log = () => {} }) {
    Object.assign(this, { reads, does, buttons, texts, lock, script, home, wait, grace, front, signal, now, log, made: new Map(), turns: new Map(), settling: new Map(), lates: new Map() });
    does.kind("button", { judge: (x) => this.judged(x), tells: (x) => this.tells(x), nows: (x) => this.nows(x), nevers: (x) => this.nevers(x) });
    reads.gate.add("button_do", "one", (phone, a, _l, [d]) => this.press(phone, a, d), null, false, null, true);
  }

  press(phone, a, d) {
    let act = a.act, { button, place, seen } = a, said = null;
    if (a.do === "start" && (a.text !== undefined || a.sig !== undefined)) {
      // Without a message of ours there's no number to count it by: nothing was done, and nothing will be.
      const bytes = typeof a.text === "string" && a.text.length < 30000 ? unbase64(a.text) : null;
      said = bytes && partsOf(bytes);
      if (!said) return no(a.text === undefined ? "signature" : bytes && otherVersion(bytes) ? "version" : "text");
      ({ n: act, item: button, seen } = said);
      place = said.place === "-" ? undefined : said.place;
    }
    if (d.id === "scratch" || !["start", "stop", "again"].includes(a.do) || typeof button !== "string") return no("gone");
    const { session, made } = a, asked = [a.do, button, place ?? null, seen ?? null, session ?? null, made ?? null, a.text ?? null];
    return this.does.once({ phone, ws: d.id, what: "button", act, asked, wait: this.wait }, async (run) => {
      if (said) { const { p, why } = this.does.signed(run, a, "button"); if (why || p.do !== "button") return no(why ?? "text"); }
      const its = { phone, d, button, place, seen, session, made, said, text: a.text, sig: a.sig };
      return a.do === "stop" ? this.stop(run, its) : this.start(run, its, a.do === "again");
    });
  }

  // --- a start, and one again ---

  async start(run, it, again) {
    const { d, button, said } = it, { buttons } = this;
    run.step("starts");
    let held = null, wire = null, stopped = false;
    const refuse = (why, more) => no(why, { ...more, ...(stopped && { stopped: true }) });
    try {
      try { wire = await buttons.dial(); } catch { /* said below, once the rest is known */ }
      let list = null, old = null, key = it.place;
      if (again) {
        list = await wire?.list().catch(() => null);
        if (!list) return no("engine");
        const w = await buttons.whole(d, button, null);
        if (w.state !== "here") return no(w.state);
        old = buttons.runsOf(d, w.b, w.places, list).find((r) => r.run.session === it.session && r.run.made === it.made);
        if (!old) return no("gone");
        key = old.run.place;
      } else {
        try { held = await this.take(d.id, button); } catch (e) { return await this.beaten(e, d, button, key, wire); }
        list = await wire?.list().catch(() => null); // only now: whoever had the lock until this moment may have started it
      }
      const w = await buttons.whole(d, button, key), page = async () => ({ now: await buttons.page(d, { button, place: key, ...(again && { session: it.session, made: it.made }) }) });
      if (w.state !== "here") return no(w.state);
      if (!w.where?.at) return no("folder");
      if (!buttons.same(w, it.seen) || (said && said.command !== sumOfText(w.b.command))) return no("changed", await page());
      if (!w.ok && w.broken) return no("broken");
      if (!w.ok && !said) return no("allow", await page());
      if (!list) return no("engine");
      const here = (l) => buttons.runsOf(d, w.b, w.places, l).filter(({ run: r }) => w.b.folderMode === "fixed" || r.place === key), busy = (l) => here(l).find(({ t, run: r }) => t.id !== old?.t.id && ["starts", "runs", "stops"].includes(r.state));
      const other = busy(list);
      if (other) return no("runs", { run: other.run });

      // --- from here on it counts ---
      const { command, name } = w.b, allows = !w.ok;
      run.begin({
        look: { what: "button", on: buttons.nameOf(w.b), how: allows ? "allow" : again ? "again" : "start", ...(w.place && { item: w.place.name }), ...(allows && { kept: [sumOfText(command)] }) },
        by: { do: again ? "again" : "start", button, at: this.now(), ...(again && { session: it.session, made: it.made }), ...(allows && { text: it.text, sig: it.sig }) },
      });
      if (allows) {
        this.texts.put(command);
        const r = await put(allowedFile(this.home), (t) => { let data = null; try { data = t === null ? null : JSON.parse(t); } catch { return { no: "broken" }; } return `${JSON.stringify(withAllowed(data, d.id, button, command), null, 2)}\n`; }, { exact: true, last: () => this.does.still(run.entry, run.key) });
        if (r.is !== "in") return no(r.why === "broken" ? "broken" : "write");
      }
      const refused = (why, more) => refuse(why, { ...more, ...(allows && { allowed: true }) });
      if (again) {
        if (await this.up(old.t)) {
          run.step("stops");
          const is = await this.turn(old.t, () => this.halt(wire, old.t));
          if (is === null) return null;
          if (!is) return no("stayed", { run: this.runOf(run.entry.ws, button, old.t) });
          stopped = true;
        }
        run.step("starts");
        try { held = await this.take(d.id, button); } catch (e) { if (!(e instanceof Held)) this.log("a run button's lock:", e?.code ?? e?.name); return refuse(e instanceof Held ? "busy" : "write"); }
        this.does.still(run.entry, run.key); // it may have been switched off while the old one was stopping
        list = await wire.list().catch(() => null);
        if (!list) return refused("engine");
        const now = busy(list);
        if (now) return refused("runs", { run: now.run });
      }
      const failed = here(list).filter(({ run: r }) => r.state === "failed").map(({ t }) => t), order = again && old.t.labels[LABEL] === d.id ? old.t.labels[ORDER] : null, act = run.entry.act;
      const space = w.place ? this.reads.sessions.spaceFor(d, w.place.at) : null;
      const labels = {
        ...labelsFor(d.id, name, order ?? nextOrder(list.map((t) => ({ address: t.id, state: "live", labels: t.labels })), d.id)),
        [RUN_LABEL]: runKey(d.id, button), [RUN_ACT]: act, ...(w.place && { [RUN_AT]: w.where.top, ...(space && { [RUN_SPACE]: space }) }),
      };
      if (this.goes?.(w.where.at)) return refused("busy"); // a worktree that's being taken away (trees.js)
      let t = null;
      try {
        const r = await wire.call("terminal.run", { argv: panelArgv(command, this.script, act), cwd: w.where.at, keep: true, no_parent: true, no_notify: true, labels });
        if (typeof r?.address === "string") t = { id: r.address, made: r.created_ms };
      } catch (e) { if (NONE.has(e?.kind)) return refused("engine"); this.lates.set(act, { list: this.reads.engine.listedAt, at: null }); this.reads.engine.list(); return null; } // no answer says nothing: judged() looks
      if (!t) return null;
      this.made.set(act, { id: t.id, made: t.made, labels, live: true, pid: null, front: null });
      await this.listed(wire, act, t);
      for (const f of failed) this.see(f);
      if (again && old.t.id !== t.id) await this.leaves(wire, old.t);
      const lock = held;
      held = null; // given back a second later: a window's own list is that far behind the engine
      const one = `${d.id} ${button}`, settles = pause(SETTLES).then(() => lock?.free()).finally(() => { if (this.settling.get(one) === settles) this.settling.delete(one); });
      this.settling.set(one, settles);
      return { is: "in" };
    } finally {
      wire?.close();
      if (held) await held.free();
    }
  }
  // One that this program is about to give back is waited for: an old run that was stopped just now would stay without its new one.
  async take(ws, button) { await this.settling.get(`${ws} ${button}`); return this.lock(ws, lockName(button)); }
  // Somebody else is at it: what they started may be there by now.
  async beaten(e, d, button, key, wire) {
    if (!(e instanceof Held)) { this.log("a run button's lock:", e?.code ?? e?.name); return no("write"); }
    const w = await this.buttons.whole(d, button, key), list = await wire?.list().catch(() => null);
    const one = w.state === "here" && list ? this.buttons.runsOf(d, w.b, w.places, list).find(({ run: r }) => (w.b.folderMode === "fixed" || r.place === key) && ["starts", "runs"].includes(r.state)) : null;
    return one ? no("runs", { run: one.run }) : no("busy");
  }
  // Until the engine lists it, and it's seen running or has ended: a second at most after that.
  async listed(wire, act, { id, made }) {
    const from = this.now();
    let since = null;
    while (this.now() - from < LISTED) {
      const t = (await wire.list().catch(() => null))?.find((x) => x.id === id && x.made === made);
      if (t) {
        this.made.set(act, t);
        since ??= this.now();
        if (runs(t) || this.buttons.over(t) || this.now() - since >= SETTLES) return;
      } else if (wire.over) return;
      await pause(LOOKS);
    }
  }
  // The old terminal ends once the new one is there, and only with its shell alone at its prompt: somebody may have typed there since.
  async leaves(wire, t) {
    try {
      const now = await wire.get(t.id);
      if (now.live && now.made === t.made && (await this.front(t.pid).look())?.shell === true) await wire.call("terminal.kill", { terminal: t.id });
    } catch (e) { this.log("the old terminal of a run button:", e?.kind ?? e?.name); }
  }

  // --- a stop ---

  async stop(run, { d, button, session, made }) {
    run.step("stops");
    let wire = null;
    try { wire = await this.buttons.dial(); } catch { return no("engine"); }
    try {
      const find = async () => (await wire.list()).find((t) => t.id === session && t.made === made && t.labels[RUN_LABEL] === runKey(d.id, button));
      let t;
      try { t = await find(); } catch { return no("engine"); }
      if (!t || !(this.reads.gate.sessionAt(t.id, t.made)?.ws === d.id || this.now() - t.made < YOUNG)) return no("gone");
      const b = this.buttons.commands(d.id).buttons.find((x) => x.id === button);
      run.begin({ look: { what: "button", on: b ? this.buttons.nameOf(b) : button.slice(0, 120), how: "stop" }, by: { do: "stop", button, session, made, at: this.now() } });
      const is = !await this.up(t) || await this.turn(t, () => this.halt(wire, t));
      return is === null ? null : is ? { is: "in" } : no("stayed", { run: this.runOf(d.id, button, t) });
    } finally { wire.close(); }
  }
  // Whether it runs, by what's in front of its terminal now: the engine's word is up to half a second old. One that has just begun gets
  // its moment to come to the front. Once its code is written, what's in front is somebody's own.
  async up(t) {
    const front = this.front(t.pid);
    for (const end = this.now() + SETTLES; ; await pause(LOOKS)) {
      if (this.buttons.over(t)) return false;
      const f = await front.look();
      if (f ? f.group > 1 && f.group !== t.pid : runs(t)) return true;
      if (this.now() >= end || this.buttons.state(t).state !== "starts") return false;
    }
  }
  // One stop at a time of each terminal; a second one finds it stopped.
  async turn(t, fn) {
    const key = `${t.id} ${t.made}`, before = this.turns.get(key), mine = (async () => { await before?.catch(() => {}); return fn(); })();
    this.turns.set(key, mine);
    this.buttons.stops.add(key);
    try { return await mine; } finally { if (this.turns.get(key) === mine) { this.turns.delete(key); this.buttons.stops.delete(key); } }
  }
  // Ctrl+C as typed there, then SIGTERM, then SIGKILL to the group in front, never to the terminal's own shell. Whether it stopped; null when the
  // engine went away meanwhile: what has the terminal's number then may be somebody else's, so nothing more is sent.
  async halt(wire, t) {
    const front = this.front(t.pid);
    // The group in front that isn't the shell's; 0: none, it stopped; null: nobody can tell now.
    const group = async () => { const f = await front.look(); return !f ? null : f.group === t.pid || f.group <= 1 ? 0 : f.group; };
    const gone = async () => { if (this.buttons.over(t) || await group() === 0) return true; try { const g = await wire.get(t.id); return !g.live || g.made !== t.made; } catch (e) { return e?.kind === "not_found"; } };
    const until = async (ms) => { for (const end = this.now() + ms; this.now() < end;) { await pause(LOOKS); if (await gone()) return true; if (wire.over) return null; } return false; };
    const kill = async (sig) => { const g = await group(); if (g && !wire.over) try { this.signal(g, sig); } catch { /* it ended just now */ } };
    // The engine says so up to half a second later, and the answer goes by what it says.
    const over = async () => { this.see(t); for (const end = this.now() + SETTLES; this.now() < end && this.going({ session: t.id, made: t.made });) await pause(LOOKS); return true; };
    if (await gone()) return over();
    try { const s = await wire.still(t.id); s.write(Buffer.from("\x03")); await wire.get(t.id); s.close(); } catch (e) { this.log("Ctrl+C for a run button:", e?.kind ?? e?.name); }
    for (const [i, next] of ["SIGTERM", "SIGKILL", null].entries()) {
      const is = await until(this.grace[i]);
      if (is !== false) return is && over();
      if (next) await kill(next);
    }
    return false;
  }
  // Its failure counts as seen: its button isn't red any more. Never over what was written since.
  see(t) {
    try { const f = this.buttons.exitFile(t.id), was = onDisk(f), next = was.text === null ? null : seenText(was.text); if (next && this.buttons.exit(t).text !== null) swap(f, was, next); } catch (e) { this.log("how a run button ended:", e?.code ?? e?.name); }
  }

  // --- what became of one ---

  terminals() { return [...this.reads.engine.terminals.values()].filter((t) => t.live); }
  // The terminal a press is about, as it is by now: the one it made, or the one it stopped.
  its({ act, by }) {
    if (by?.do === "stop") return this.terminals().find((t) => t.id === by.session && t.made === by.made) ?? null;
    const t = this.terminals().find((x) => x.labels[RUN_ACT] === act), fresh = this.made.get(act);
    return t ?? (fresh && this.now() - (fresh.made ?? 0) < YOUNG ? fresh : null);
  }
  runOf(ws, button, t) {
    const d = this.reads.gate.look().on.find((x) => x.id === ws), b = d && this.buttons.commands(ws).buttons.find((x) => x.id === button);
    let places = [];
    try { places = this.reads.files.fence.known(ws)?.places ?? []; } catch { /* being read */ }
    return b ? this.buttons.runsOf(d, b, places, [this.terminals().find((x) => x.id === t.id && x.made === t.made) ?? t])[0]?.run : undefined;
  }
  tells(x) { const t = this.its(x), run = t && this.runOf(x.ws, x.by.button, t); return run ? { run } : {}; }
  // What was allowed stays allowed, also when nobody remembers any more why it didn't run.
  nows(x) { return !x.more && x.why === "engine" && x.by?.text ? { allowed: true } : {}; }
  nevers(x) { return x.by?.do === "again" && !this.going(x.by) ? { stopped: true } : {}; }
  going(by) { const t = this.terminals().find((x) => x.id === by.session && x.made === by.made); return Boolean(t && going(t, this.buttons.exit(t).text)); }
  // The exit files name the starts they're of.
  noted(act) {
    const dir = `${this.home}/.herdr/cache/run-buttons`;
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return false; }
    return names.some((n) => { try { return n.endsWith(".exit") && exitFacts(fs.readFileSync(`${dir}/${n}`, "utf8")).id === act; } catch { return false; } });
  }
  judged(x) {
    const { by } = x, known = this.reads.engine.state === "running";
    if (by.do !== "stop" && (this.noted(x.act) || this.its(x))) return { is: "in" };
    if (!known) return { is: "unsure", later: true };
    if (by.do === "stop") return { is: this.going(by) ? "never" : "in" };
    if (this.now() - by.at < YOUNG) return { is: "unsure", later: true };
    // The engine never answered, and may still do it once it's awake: until it has given a new list, and a moment more to tell of it.
    const late = this.lates.get(x.act);
    if (late) {
      if (late.at === null && this.reads.engine.listedAt !== late.list) late.at = this.now();
      if (late.at === null || this.now() - late.at < SETTLES) return { is: "unsure", later: true };
      this.lates.delete(x.act);
    }
    if (!by.text) return { is: "never" };
    const p = partsOf(unbase64(by.text)), all = this.buttons.allowed().data?.[runKey(x.ws, by.button)];
    return typeof all === "string" && sumOfText(all) === p.command ? no("engine") : { is: "never" };
  }
}
