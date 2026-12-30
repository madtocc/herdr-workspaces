// Specs, decisions, runs, the bell and the switches, noticed with no phone there, for alerts. Reading a workspace's lists
// takes two commands and up to a second of the processor, so they're read when something in them changed that an alert goes
// by, and all of them every two hours (papers.js, "awake").
//
// What changed is seen in the files themselves: of each spec, decision and record one word is made, and only another word is
// worth a reading. An agent writes into a spec for minutes, and its word stays the same.
//
// The worker's look, each second, is the only clock: what has to wait waits for the next one.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { masterOn, parseDecision, parseJsonc, parseSpec } from "../specfacts.js";
import { agentDismissals } from "../inboxfacts.js";
import { NOTIF_FILE } from "../notif.js";
import { LOG_FILE } from "../putawayfacts.js";
import { requestsFile } from "./readshow.js";

const QUIET = 300;     // ms without a change in a workspace's files before they're looked at
const MOST = 1000;     // but no longer than this after the first one
const APART = 5000;    // between the end of a workspace's reading and its next one
const STATS = 5000;    // how often the few files are looked at that no watch tells of
const READS = 2000;    // and the requests for a one-time read, which wait ten minutes at most
const OUTSIDE = 50000; // and the specs and decisions that lie in repos: with the reading and the sending, told within a minute
const FIRST = 60000;   // the longest that whoever asked waits for the first reading of all
const SLEPT = 60000;   // a longer gap between two looks: the Mac was asleep
const RECORDS = [".specs.json", ".seen.json"]; // herdr-ws-spec writes them when it reads, too

const hash = (s) => crypto.createHash("sha1").update(s).digest("hex");
const stampOf = (f) => { try { const s = fs.statSync(f, { bigint: true }); return `${s.ino} ${s.mtimeNs} ${s.size}`; } catch { return null; } };
const asSpec = (status, unanswered) => `${status} ${unanswered}`, WAITS = /^(proposed|shaping [1-9])/;
const names = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };

// What of a file an alert goes by. sum: its whole text, which counts only for a decision that changes were asked of. says: the
// same as the lists say it (listed() below), or of a record the status it has of each id.
const WORDS = {
  spec: (_f, t) => { const s = parseSpec(t); return { word: JSON.stringify([s.status, Boolean(s.error), s.proposed_at, s.accepted_at, hash(JSON.stringify(s.open.filter((q) => !q.answer).map((q) => q.text)))]), says: s.error ? null : asSpec(s.status, s.open.filter((q) => !q.answer).length) }; },
  decision: (f, t) => { const d = parseDecision(path.basename(f), t); return { word: JSON.stringify([d.status, Boolean(d.error), d.proposed_at, d.accepted_at]), sum: hash(t), says: d.error ? null : d.status }; },
  record: (_f, t) => { let j = null; try { j = JSON.parse(t); } catch {} return { word: hash(t), says: new Map(Object.entries(j ?? {}).map(([id, x]) => [id, x?.status])) }; },
  // Which folders it has, and whether Specs is on there.
  settings: (_f, t) => { let c = null; try { c = parseJsonc(t); } catch {} return { word: JSON.stringify([c?.root, c?.folders, c?.decisions]) }; },
};
// Its stamp is from before it's read. null: it isn't there.
function wordIn(f, kind, stamp = stampOf(f)) {
  if (stamp === null) return null;
  try { return { stamp, ...WORDS[kind](f, fs.readFileSync(f, "utf8")) }; } catch { return { stamp, word: "unread" }; }
}

export class Awake {
  constructor(reads) { Object.assign(this, { reads, bases: new Map() }); this.stop(); }
  // Whether it's this one that looks: alerts are on, and no phone is there.
  get on() { return this.reads.guards.on && !this.reads.on; }

