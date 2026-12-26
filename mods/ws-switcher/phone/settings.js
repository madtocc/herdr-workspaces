// A workspace's settings as a phone reads them, made from the files as they are, with Herdr's window open or closed. The
// value of each one comes from setfacts.js; here it's put together with the texts' states, Specs, the accounts and the words.
//
// Each phone has a number `n` for each workspace, which grows when its answer isn't what it was. While a phone is there,
// the files an answer comes from are looked at each second, for the workspaces a phone has asked about, and when the
// answer differs the phones hear so. A file that's only written again (the order, at every visit) says nothing.

import fs from "node:fs";
import path from "node:path";
import * as F from "../specfacts.js";
import * as V from "../viewfacts.js";
import { PALETTE, MARK } from "../notif.js";
import { rowOf, groupsOf, projectsOf, projectsRead, mayRead, textFile } from "./setfacts.js";
import { opened } from "./texts.js";
import { under, covers, no } from "./homes.js";

const AGAIN = 15000;    // an answer that a phone has is made again this often: a folder came or went, an account's wait ended
const STATUS = 60000;   // how old what herdr-ws-spec said may get while none of its files changed
const RETRY = 2000;     // it's asked again so soon after it failed
const SOON = 1500;      // ms an answer waits for it, or for the lists of specs. Then it goes without, and a nudge follows
const FOLDERS = 5000;   // the longest it waits until the folders are read
const WITHIN = 10000;   // the longest it may take
const MOST = 8 << 20;   // a longer text isn't read: its size says enough
export const MAC = ["root", "folder_elsewhere", "account_add", "account_remove"]; // what only the Mac can change

const stampOf = (f) => { try { const s = fs.statSync(f, { bigint: true }); return `${s.ino} ${s.mtimeNs} ${s.size}`; } catch { return "none"; } };
const soon = (p, ms) => { let t; return Promise.race([p, new Promise((r) => { t = setTimeout(r, ms, undefined); })]).finally(() => clearTimeout(t)); };

export class Settings {
  // rows(def): the accounts (accounts.js), null when they can't be read. back(def, which, sum): what Put it back would do,
  // or null (change.js). face(phone): whether that phone asks for Face ID, null when that can't be read. phoneOf(id): its record as it is
  // now, null for one that isn't on the list. onChange(ws id): the nudge.
  constructor({ homes, gate, papers, rows = () => null, back = () => null, face = (p) => (p ? p.face !== false : null), phoneOf = () => null, log = () => {}, onChange = () => {}, times = {} }) {
    Object.assign(this, { homes, gate, papers, rows, back, face, phoneOf, log, onChange, home: homes.home, times: { again: AGAIN, soon: SOON, folders: FOLDERS, ...times }, kept: new Map(), said: new Map(), texts: new Map() });
  }
  forget() { this.kept.clear(); this.said.clear(); this.texts.clear(); }

  // --- what a phone asks ---

  async answer(ws, since, phone) {
    const k = this.of(ws.id), { all, due } = await this.fresh(ws.id);
    if (!k.phones.has(phone.id)) k.phones.set(phone.id, { n: Date.now(), print: null });
    const mine = k.phones.get(phone.id), whole = { ...all, face: this.face(phone) }, print = JSON.stringify(whole);
    k.due = due;
    if (mine.print !== print) Object.assign(mine, { print, n: mine.print === null ? mine.n : mine.n + 1 });
    return since === mine.n ? { n: mine.n, same: true } : { n: mine.n, at: Date.now(), ...whole };
  }
  of(id) { if (!this.kept.has(id)) this.kept.set(id, { phones: new Map(), stamps: null, made: Date.now(), due: Infinity, last: Promise.resolve(), dirty: false, checks: false, told: "" }); return this.kept.get(id); }
  // One is made after another, so that what's kept last is also the newest.
  fresh(id) {
    const k = this.of(id);
    return (k.last = k.last.catch(() => {}).then(() => this.make(id)));
  }

  // --- hearing of changes ---

