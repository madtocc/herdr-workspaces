// An always-on agent's costs.json, written by whoever ran something for it: the window or the background runner, for a check,
// a reply, the chat, a line after Not for me or a piece of research (costfacts.js has the file's shape and rules).
//
// It's beside the work, never in its way: add() and reads() hand nothing back and never throw, and what they write happens after
// the run has gone on. Two that end together both count: a lock of its own, and a compare-and-swap that is tried again. A cost
// that can't be saved is kept here and goes with the next one; meanwhile the agent's state.json says that some is missing.
// The lock is taken with no other held, and nothing else is waited for under it but this file and the log of reads.
import { LOCK_SH, agentsPath, parseAgentsFile } from "./alwaysfacts.js";
import { DIR as CONNECTORS_DIR } from "./connfacts.js";
import { WORKS, costsPath, costsLock, damagedPath, parseCosts, serializeCosts, emptyCosts, NEW_FILE, counted } from "./costfacts.js";

const TRIES = 3;
// The two ways Herdr's readTextFile says that a file which is there isn't text (herdr-app mod_files.rs). Any other error may
// pass, and says nothing about the file. The runner's own gives null instead, and reads any bytes.
export const notText = (e) => /did not contain valid UTF-8|Text file exceeds 1 MiB/.test(String(e?.message ?? e));
// A damaged file is copied aside, then the new one takes its place in one move: a stop anywhere leaves it or the mark.
const SET_ASIDE = `umask 077; cp "$1" "$2" && printf %s "$3" >"$1.new" && mv "$1.new" "$1"`;
// Exit 3: the agent's folder is gone, and with it what it cost.
const TAKE = `[ -d "\${1%/*}" ] || exit 3\n${LOCK_SH}`;
// The log's lines of one agent's reads from a time on, that one included: thousands of lines are kept, and few are new.
const ROWS = `[ -f "$1" ] || exit 0
awk -v a="\\"agent\\":\\"$2\\"" -v from="$3" '(index($0, "\\"kind\\":\\"scheduled\\"") || index($0, "\\"kind\\":\\"setup\\"")) && index($0, a) && match($0, /"t":[0-9]+[}]$/) { if (substr($0, RSTART + 4, RLENGTH - 5) + 0 >= from + 0) print }' "$1"`;