  // Alerts began to listen. With a phone there the lists are kept up to date already.
  start(now = Date.now()) {
    const { reads } = this;
    this.stop();
    Object.assign(this, { at: now, statsAt: now, outAt: now, since: now, stamps: this.stampsNow(), master: this.masterNow() });
    for (const [ws, k] of reads.papers.kept) { this.begins(ws); this.ends(ws, k); }
    for (const ws of [...reads.papers.busy.keys()]) reads.papers.read(ws); // being read since before that: once more, or nobody knows what it was made from
    reads.gate.check();
    if (!reads.on) reads.papers.start({ awake: true });
  }
  stop() {
    for (const d of this.due?.values() ?? []) clearTimeout(d.t);
    this.bases.clear();
    // since: when it began, until the first word is told. said: the word told last.
    Object.assign(this, { due: new Map(), late: new Set(), since: null, said: undefined });
  }
  // A phone came: from now on it's read at its pace. What was still to be looked at is read now, if it says something else.
  came() {
    const left = [...this.due.keys(), ...this.late];
    for (const d of this.due.values()) clearTimeout(d.t);
    this.due.clear();
    this.late.clear();
    // Before start(), which reads what's old: one that's being read since before it changed is read once more, any other one once.
    for (const ws of new Set(left)) { const b = this.bases.get(ws); if (b && this.differs(ws, b)) this.reads.papers.read(ws); }
    this.reads.papers.start();
  }
  // The last one is gone, and with it what waited to be read for it.
  left(now = Date.now()) {
    Object.assign(this, { at: now, master: this.masterNow() });
    this.reads.papers.start({ awake: true });
    for (const ws of [...this.reads.papers.kept.keys()]) this.check(ws);
  }

  // Each second, with no phone there. rest: which workspaces are on wasn't asked just now, and isn't for this.
  look(now = Date.now(), rest = false) {
    if (!this.on) return;
    const { papers, gate } = this.reads, gap = now - this.at, slept = gap > SLEPT;
    this.at = now;
    if (slept || gap < 0) papers.slept(gap); // the time it was asleep makes no list older
    if (slept || Math.abs(now - this.statsAt) >= STATS) { this.statsAt = now; this.stats(); }
    if (slept || Math.abs(now - this.outAt) >= OUTSIDE) { this.outAt = now; this.outside(); }
    if (slept || Math.abs(now - (this.readsAt ?? 0)) >= READS) { this.readsAt = now; const is = this.readStamp(); if (is !== this.readsWas) { this.readsWas = is; if (this.since === null) this.compare(); } }
    for (const ws of [...this.late]) this.check(ws, now);
    if (!rest) { gate.check(); papers.look(now); }
    if (this.since !== null) this.compare();
  }

  // --- the files no watch tells of ---

  stampsNow() {
    const { home, appHome, needs } = this.reads, alive = needs.alive(), of = (f) => stampOf(f) ?? "none";
    return {
      options: of(`${home}/.herdr/phone/options.json`), settings: of(`${home}/.herdr/settings.jsonc`),
      rest: [of(`${home}/${NOTIF_FILE}`), of(`${home}/${LOG_FILE}`), of(`${home}/.herdr/runner/state.json`), of(`${home}/.herdr/runner/switch`), alive, alive || of(`${appHome}/shared.json`), alive || of(`${home}/.herdr/runner/automations.json`)].join(),
    };
  }
  readStamp() { const { gate, home } = this.reads; return gate.look().on.map((w) => stampOf(requestsFile(home, w.id)) ?? "none").join(); }
  masterNow() { try { return masterOn(fs.readFileSync(`${this.reads.home}/.herdr/settings.jsonc`, "utf8")); } catch { return false; } }
  stats() {
    const was = this.stamps, is = this.stamps = this.stampsNow();
    if (is.options === was.options && is.settings === was.settings && is.rest === was.rest) return;
    // After the worker's look: within one the switches are only asked once, maybe before this file changed.
    setImmediate(() => {
      if (!this.on) return;
      const { gate, papers } = this.reads, master = is.settings === was.settings ? this.master : this.masterNow();
      if (is.options !== was.options) gate.check();
      if (master !== this.master) { this.master = master; for (const ws of [...papers.kept.keys()]) papers.read(ws); }
      this.compare();
    });
  }
  // Specs and decisions kept in repos, and the folders they lie in.
  outside() {
    for (const [ws, b] of this.bases) {
      const stamp = this.stampOut(b.out);
      if (stamp === b.outStamp) continue;
      b.outStamp = stamp;
      this.check(ws);
    }
  }
  stampOut({ files, folders }) { return [...files.keys(), ...folders.keys()].map(stampOf).join(); }

  // --- the watch ---