  // Something it comes from changed that no file here says: an account's check, the lists of specs.
  touched(ws) { const k = this.kept.get(ws?.id ?? ws); if (k) { k.dirty = true; this.look(); } }
  // A file in the workspaces' folder changed. Only documents need it: how many there are is counted in folders below theirs.
  file(f) {
    const at = `${this.homes.root}/${f}`;
    for (const [id, s] of this.said) if (s.docs && under(at, s.docs)) { s.key = null; this.touched(id); }
  }
  // The files that an answer comes from, as they are now, and what's known of the others.
  stamps(def, now, world) {
    const h = `${this.home}/.herdr`, conn = `${h}/connectors`, k = this.of(def.id), told = textFile(def, "instructions", { gate: this.gate, homes: this.homes, now })?.file;
    // The file of the instructions may be on a share that doesn't answer: that one never holds up the worker.
    if (told) this.homes.real(told).then((at) => at && fs.promises.stat(at, { bigint: true })).then((s) => { k.told = s ? `${s.ino} ${s.mtimeNs} ${s.size}` : ""; }, () => { k.told = "none"; });
    return [`${def.dir}/workspace.jsonc`, `${this.homes.root}/.order.json`, `${def.dir}/BRIEF.md`, `${def.dir}/PR.md`, `${h}/AGENTS.md`, `${h}/guide/switch`, `${h}/settings.jsonc`,
      `${h}/phone/phones.json`, `${h}/phone/spelled.json`, `${h}/phone/checks.json`, ...["accounts.json", "holds.json", `${def.id}/connections.json`].map((n) => `${conn}/${n}`)].map(stampOf).concat(k.told, world).join("\n");
  }
  // Each second, and right after a file in the workspaces' folder changed.
  look(at = Date.now()) {
    if (!this.kept.size) return;
    const now = this.gate.look(), world = JSON.stringify(now.all.map((d) => [d.id, now.isOff(d.id), d.group, d.color, d.root, d.listed, d.error]));
    if (!this.homes.known(now.all)) return; // it's looked at again once they are
    for (const [id, k] of this.kept) {
      const def = now.on.find((d) => d.id === id);
      if (!def) { this.kept.delete(id); this.said.delete(id); continue; }
      const stamps = this.stamps(def, now, world);
      if (k.checks || !k.phones.size || (stamps === k.stamps && !k.dirty && at < k.due && Math.abs(at - k.made) < this.times.again)) continue;
      Object.assign(k, { stamps, dirty: false, checks: true, made: at });
      this.check(id, k).catch((e) => {
        if (e?.word === "busy") k.dirty = true; // looked at again with the next look
        else if (e?.word !== "not_there") this.log(`the settings of ${id}:`, String(e?.code ?? e?.message ?? e)); // the words of an error with a code have a path in them
      }).finally(() => { k.checks = false; });
    }
  }
  async check(id, k) {
    const { all, due } = await this.fresh(id);
    k.due = due;
    let any = false;
    for (const [p, m] of k.phones) {
      const phone = this.phoneOf(p);
      if (!phone) { k.phones.delete(p); continue; }
      const print = JSON.stringify({ ...all, face: this.face(phone) });
      if (print !== m.print) { Object.assign(m, { print, n: m.n + 1 }); any = true; }
    }
    if (any && this.kept.get(id) === k) this.onChange(id);
  }

  // --- the answer ---

  // { all: what every phone gets, due: when it changes by itself }
  // The folders may still be read for the first time, or be other ones by the time all the rest is there: then it's made anew.
  async make(id) {
    for (const from = Date.now(); ; await new Promise((r) => setTimeout(r, 50))) {
      const made = await this.once(id);
      if (made) return made;
      if (Math.abs(Date.now() - from) >= this.times.folders) throw no("busy", "the folders are still being read");
    }
  }
  // Null when its folders aren't read as they're written now.
  async once(id) {
    await this.homes.settle(() => this.gate.look().all);
    const now = this.gate.look(), def = this.gate.ws(id, now), ctx = { gate: this.gate, homes: this.homes, now };
    const accounts = def.scratch ? null : await this.accounts(def), guide = await this.guide(def, ctx);
    const waits = (accounts ?? []).map((a) => a.until).filter((t) => Number.isFinite(t) && t > Date.now()), due = Math.min(...waits, Infinity);
    if (def.error) return { all: { state: "broken", scratch: false, ...this.mistake(def), name: def.id, accounts, guide }, due };
    const text = (which) => this.text(def, which, ctx);
    if (def.scratch) return { all: { state: "ok", scratch: true, name: def.name, texts: { instructions: await text("instructions"), brief: await text("brief") }, guide }, due };
    const row = rowOf(def, now, this.homes), projects = await this.projects(def, ctx);
    if (!projects) return null;
    return { due, all: {
      state: "ok", scratch: false, name: def.name, color: { hex: row.hex, v: def.color }, colors: PALETTE.map((v) => ({ v, hex: MARK[v] })),
      group: row.group, groups: groupsOf(now, this.homes), place: row.place, hidden: row.hidden, projects,
      texts: { instructions: await text("instructions"), brief: await text("brief"), pr: await text("pr") }, guide, specs: await this.specs(def, now), accounts,
      root: def.root === this.home ? "~" : under(def.root, this.home) ? `~${def.root.slice(this.home.length)}` : def.root, mac: MAC,
    } };
  }