export class Costs {
  // note(a, fn): the agent's state.json changed by fn, under its own lock (AlwaysRunner.editState).
  constructor({ home, exec, readTextFile, writeTextFile, clock = () => Date.now(), note = async () => {}, log = () => {} }) {
    Object.assign(this, { home, exec, readTextFile, writeTextFile, clock, note, log });
    this.me = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`; // which of the processes has what isn't saved
    this.jobs = new Map(); // agent -> { a, runs (not saved yet), look, asked (something new since it last began), busy, noted }
    this.begun = new Set();
  }
  job(a) {
    const key = `${a.ws}/${a.id}/${a.gen}`;
    if (!this.jobs.has(key)) this.jobs.set(key, { key, a, runs: [], look: false, asked: false, busy: null, noted: false });
    return this.jobs.get(key);
  }
  // A run that ended now: { work, model, usd, usual? } (costfacts spentOf).
  add(a, run) {
    if (!WORKS.includes(run?.work)) { this.log(`costs: ${a?.ws}/${a?.id}: a run of no kind of work`); return; }
    this.go(a, (j) => j.runs.push({ ...run, at: this.clock() }));
  }
  // What the log of reads has that isn't counted yet. stopped: { source, from }, a read that Herdr stopped just now.
  reads(a, stopped = null) { this.go(a, (j) => { j.look = true; if (stopped) j.runs.push({ stopped: { ...stopped, to: this.clock() } }); }); }
  // An agent of one of its tasks: { id, at, terminal, tab, conv }, noted again as more of it is known. It's no run, so nothing of
  // the cost is missing while it can't be saved.
  start(a, started) { this.go(a, (j) => j.runs.push({ started })); }
  // The agents it started, as its file has them; null when that can't be read.
  async started(a) {
    let got = null;
    try { got = parseCosts(await this.readTextFile(costsPath(this.home(), a))); } catch { return null; }
    return got?.corrupt ? null : got?.file?.gen === a.gen ? Object.values(got.file.started).flat() : [];
  }
  // An agent that runs and has no file yet, or a damaged one: the reads on record are its first sums. Looked at until it has one.
  async begin(a) {
    const key = `${a.ws}/${a.id}/${a.gen}`;
    if (this.begun.has(key)) return;
    let got;
    try { got = parseCosts(await this.readTextFile(costsPath(this.home(), a))); } catch { got = null; }
    if (got?.file?.gen === a.gen) this.begun.add(key); else this.reads(a);
  }
  // The runs of an agent that couldn't be saved, here: { n, at }, or null.
  unsaved(a) { const j = this.jobs.get(`${a.ws}/${a.id}/${a.gen}`), l = j?.noted ? j.runs.filter((x) => !x.started) : []; return l.length ? { n: l.length, at: Math.max(...l.map((x) => x.at ?? x.stopped.to)) } : null; }
  // Once nothing is being written (tests).
  async idle() { for (let l; (l = [...this.jobs.values()].map((j) => j.busy).filter(Boolean)).length;) await Promise.all(l); }

  go(a, fn) {
    try {
      const j = this.job(a);
      fn(j);
      j.asked = true;
      j.busy ??= this.work(j).catch((e) => this.log(`costs: ${j.key}: ${String(e?.message ?? e)}`)).finally(() => {
        j.busy = null;
        if (j.asked) this.go(a, () => {}); else if (!j.runs.length) this.jobs.delete(j.key);
      });
    } catch (e) { this.log(`costs: ${String(e?.message ?? e)}`); }
  }
  async work(j) {
    await null; // the run goes on first
    while (j.asked) {
      const runs = [...j.runs], look = j.look;
      j.asked = j.look = false;
      let done;
      try { done = await this.save(j.a, runs, look); }
      catch (e) {
        this.log(`costs: ${j.key}: not saved: ${String(e?.message ?? e)}`);
        // Reads stay on record: only what's nowhere else is missing.
        if (j.runs.some((x) => !x.started)) { j.noted = true; await this.tell(j.a, this.unsaved(j.a)).catch(() => {}); }
        return;
      }
      if (done === "gone") { j.runs = []; j.asked = false; return; }
      j.runs = j.runs.filter((x) => !runs.includes(x));
      if (j.noted && !j.runs.length) { await this.tell(j.a, null).catch(() => {}); j.noted = false; }
    }
  }
  tell(a, mine) {
    return this.note(a, (st) => {
      const { [this.me]: old, ...rest } = st.unsavedCosts ?? {};
      if (!mine && !old) return st;
      const { unsavedCosts: _, ...s } = st, all = mine ? { ...rest, [this.me]: mine } : rest;
      return Object.keys(all).length ? { ...s, unsavedCosts: all } : s;
    });
  }

  // "gone" when the agent was removed meanwhile: no file is made for one that isn't there.
  async save(a, runs, look) {
    const path = costsPath(this.home(), a), lock = costsLock(this.home(), a);
    const held = await this.exec("sh", ["-c", TAKE, "sh", lock, "50"], { timeout: 20000 });
    if (held.code === 3) return "gone";
    if (held.code !== 0) throw new Error("its costs are being saved elsewhere");
    try {
      const agents = await this.readTextFile(agentsPath(this.home(), a.ws)).then(parseAgentsFile, () => null);
      const own = agents?.agents?.find((x) => x.id === a.id && x.gen === a.gen) ?? null;
      if (agents && !agents.corrupt && agents.agents.length + agents.retired.length && !own) return "gone";
      // Whoever follows its tasks knows it by its name alone; since when it's there says which reads are its own.
      if (own) a = { ...a, created: own.created };
      for (let i = 1; ; i++) {
        try { await this.write(a, path, runs, look); return "saved"; }
        catch (e) { if (i >= TRIES) throw e; }
      }
    } finally { await this.exec("sh", ["-c", 'chmod 600 "$2" 2>/dev/null; rm -rf "$1"', "sh", lock, path]).catch(() => {}); }
  }
  async write(a, path, runs, look) {
    const now = this.clock();
    let text = null, got;
    try { text = await this.readTextFile(path); got = parseCosts(text); }
    // Any other error is thrown: the run is kept and tried again, and the file is left alone.
    catch (e) { if (!notText(e)) throw e; got = { corrupt: "not text" }; }
    if (got?.corrupt) {
      text = NEW_FILE(now);
      await this.sh(SET_ASIDE, path, damagedPath(this.home(), a, now), text);
      this.log(`costs: ${a.ws}/${a.id}: its file was damaged (${got.corrupt}) and is set aside`);
      got = { fresh: true, damaged: now };
    }
    if (text === null) { text = NEW_FILE(got?.damaged ?? null); await this.sh('umask 077; set -C; printf %s "$2" >"$1"', path, text); }
    // Another agent's of that name: this one starts at nothing.
    const mine = got?.file?.gen === a.gen, file = mine ? got.file : emptyCosts(a, now, got?.fresh ? got.damaged : null);
    const from = Math.min(file.reads.t, ...runs.flatMap((r) => (r.stopped ? [r.stopped.from] : [])));
    const rows = look || !mine || runs.some((r) => r.stopped) ? await this.rows(a, Math.max(from, Number(a.created) || 0)) : null;
    await this.writeTextFile(path, serializeCosts(counted(file, a, { runs, rows, now })), text);
  }
  async sh(script, ...args) { const r = await this.exec("sh", ["-c", script, "sh", ...args]); if (r.code !== 0) throw new Error(String(r.stderr ?? "").trim().split("\n")[0] || `exit ${r.code}`); }
  // null when the log can't be read: it's looked at again next time.
  async rows(a, from) {
    const r = await this.exec("sh", ["-c", ROWS, "sh", `${this.home()}/${CONNECTORS_DIR}/${a.ws}/usage.jsonl`, a.id, String(from)], { timeout: 20000 }).catch(() => ({ code: 1 }));
    if (r.code !== 0) return null;
    return String(r.stdout ?? "").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  }
}