  // A file below ~/.herdr/workspaces changed. null: some did, and nobody knows which.
  touch(f) {
    if (!this.on) return;
    if (!f) { for (const ws of this.bases.keys()) this.soon(ws); return; }
    const [ws, of, ...rest] = f.split("/"), last = rest.at(-1) ?? "";
    if (of === "specs" ? rest.length > 1 && !(rest.length === 2 && last === "spec.md") : of === "decisions" ? /^((reviews|signed)\.jsonl|\.answers\.lock.*|.*\.tmp)$/.test(last) : of !== "workspace.jsonc") return;
    this.soon(ws, of === "specs" && last === "spec.md" ? `${this.reads.homes.root}/${f}` : null);
  }
  // file: the spec that changed; null: something else did, or nobody knows what.
  soon(ws, file = null) {
    const had = this.due.get(ws), now = Date.now(), first = had?.first ?? now, specs = file && (!had || had.specs) ? new Set(had?.specs).add(file) : null;
    clearTimeout(had?.t);
    this.due.set(ws, { first, specs, t: setTimeout(() => { this.due.delete(ws); if (!specs || !this.same(ws, specs)) this.check(ws); }, Math.min(QUIET, Math.max(0, first + MOST - now))) });
  }
  // Whether these specs, which are all that changed, still say what they said at the last reading. An agent writes on in one for
  // minutes, so that costs this one file and no look at all the workspaces. One switched off a moment ago may be read here for
  // up to ten seconds more, and nothing comes of it: another word is check()'s, which asks whether it's on.
  same(ws, specs) {
    const { papers } = this.reads, b = this.bases.get(ws);
    if (!this.on || !b || !papers.isRead(ws) || papers.busy.has(ws) || this.late.has(ws)) return false;
    return [...specs].every((f) => { const had = b.is.get(f), is = had && wordIn(f, "spec"); if (is?.word !== had?.word || !is) return false; b.last.set(f, is); return true; });
  }
  // Reads a workspace when its files say something else than at its last reading. One that's off isn't looked at.
  check(ws, now = Date.now()) {
    if (!this.on) return;
    const { papers, gate } = this.reads, b = this.bases.get(ws);
    this.late.delete(ws);
    if (!b) return; // its first reading is still to come
    if (papers.busy.has(ws) || Math.abs(now - b.at) < APART) { this.late.add(ws); return; }
    if (!gate.look().on.some((d) => d.id === ws)) { this.bases.delete(ws); return; }
    if (this.differs(ws, b)) papers.read(ws);
  }
  differs(ws, b) {
    const is = this.sweep(ws, b), asked = new Set((this.reads.papers.kept.get(ws)?.decisions ?? []).filter((d) => d.r.asked).map((d) => d.file));
    b.last = is;
    return is.size !== b.is.size || [...is].some(([f, x]) => { const had = b.is.get(f); return had?.word !== x.word || (asked.has(f) && had.sum !== x.sum); });
  }

  // --- what a reading was made from ---