  // Where and what the mistake is, in the Mac's words (specfacts.js jsoncProblem) where it has some.
  mistake(def) {
    let text;
    try { text = fs.readFileSync(`${def.dir}/workspace.jsonc`, "utf8"); } catch { return { line: null, what: "it can't be read" }; }
    if (text.startsWith("\ufeff")) return { line: 1, what: "it starts with an invisible mark (a byte order mark)" };
    const p = F.jsoncProblem(text);
    return p ? { line: p.line, what: p.what } : { line: null, what: "its settings aren't in one { }" };
  }

  async projects(def, ctx) {
    await projectsRead(def.id, ctx);
    const p = projectsOf(def, ctx);
    if (!p) return null;
    const list = [];
    for (const r of p.list) list.push({ place: r.place, name: r.name, shown: r.shown, ...await this.stands(r.at), only: p.list.length === 1 });
    return { auto: p.auto, sum: p.sum, list, add: p.add.map(({ place, name }) => ({ place, name })) };
  }
  // Whether a folder is there, and is a repo. Neither is said of one on a share that doesn't answer.
  async stands(at) {
    if (await this.homes.real(at) === null) return { git: false, missing: false };
    const is = (f) => fs.promises.stat(f).then((s) => s, () => null), dir = await is(at);
    return dir?.isDirectory() ? { git: Boolean(await is(`${at}/.git`)), missing: false } : { git: false, missing: true };
  }

  // --- the texts ---

  async text(def, which, ctx) {
    const t = await this.read(def, which, ctx);
    return { state: t.state, bytes: t.bytes, at: t.at, sum: t.sum, edit: t.edit, back: await this.back(def, which, t.sum) };
  }
  // One that may not be read says the same whether it's there or not, and whatever it is.
  async read(def, which, ctx) {
    const elsewhere = { state: "unreadable", bytes: 0, at: null, sum: null, edit: "elsewhere" }, none = { state: "none", bytes: 0, at: null, sum: null, edit: true };
    const f = textFile(def, which, ctx);
    if (!f) return elsewhere;
    const at = await this.where(f.file);
    if (at) await f.look(at.real);
    if (!at || !f.may(at.real)) return elsewhere;
    if (!at.there) return none;
    const key = `${def.id} ${which}`, had = this.texts.get(key), stamp = `${at.real} ${stampOf(at.real)}`;
    if (had?.stamp === stamp) return had.t;
    let t;
    try {
      const r = await this.homes.bytes(f.file, f.may, MOST), o = opened(r.bytes);
      t = { state: o.state, bytes: o.bytes, at: Math.round(r.at), sum: o.sum, edit: o.edit };
    } catch (e) {
      if (e.word === "failed") return elsewhere;
      const s = await fs.promises.stat(at.real).catch(() => null);
      t = { ...(e.word === "too_long" ? { state: "some", edit: "long" } : { state: "unreadable", edit: "not_text" }), bytes: s?.isFile() ? s.size : 0, at: s ? Math.round(s.mtimeMs) : null, sum: null };
    }
    this.texts.set(key, { stamp, t });
    return t;
  }
  // Where a path really is, also one that isn't there: by the closest folder above it that is. null: a link to nothing, or
  // a share that doesn't answer.
  async where(file) {
    for (let d = file, rest = ""; ; rest = `/${path.basename(d)}${rest}`, d = path.dirname(d)) {
      const real = await this.homes.real(d);
      if (real === null) return null;
      const look = (f) => fs.promises.lstat(f).catch(() => null), s = await look(real);
      if (s?.isSymbolicLink() || (!s && (await look(d))?.isSymbolicLink())) return null;
      if (s) return { real: real === "/" && rest ? rest : real + rest, there: !rest };
      if (d === "/") return null;
    }
  }
  async guide(def, ctx) {
    let off = false;
    try { off = fs.readFileSync(`${this.home}/.herdr/guide/switch`, "utf8").split("\n")[0] === "off"; } catch {} // as herdr-ws-agent has it
    const { sum } = await this.read(def, "guide", ctx);
    return { on: !off, sum, back: await this.back(null, "guide", sum) };
  }

  async accounts(def) {
    try { return (await this.rows(def)) ?? null; } catch (e) { this.log(`the accounts of ${def.id} can't be read:`, e?.code ?? e?.name ?? "error"); return null; }
  }

  // --- Specs ---

  // What herdr-ws-spec status says of the workspace. It's kept while the files it comes from are the same; one that takes
  // long goes on, and what it said before stands until then, while the files are the same. null: it can't be told now.
  async status(def) {
    const s = this.said.get(def.id) ?? { key: null, at: 0, tried: 0, o: null, of: null, docs: null, runs: null };
    this.said.set(def.id, s);
    const base = () => [`${def.dir}/workspace.jsonc`, `${this.home}/.herdr/settings.jsonc`].map(stampOf).join("\n"), key = () => `${base()}\n${s.docs && under(s.docs, def.dir) ? stampOf(s.docs) : ""}`;
    if (!s.runs && (s.key !== key() || Math.abs(Date.now() - s.at) >= STATUS)) {
      const before = base();
      s.runs = this.papers.wanting(def.id, () => this.papers.ask(def.id, ["status"], Date.now() + WITHIN))
        .then((o) => { Object.assign(s, { o, of: before, docs: typeof o.docsDir === "string" ? o.docsDir : null, at: Date.now(), tried: 0 }); s.key = before === base() ? key() : null; })
        .catch((e) => {
          this.log(`Specs' settings of ${def.id}:`, String(e?.message ?? e).slice(0, 200));
          // Asked again soon, and each time it fails later.
          const again = Math.min(STATUS, RETRY * 2 ** s.tried++);
          Object.assign(s, { key: key(), at: Date.now() - STATUS + again });
          setTimeout(() => this.touched(def.id), again).unref();
        })
        .finally(() => { s.runs = null; if (s.late) { s.late = false; this.touched(def.id); } });
    }
    if (s.runs && await soon(s.runs.then(() => true), this.times.soon) !== true) s.late = true;
    return s.of === base() ? s.o : null; // what it said of files that were changed since isn't so any more
  }
  async specs(def, now) {
    const o = await this.status(def);
    if (!o) return null;
    if (o.on === false && o.why === "master") return { off: "specs" };
    if (o.configError) return { state: "broken", what: String(o.configError) };
    const style = (v) => (v === "together" ? "together" : "slices");
    return {
      on: o.on === true, kept: o.kept === true, keep: o.keep === "out" ? "out" : "in", accept: o.accept === "agent" ? "agent" : "you",
      style: { v: style(o.buildStyle), from: ["own", "every"].includes(o.buildStyleFrom) ? o.buildStyleFrom : null, every: style(o.buildStyleEvery) },
      words: { ...choiceWords(def.name), off: await this.offWords(def, now, o) },
    };
  }
  // The question before Specs is turned off, as its gear asks it. The counts are of what a phone may see; when they aren't
  // known, or a switched-off workspace's folder lies in the documents', the sentence goes without them.
  async offWords(def, now, o) {
    if (o.on === true && !this.papers.isRead(def.id)) await soon(this.papers.wanting(def.id, () => this.papers.read(def.id)).catch(() => {}), this.times.soon);
    const known = o.on === true && this.papers.isRead(def.id), { specs, decisions } = known ? this.papers.of(def, now) : { specs: [], decisions: [] }, here = (x) => x.r.agent?.state === "here";
    const docs = await this.docs(def, now, o), counts = { decisions: decisions.filter((d) => !["branch", "declined"].includes(d.r.group)).length, specs: specs.filter((s) => s.r.group !== "unreadable").length, docs };
    const row = (x) => ({ id: x.r.id, title: x.r.title, status: x.r.status, group: x.r.group, proposed_by: x.by });
    const w = V.offWords(def.name, counts, V.runningAgents(specs.map((x) => ({ ...row(x), agent: { there: here(x) } })), decisions.map(row), decisions.filter(here).map((x) => V.who(x.by)?.terminal)));
    return known && docs !== null ? w : { ...w, rest: "Nothing is deleted: its decisions, specs and documents stay where they are, and Turn on starts again with these same choices." };
  }
  async docs(def, now, o) {
    const at = typeof o.docsDir === "string" ? await this.homes.real(o.docsDir) : null;
    if (at === null || !(await mayRead(def, at, { gate: this.gate, homes: this.homes }))) return null;
    const theirs = now.all.some((d) => now.isOff(d.id) && [d.root, ...d.listed].some((f) => f && this.homes.ways(d, f).some((w) => covers(at, w))));
    return theirs ? null : Number(o.docsFound) || 0;
  }
}

// The Mac's words for each choice: the labels as Specs' gear has them (ws-specs/main.js gearPane(): change them together),
// the lines by its own rules.
export const choiceWords = (name) => ({
  keep: { in: { label: "In the repos", line: V.keepLine("in", name) }, out: { label: `Out, in ${name}'s folder`, line: V.keepLine("out", name) } },
  accept: { you: { label: "You", line: V.acceptLine("you") }, agent: { label: "The agent", line: V.acceptLine("agent") } },
  style: { slices: { label: "One slice at a time", line: V.styleLine("slices") }, together: { label: "Together on one branch", line: V.styleLine("together") } },
});