  // papers.js: a workspace's first command is about to start, and both have ended (k: its lists, or null when they failed).
  begins(ws) {
    if (!this.reads.guards.on) return;
    const b = this.bases.get(ws) ?? { out: { files: new Map(), folders: new Map() }, outStamp: "", last: new Map(), at: -Infinity };
    b.outStamp = this.stampOut(b.out);
    b.is = b.last = this.sweep(ws, b);
    this.bases.set(ws, b);
  }
  ends(ws, k) {
    const b = this.bases.get(ws);
    if (!b) return;
    b.at = Date.now();
    const out = k ? this.placesOf(k) : b.out, other = k && [...out.files.keys(), ...out.folders.keys()].join("\n") !== [...b.out.files.keys(), ...b.out.folders.keys()].join("\n");
    b.out = out;
    if (other) b.outStamp = this.stampOut(out);
    const now = this.sweep(ws, b), own = `${this.reads.homes.root}/${ws}/`, is = new Map(), list = k && this.listed(k);
    // What the commands themselves wrote is no news. What lies in a repo is known only from here on when it wasn't listed before.
    // Either is as it was before the reading when it says something that the lists don't: that came too late for them.
    for (const [f, x] of now) if (RECORDS.includes(path.basename(f)) ? !list || this.explains(list, b.is.get(f), x) : !f.startsWith(own) && !b.is.has(f) && !this.missed(list, f, x)) is.set(f, x);
    for (const [f, x] of b.is) if (!is.has(f) && (now.has(f) || (f.startsWith(own) && !RECORDS.includes(path.basename(f))))) is.set(f, x);
    Object.assign(b, { is, last: now });
    this.late.add(ws); // looked at once more: no watch tells of a repo, and it's read again only if something differs
  }
  // What the lists say: of each file as `says` above, and of each id its status.
  listed({ specs, decisions }) {
    const all = [...specs, ...decisions];
    return { files: new Map([...specs.map((s) => [s.file, asSpec(s.r.status, s.r.unanswered)]), ...decisions.map((d) => [d.file, d.r.status])]), ids: new Map(all.map((x) => [x.r.id, x.r.status])) };
  }
  // Whether all that's new in a record is what the lists say, too: then the commands wrote it, or it was there in time for them.
  explains({ ids }, was, x) { return [...(x.says ?? [])].every(([id, status]) => was?.says?.get(id) === status || ids.get(id) === status); }
  // Whether a file in a repo, seen for the first time, isn't as it was listed. One that isn't listed counts when it waits for the person.
  missed(list, f, { says }) { return Boolean(list && says) && (list.files.has(f) ? list.files.get(f) !== says : WAITS.test(says)); }
  // Those of its lists that lie outside its own folder. folders: with what's to be found in them.
  placesOf(k) {
    const files = new Map(), folders = new Map(), own = `${this.reads.homes.root}/`;
    for (const [kind, list] of [["spec", k.specs], ["decision", k.decisions]]) for (const { file } of list) {
      if (typeof file !== "string" || file.startsWith(own)) continue;
      files.set(file, kind);
      folders.set(kind === "spec" ? path.dirname(path.dirname(file)) : path.dirname(file), kind);
    }
    return { files, folders };
  }
  // The words of a workspace's files: Map(file -> { stamp, word, sum }). Only what changed since the last time is read.
  sweep(ws, { out, last }) {
    const is = new Map(), dir = `${this.reads.homes.root}/${ws}`;
    const add = (f, kind) => {
      const stamp = stampOf(f), had = last.get(f);
      if (stamp === null || is.has(f)) return;
      if (had?.stamp === stamp) return void is.set(f, had);
      is.set(f, wordIn(f, kind, stamp));
    };
    const folder = (at, kind) => { for (const n of names(at)) if (kind === "spec") add(`${at}/${n}/spec.md`, kind); else if (n.endsWith(".md")) add(`${at}/${n}`, kind); };
    folder(`${dir}/specs`, "spec");
    folder(`${dir}/decisions`, "decision");
    for (const n of RECORDS) add(`${dir}/decisions/${n}`, "record");
    for (const n of ["told.jsonl", "told-done.jsonl"]) { const f = `${dir}/decisions/${n}`; try { is.set(f, { word: String(fs.statSync(f).size) }); } catch {} } // only ever added to
    add(`${dir}/workspace.jsonc`, "settings");
    for (const [at, kind] of out.folders) folder(at, kind);
    for (const [f, kind] of out.files) add(f, kind);
    return is;
  }

  // --- whether it's told ---

  // Whether the first word may be told: each list that's on was read, or couldn't be, or it took too long.
  open(now = Date.now()) {
    if (this.since === null) return true;
    const { papers, gate } = this.reads;
    if (papers.on && Math.abs(now - this.since) < FIRST && !gate.look().on.every((d) => papers.kept.has(d.id))) return false;
    this.since = null;
    this.said = this.word();
    return true;
  }
  // All that waits but the agents, whose word is guard.js': what Needs you says of it, which workspaces are on and read, and
  // what of the agents was put away in the bell, also by a phone.
  word(answer = null) {
    const { gate, needs, papers } = this.reads, { on } = gate.look(), a = answer ?? needs.answer(on);
    return JSON.stringify([on.map((w) => [w.id, papers.isRead(w.id)]), agentDismissals(needs.counted().dismissed), a.waits.filter((x) => x.kind !== "agent").map((x) => [x.kind, x.ws, x.id, x.since, x.n]), a.rest.runs, a.rest.allow, a.away?.n, this.reads.shows?.word(on) ?? []]);
  }
  // Something may be different. answer: what needs.js just said, with a phone there.
  compare(answer = null) {
    if (!this.reads.guards.on) return;
    if (this.since !== null) { if (this.open()) this.reads.guards.call(); return; }
    const word = this.word(answer);
    if (word === this.said) return;
    this.said = word;
    this.reads.guards.call();
  }
}
