// Which session holds which conversation: now, and written down for good in ~/.herdr/resume/origins (herdr-ws-resume has
// its format). It goes by the program in front of a terminal, and where that doesn't say it, it's "unknown", never a guess
// by folder:
//
//   Claude       its own record of that process, ~/.claude/sessions/<pid>.json
//   Codex        the conversation's file that process, or one it started, holds open to write, when it's only one, and of two the one
//                whose last words stand on its screen (chatlive.js which()), for as long as that's seen
//   Pi           its note in ~/.herdr/agents/<core>/<terminal>.json, written by that process
//   Antigravity  the launcher's note, ~/.herdr/resume/<core>/<terminal>.session, when it's that process's
//   Grok, OpenCode and any other: unknown
//
// Two kinds of line are added to origins, with nine fields as all have there:
//   <ms> in  <terminal> <agent> <conversation> <workspace or -> <made> - -   it began, or its session moved there
//   <ms> out <terminal> <agent> <conversation> <workspace or -> <made> - -   it ended there, in that workspace

import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { agyNew } from "./chatwhere.js";
import { originsOf, whoBegan, heldBy, placeAt, agentIn } from "./originfacts.js";
import { Owed } from "./owed.js";

const APART = 1000;           // ms between two looks at all sessions
const CODEX = 10000;          // how old what's known of a Codex may get while its program is the same
const CALM = 600000;          // the same with no phone there (calm), for one that's sure; and how long a program's own words are kept then
const SHOWN = 3000;           // how long it counts which of two its screen showed: that's looked at each second
const SEARCH = 10000;         // how often a conversation's file is looked for in every folder
const EARLY = 5000;           // clocks, and the order of writes
const LATE = 120000;          // a launcher's line and this file's own of the same time (one look a minute, with no phone there)
const MOST = 8 * 1024 * 1024; // of a conversation nobody read yet
const LAUNCHER = 60000;       // the launcher looks for half of this for what a new session is called, and writes its line then
const START = new Set(["session", "start", "run", "person", "unattended"]);
const NAMES = { "claude-code": "claude", claude: "claude", codex: "codex", pi: "pi", antigravity: "agy", agy: "agy" };
const ID = /^[0-9A-Za-z][0-9A-Za-z-]*$/;
const UNKNOWN = { conv: null, is: "unknown" }, NONE = { conv: null, is: "none" };

const sitOf = (id, made) => `${id}\n${made}`;
const idOf = (conv) => conv.slice(conv.indexOf(":") + 1), agentOf = (conv) => conv.slice(0, conv.indexOf(":"));
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const run = (file, args, timeout = 5000) => new Promise((done) => execFile(file, args, { timeout, maxBuffer: 32e6, env: { LC_ALL: "C" } }, (e, out) => done(e?.killed ? "" : String(out ?? "")))); // lsof fails when one of several is gone, and says the others all the same. One that took too long said only a part

// Whether an Antigravity's note is its running process's, from that process's `ps -o lstart=,args=` line: the note was
// written since the process started (one that ended in that terminal leaves its note behind), or it was started with that
// conversation. A copy of ws-agents/statfacts.js agyOwns(): what runs for a phone is a copy of ws-switcher, without ws-agents.
export function agyOwns(psLine, notedAt, id) {
  const m = /^\s*(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(.*)$/.exec(String(psLine ?? ""));
  if (!m || !id) return false;
  const started = Date.parse(m[1]);
  if (started > 0 && notedAt >= started) return true;
  const args = ` ${m[2].trim()} `;
  return args.includes(` --conversation ${id} `) || args.includes(` --conversation=${id} `);
}

// The folders a conversation's file names as its own, as the reader has them (scan.js): Claude's lines with the id right
// behind the folder, Codex's own two kinds of line.
export function foldersOf(text, agent) {
  const out = new Set(), add = (s) => { try { const f = JSON.parse(`"${s}"`); if (f.startsWith("/")) out.add(f); } catch {} };
  if (agent === "claude") for (const m of text.matchAll(/"cwd":"((?:[^"\\]|\\.)*)","sessionId":/g)) add(m[1]);
  if (agent === "codex") for (const l of text.split("\n")) if (/"type":"(session_meta|turn_context)"/.test(l.slice(0, 200))) { try { const f = JSON.parse(l).payload?.cwd; if (typeof f === "string") out.add(f); } catch {} }
  return [...out];
}

// A file from a line's start on, or null: that's too much of it, or it can't be read. Where no line starts, it isn't the file it was.
function tail(file, from, to) {
  if (to - from > MOST) return null;
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const at = Math.max(0, from - 1), b = Buffer.alloc(to - at), n = fs.readSync(fd, b, 0, b.length, at);
    if (from > 0 && b[0] !== 10) return tail(file, 0, to);
    return b.toString("utf8", from > 0 ? 1 : 0, n);
  } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

export class Holds {
  // stand(): sessions.js stand() of this moment. at(terminal, made): the id of the workspace it's in now, or was when it ended a moment ago, null: none, undefined: that isn't known.
  // seat(terminal, made): what will say it later, late(seat): what it says. isRead(conv): whether the reader has a row for it that's still true.
  // readTo(conv, file): how much of its file the reader has read. seen(conv): all files of it and its sub-agents as they were
  // read, a Map file -> [size, time].
  // root(conv): the conversation a sub-agent's belongs to. began(conv): when one that's read began. onChange(): who holds what is different.
  constructor({ engine, home, where = () => () => null, stand = () => ({ at: where(), seat: () => null, late: () => null }), isRead = () => true, readTo = () => 0, seen = () => new Map(), root = (c) => c, began = () => null, onChange = () => {}, log = () => {}, ask = run, env = process.env }) {
    Object.assign(this, { engine, home, stand, isRead, readTo, seen, root, began, onChange, log, ask, n: 0, ledN: 0, unsaid: [], waits: new Map(), begun: new Map(), begunN: 0, lit: 0, by: new Map(), list: [], codex: new Map(), codexN: 0, calm: false, words: new Map(), table: null, opens: null, screens: new Map(), files: new Map(), read: new Map(), lookedAt: 0, agains: 0 });
    this.claudeDir = env.CLAUDE_CONFIG_DIR || `${home}/.claude`;
    this.file = `${home}/.herdr/resume/origins`;
    this.owed = new Owed(`${home}/.herdr/phone/owed.json`, log);
  }
  // herdr-core's name for this engine, as its notes have it.
  get core() { return path.basename(this.engine.socket() ?? "").replace(/\.sock$/, "") || "default"; }

  // --- one session ---

  // Asked fresh, right before something is typed: { conv, is: "sure" | "none" | "unknown" }. The bare truth, for the
  // worker alone: whether a phone may hear of it is ties.may()'s to say. For Codex, Antigravity and Pi "sure" can be behind
  // until the next message: after /clear or /new a Codex still holds the old one's file. So whoever types looks at the
  // screen too.
  async now(id, made) {
    for (let i = 0; i < 2; i++) {
      const t = this.engine.terminals.get(id), front = t?.front;
      if (!t?.live || t.made !== made) return UNKNOWN;
      const { conv, is } = await this.of1(t, true), then = this.engine.terminals.get(id);
      if (then?.live && then.made === made && then.front === front) return is === null ? UNKNOWN : { conv, is };
    }
    return UNKNOWN;
  }
  // { conv, is, file, at: the folders it's in now }. is null: no agent.
  async of1(t, fresh = false) {
    const word = NAMES[t.coder] ?? (t.coder ? "other" : NAMES[t.status?.app] ?? (t.status?.state ? "other" : null));
    if (word === null) return { conv: null, is: null };
    if (!t.front || word === "other") return UNKNOWN;
    let r = UNKNOWN;
    try { r = await this[`${word}_`](t, fresh); } catch (e) { this.log("which conversation a session holds:", String(e?.code ?? e?.name)); }
    const at = [...new Set([...(r.at ?? []), t.folder].filter((f) => f?.startsWith("/")))];
    return { ...r, ...(r.conv && { conv: this.root(r.conv), at }), ...(r.all && { all: r.all.map((x) => ({ ...x, conv: this.root(x.conv), at })) }) };
  }
  claude_(t, fresh) {
    const r = json(`${this.claudeDir}/sessions/${t.front}.json`);
    // One left behind by an older process with the same number is older than this terminal.
    if (r?.pid !== t.front || !ID.test(r.sessionId ?? "") || !(r.startedAt >= t.made - EARLY)) return UNKNOWN;
    const conv = `claude:${r.sessionId}`, file = this.transcript(r.sessionId, r.cwd, fresh);
    return file || this.wrote(conv) ? { conv, is: "sure", file, at: [r.cwd] } : NONE;
  }
  // Whether a conversation ever had a file. Then something was asked in it, also while that file is on its way to another folder or gone:
  // "none" would say of one that's held back that it's a new one.
  wrote(conv) { return Boolean(this.files.get(idOf(conv))?.wrote) || this.seen(conv).size > 0; }
  // Claude keeps a conversation in a folder named after the one it began in, and there's no file before something is asked. One that isn't
  // where it was, or that's asked for fresh, is looked for in every folder at once.
  transcript(id, cwd, fresh = false) {
    const had = this.files.get(id), root = `${this.claudeDir}/projects`, name = `${id}.jsonl`;
    if (had?.file && isFile(had.file)) return had.file;
    const near = `${root}/${String(cwd ?? "").replace(/[^A-Za-z0-9]/g, "-")}/${name}`;
    let file = isFile(near) ? near : null, at = had?.at ?? 0;
    if (!file && (fresh || had?.file || Math.abs(Date.now() - at) >= SEARCH)) {
      at = Date.now();
      try { for (const d of fs.readdirSync(root)) if (isFile(`${root}/${d}/${name}`)) { file = `${root}/${d}/${name}`; break; } } catch {}
    }
    this.files.set(id, { file, at, wrote: Boolean(file || had?.wrote) });
    return file;
  }
  // What a Codex holds is only asked for every CODEX, but anew when its turn or its state is another one, each second for a while when it
  // works and holds nothing yet, and when the reader has found a Codex conversation it didn't know (again()): that one may be this
  // session's, also behind /clear, where it holds the one before until then, and when it says nothing of its state.
  async codex_(t, fresh) {
    const r = await this.codexHeld(t, fresh), one = r.all && this.shownOf(t);
    // It's still said that it holds the others, too: one of them may be shown again before anything is written.
    return one ? { conv: one, is: "sure", file: r.all.find((x) => this.root(x.conv) === one)?.file ?? null, all: r.all } : r;
  }
  // Which of the two its screen shows, by whoever looks at it. null: that can't be told. It's no fact of its own: after /resume nothing is
  // written until the next message, so it counts only while it's seen again and again, and whoever types looks once more.
  shows({ id, made }, conv) {
    const t = this.engine.terminals.get(id), was = t ? this.shownOf(t) : null;
    if (conv && t?.made === made) this.screens.set(id, { made, front: t.front, conv, at: Date.now() }); else this.screens.delete(id);
    if (was !== (t ? this.shownOf(t) : null)) this.again();
  }
  shownOf(t) {
    const s = this.screens.get(t.id);
    return s && s.made === t.made && s.front === t.front && Math.abs(Date.now() - s.at) < SHOWN && this.several(t.id, t.made).includes(s.conv) ? s.conv : null;
  }
  async codexHeld(t, fresh) {
    const had = this.codex.get(t.id), now = `${t.front} ${t.made} ${t.turn} ${t.status?.state}`, at = Date.now(), n = this.codexN, same = had?.now === now, since = same ? had.since : at;
    const waits = t.status?.state === "working" && had?.r.is !== "sure" && !had?.r.all && Math.abs(at - since) < CODEX;
    // With no phone there one that's sure stands while its program, its turn and its state do: only what isn't is asked for each time.
    const age = this.calm && had?.r.is === "sure" ? CALM : CODEX;
    if (!fresh && !waits && same && had.n === n && Math.abs(at - had.at) < age) return had.r;
    const r = await this.codexNow(t, fresh);
    this.codex.set(t.id, { made: t.made, now, since, n, at, r });
    return r;
  }
  // Every program and who started it, once for all sessions of one look.
  programs(fresh) { const ask = () => this.ask("/bin/ps", ["-axo", "pid=,ppid="]); return fresh ? ask() : (this.table ??= ask()); }
  // What these programs hold open, as lsof prints it: those that are asked for in the same turn go in one lsof.
  async open(pids, fresh) {
    const ask = (of) => this.ask("/usr/sbin/lsof", ["-nP", "-Fan", "-p", of.join(",")]);
    if (fresh) return ask(pids);
    const all = (this.opens ??= { pids: [], said: new Promise((done) => setImmediate(() => { const { pids: of } = this.opens; this.opens = null; ask(of).then(done, () => done("")); })) });
    all.pids.push(...pids);
    const said = await all.said, mine = new Set(pids);
    if (all.pids.length === pids.length) return said;
    return said.split(/^(?=p\d+$)/m).filter((part) => mine.has(/^p(\d+)$/m.exec(part)?.[1])).join("");
  }
  async codexNow(t, fresh) {
    const programs = await this.programs(fresh);
    if (!programs) return UNKNOWN; // on a busy Mac: then nobody knows whether a child of it holds one
    const up = programs.split("\n").map((l) => l.trim().split(/\s+/)), pids = [String(t.front)];
    for (let i = 0; i < pids.length; i++) for (const [pid, of] of up) if (of === pids[i] && !pids.includes(pid)) pids.push(pid);
    const out = await this.open(pids, fresh), found = new Map();
    if (!out) return UNKNOWN;
    let how = "";
    for (const l of out.split("\n")) {
      if (l[0] === "f") how = "";
      if (l[0] === "a") how = l.slice(1);
      // As it starts it looks through older ones, each open for some 100 ms and only to read. Its own it has open to write as well.
      if (how === "r") continue;
      // Once somebody went back to an earlier message it goes on in <its id>_<another id>.jsonl, and holds that one alone.
      const m = /^n(\/.*\/rollout-[^/]*-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:_[0-9a-f-]{36})?\.jsonl)$/.exec(l);
      if (m) found.set(m[2], m[1]);
    }
    const all = [...found].map(([id, file]) => ({ conv: `codex:${id}`, file }));
    if (all.length === 1 && !isSub(all[0].file)) return { ...all[0], is: "sure" };
    // After /resume it holds the one before as well, for up to a minute after /clear too, and with a helper on its screen that one's:
    // which of them is shown can't be told from that. They're all held by it, for whoever asks what may be seen.
    if (all.length) return { ...UNKNOWN, all };
    return t.turn === 0 && t.status?.state !== "working" ? NONE : UNKNOWN;
  }
  pi_(t) {
    const r = json(`${this.home}/.herdr/agents/${this.core}/${t.id}.json`), id = r?.status?.session_id, file = r?.status?.session_file;
    if (r?.agent !== "pi" || r.pid !== t.front || !ID.test(id ?? "")) return UNKNOWN;
    const conv = `pi:${id}`, there = typeof file === "string" && isFile(file);
    if (there) this.files.set(id, { file, at: Date.now(), wrote: true });
    return there || this.wrote(conv) ? { conv, is: "sure", file: there ? file : null } : NONE;
  }
  // When an Antigravity's program started, and with what: that stays while it runs.
  async startOf(t, fresh) {
    const had = this.words.get(t.id), now = `${t.front} ${t.made}`, at = Date.now();
    if (!fresh && this.calm && had?.now === now && Math.abs(at - had.at) < CALM) return had.line;
    const line = (await this.ask("/bin/ps", ["-ww", "-o", "lstart=,args=", "-p", String(t.front)])).trim();
    if (line) this.words.set(t.id, { now, at, line }); else this.words.delete(t.id);
    return line;
  }
  async agy_(t, fresh) {
    const dir = `${this.home}/.herdr/resume/${this.core}`, at = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return null; } };
    const noted = at(`${dir}/${t.id}.session`), line = await this.startOf(t, fresh);
    if (noted !== null) {
      const [id, said] = fs.readFileSync(`${dir}/${t.id}.session`, "utf8").split("\n"), home = `${this.home}/.gemini/antigravity-cli`;
      if (ID.test(id ?? "") && agyOwns(line, noted, id)) {
        const file = [said, `${home}/brain/${id}/.system_generated/logs/transcript.jsonl`].find((f) => f?.startsWith(`${home}/`) && !f.includes("/../") && isFile(f));
        return { conv: `agy:${id}`, is: "sure", file: file ?? null, named: await this.agyNamed(id, file) };
      }
    }
    // Its hook notes the first thing asked. Whether it has the hook at all, only the launcher's note of this start says.
    const started = Date.parse(/^\s*(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s/.exec(line)?.[1] ?? ""), launched = at(`${dir}/${t.id}.cmd`);
    return started > 0 && launched !== null && Math.abs(launched - started) < 60000 ? NONE : UNKNOWN;
  }

  // The folders of one that the reader hasn't read, or has as a stub alone: its file has none, only Antigravity's list. It names a
  // conversation some seconds after it began, and one behind /clear maybe never, and one without a title is a stub in History: it
  // would have no chat for as long. null: the list doesn't say it either.
  agyNamed(id, file) { return !file || this.isRead(`agy:${id}`) ? null : agyNew(this.home, id).catch(() => null); }

  // --- all of them ---

  held() { return this.list; }
  // After /resume a Codex holds the files of both conversations, and which one it shows only its screen tells: all of them, as
  // that session was asked last, or none when it's no such case.
  several(id, made) { const h = this.codex.get(id); return h && h.made === made && h.r.all ? [...new Set(h.r.all.map((x) => this.root(x.conv)))] : []; }
  // What a session's record says of it, before the rule: { conv, is }.
  at(id) { return this.by.get(id) ?? null; }
  // The sessions that hold one now.
  of(conv) { return this.list.filter((h) => { const s = this.by.get(h.id); return h.conv === conv && s?.is === "sure" && s.conv === conv; }).map((h) => ({ id: h.id, made: h.made })); }
  // Every agent's session again, at most once a second.
  async look(now = Date.now()) {
    if (this.looking) return this.looking;
    if (Math.abs(now - this.lookedAt) < APART) return;
    this.lookedAt = now;
    this.looking = this.lookNow().catch((e) => this.log("which session holds what:", String(e?.stack ?? e).slice(0, 1000))).finally(() => { this.looking = null; });
    return this.looking;
  }
  // The first look since the engine answered.
  async ready() { if (this.engine.state === "running" && this.seenEra !== this.engine.era) { this.lookedAt = 0; await this.looking; await this.look(); } }
  // Which of them the reader has read is different: whoever waits for ready() gets a new look, also when one is on its way that began
  // before. codex: it found a Codex conversation it didn't know.
  again(codex = false) { this.seenEra = null; this.agains++; if (codex) this.codexN++; }
  async lookNow() {
    const { engine, agains } = this, era = engine.era;
    if (engine.state !== "running" || !engine.spaces) return this.set(new Map(), []);
    // Another machine's ("name/t7") aren't this Mac's.
    const live = [...engine.terminals.values()].filter((t) => t.live && !t.id.includes("/"));
    this.table = null;
    const found = await Promise.all(live.map((t) => this.of1(t))), by = new Map(), list = [];
    if (engine.state !== "running" || engine.era !== era) return;
    live.forEach((t, i) => {
      const r = found[i];
      if (r.is === null) return;
      by.set(t.id, { made: t.made, conv: r.conv, is: r.is });
      const seen = new Set();
      for (const x of r.all ?? (r.is === "sure" ? [r] : [])) if (!seen.has(x.conv)) { seen.add(x.conv); list.push({ conv: x.conv, id: t.id, made: t.made, parent: t.parent, parentMade: engine.terminals.get(t.parent)?.made ?? null, file: x.file ?? null, at: x.at, ...this.unread(x) }); }
    });
    for (const m of [this.codex, this.screens, this.words]) for (const id of m.keys()) if (!by.has(id)) m.delete(id);
    const ids = new Set(list.map((h) => h.conv.slice(h.conv.indexOf(":") + 1)));
    for (const id of this.files.keys()) if (!ids.has(id) && Math.abs(Date.now() - this.files.get(id).at) > 60000) this.files.delete(id);
    for (const c of this.read.keys()) if (!list.some((h) => h.conv === c)) this.read.delete(c);
    if (agains === this.agains) this.seenEra = era;
    this.set(by, list);
    this.writeDown(by, list);
  }
  set(by, list) {
    const text = JSON.stringify([[...by], list]);
    this.by = by;
    this.list = list;
    if (text === this.text) return;
    this.text = text;
    this.n++;
    this.onChange();
  }
  // Of one the reader hasn't read yet: the folders it names itself, and when it began. None while its file is too long to
  // read here: then it waits for the reader. Of one that has only gone on since it was read, only what's new is read. Only
  // Claude's and Codex's files say them all: of the others only when it began is said, for startedBy(), and Antigravity's folders when its list has them (agyNamed()). size: of the file, so that it's asked for again once it's another one (histread.js). more: something else of it is new too, a sub-agent, say.
  unread({ conv, file, at, named = null }) {
    if (this.isRead(conv)) return {};
    const agent = conv.slice(0, conv.indexOf(":"));
    let st;
    try { st = fs.statSync(file); } catch { return {}; }
    if (agent !== "claude" && agent !== "codex") return { size: st.size, began: Math.trunc(st.birthtimeMs), ...(named && { folders: [...new Set([...named, ...at])] }) };
    let r = this.read.get(conv);
    if (r?.size !== st.size || r.file !== file) {
      const from = this.readTo(conv, file), text = tail(file, from <= st.size ? from : 0, st.size);
      if (text === null) return { size: st.size };
      r = { size: st.size, file, folders: [...new Set([...foldersOf(text, agent), ...at])], began: Math.trunc(st.birthtimeMs), twin: false, twinAt: 0 };
      this.read.set(conv, r);
    }
    return { size: r.size, folders: r.folders, began: r.began, ...(this.others(conv, r) && { more: true }) };
  }
  // Whether anything but that file is new of a conversation: another file isn't as it was read, or wasn't there then. Claude
  // goes on in a second one where it's taken up from another folder, and its sub-agents have their own.
  others(conv, r) {
    const seen = this.seen(conv), list = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };
    for (const [f, [size, time]] of seen) { if (f === r.file) continue; const st = fs.statSync(f, { throwIfNoEntry: false }); if (st?.size !== size || st.mtimeMs !== time) return true; }
    if (!conv.startsWith("claude:")) return false;
    const id = conv.slice(7), root = `${this.claudeDir}/projects`, anew = (dir, begins = "") => list(dir).some((n) => n.startsWith(begins) && n.endsWith(".jsonl") && !seen.has(`${dir}/${n}`));
    const subs = (dir) => { const own = `${dir}/${id}/subagents`; return anew(own) || list(`${own}/workflows`).some((w) => anew(`${own}/workflows/${w}`, "agent-")); };
    if (subs(path.dirname(r.file))) return true;
    // All of Claude's folders are only looked through now and then.
    if (Math.abs(Date.now() - r.twinAt) >= SEARCH) {
      r.twinAt = Date.now();
      r.twin = list(root).some((d) => { const f = `${root}/${d}/${id}.jsonl`; return (f !== r.file && !seen.has(f) && isFile(f)) || subs(`${root}/${d}`); });
    }
    return r.twin;
  }

  // --- for good ---

  // What origins says, read again only when it changed: { n, facts, tenures, seen }. tenures: conv, terminal, made -> where
  // it was last, and whether it's still open. One that isn't there says nothing. One that can't be read now (too many files
  // are open, say) says what it said last, and before that null: then nobody knows who began what. dark: why, while that's so.
  ledger() {
    let stamp = "none", text = "";
    try {
      const s = fs.statSync(this.file, { bigint: true });
      stamp = `${s.ino} ${s.mtimeNs} ${s.size}`;
      if (this.led?.stamp !== stamp) text = fs.readFileSync(this.file, "utf8");
    } catch (e) {
      if (e.code !== "ENOENT") {
        if (this.dark !== e.code) this.log("origins can't be read:", String(e.code));
        this.dark = e.code;
        return this.led ?? null;
      }
      stamp = "none";
    }
    this.dark = null;
    this.lit = Date.now();
    if (this.led?.stamp === stamp) return this.led;
    const facts = originsOf(text), tenures = tenuresOf(text), above = new Map();
    for (const l of text.split("\n")) { const f = l.split("\t"); if (f[1] === "session" && f.length === 9 && f[4] && f[5] && f[5] !== "-") above.set(f[4], f[5]); }
    return (this.led = { stamp, n: ++this.ledN, facts, tenures, last: lastOf(facts, tenures), above, starters: startersOf(facts, tenures) });
  }
  // As ties.js asks it, or null while the ledger can't be read. began(rows): who began each, as whoBegan() says it, also of
  // starters that aren't among the rows any more; and of one whose starter's terminal is known, `sat`: satAt(). since: when it
  // could be read last, while it can't be, else null. names(conv): whether it had a line with that id then.
  origins() {
    const l = this.known(), led = this.led;
    return l && { n: l.n, began: (rows) => beganBy(rows, l), parent: (id) => l.above.get(id) ?? null, since: this.dark ? this.lit : null, names: (conv) => (led.convs ??= new Set(led.facts.lines.map((e) => e.conv))).has(conv) };
  }
  // Everything that ever held one: { conv, terminal, made, ws } by this file's own lines, { conv, terminal, made: null, place }
  // by the launcher's, where only that knows of it.
  last() { return this.known()?.last ?? null; }
  // The workspace a session was written down in last, whichever conversation it held then, or null. undefined while the ledger
  // could never be read: then nobody knows.
  stoodIn(id, made) {
    const l = this.known();
    if (!l) return undefined;
    if (!l.stood) { l.stood = new Map(); for (const x of [...l.tenures.values()].sort((a, b) => a.to - b.to)) if (x.ws) l.stood.set(`${x.terminal}\n${x.made}`, x.ws); }
    return l.stood.get(`${id}\n${made}`) ?? null;
  }
  // Where the last one with that address was: { ws (null: in none), made }, or null when nothing was written down.
  lastIn(id) {
    const l = this.known();
    if (l && !l.lastIn) { l.lastIn = new Map(); for (const x of l.tenures.values()) if (!(l.lastIn.get(x.terminal)?.to > x.to)) l.lastIn.set(x.terminal, x); }
    return l?.lastIn.get(id) ?? null;
  }

  // What was owed to the ledger when this program ended last, taken over once. False while that can't be read: nobody knows then.
  load() {
    if (this.loaded) return true;
    const o = this.owed.read();
    if (!o) return false;
    for (const [line, byMade, at] of o.begun) {
      const [made, , id, agent, conv, from, by] = line.split("\t"), b = { conv: `${agent}:${conv}`, id, made: Number(made), from: from === "-" ? null : from, line, by, byMade, at, written: false };
      if (Number.isFinite(b.made) && !this.begun.has(b.conv)) { this.begun.set(b.conv, b); this.begunN++; }
    }
    for (const w of o.waits) this.waits.set(sitOf(w.id, w.made), w);
    this.unsaid = [...o.lines.filter((l) => tenuresOf(l).size), ...this.unsaid];
    return (this.loaded = true);
  }
  keep() { if (this.loaded) this.owed.keep({ begun: [...this.begun.values()].filter((b) => !b.written).map((b) => [b.line, b.byMade, b.at]), lines: this.unsaid, waits: [...this.waits.values()] }); }

  // The ledger, and with it the lines that aren't in it yet (`unsaid`): the file couldn't be read or written when they were due, or
  // it isn't known in which workspace the session was (`waits`). They count all the same, and go in, with their own times, as soon
  // as it can and is. So do those of `begun`. Null while it never could be read.
  known() {
    const l = this.ledger();
    if (!this.load()) return null;
    const lines = this.unsaid, begunN = this.begunN;
    if (!l || (!lines.length && !this.begun.size)) return l;
    if (this.both?.of !== l || this.both.lines !== lines || this.both.begunN !== begunN) {
      const tenures = tenuresOf(lines.join("\n"), new Map(l.tenures)), starts = [...this.begun.values()].filter((b) => !this.saysWho(b)), facts = starts.length ? originsOf(starts.map((b) => b.line).join("\n"), l.facts) : l.facts;
      this.both = { of: l, lines, begunN, led: { tenures, last: lastOf(facts, tenures), starters: startersOf(facts, tenures), n: ++this.ledN, facts, above: new Map([...l.above, ...starts.filter((b) => b.from).map((b) => [idOf(b.conv), b.from])]) } };
    }
    return this.both.led;
  }
  // Who started a session, where the ledger doesn't say it: the launcher writes that, but what's started without it has no line,
  // and neither has one of a time when nobody could write. The engine knows as long as the session is there. So of one that began in
  // a session that another one started a line is made as the launcher's is (`begun`): it counts at once, and is written down when
  // the launcher didn't write its own within a minute, or as soon as it or its starter has ended. Until then it's in owed.json, from
  // the first look on: this program may end too. A launcher's line that comes after that says the same.
  startedBy(by, list) {
    const now = Date.now(), tenures = [...(this.known()?.tenures.values() ?? [])];
    for (const h of list) {
      if (!h.parent || this.begun.has(h.conv) || !((this.began(h.conv) ?? h.began) >= h.made - EARLY) || this.saysWho(h)) continue;
      // Its session may hold another conversation by now than when it started this one, since a second ago. So the one it holds is
      // named only when no other was ever seen in it. Else its terminal and the time say it, as for the launcher's lines.
      const p = by.get(h.parent), sat = tenures.filter((x) => x.terminal === h.parent && x.made === h.parentMade);
      const from = p?.is === "sure" && (!sat.length || sat.every((x) => x.conv === p.conv)) ? idOf(p.conv) : null, line = joined([h.made, "session", h.id, agentOf(h.conv), idOf(h.conv), from ?? "-", h.parent, "-", "-"]);
      if (line) { this.begun.set(h.conv, { conv: h.conv, id: h.id, made: h.made, from, line, by: h.parent, byMade: h.parentMade, at: now, written: false }); this.begunN++; }
    }
    this.due(now);
  }
  // Writes down those of `begun` that are due.
  due(now = Date.now()) {
    if (this.dark || !this.led) return;
    const { engine } = this, ended = (id, made) => { const t = engine.terminals.get(id); return !t?.live || t.made !== made; };
    for (const b of this.begun.values()) {
      if (this.saysWho(b)) { this.begun.delete(b.conv); this.begunN++; } // the launcher's, or this one now that it's in there
      else if (!b.written && (Math.abs(now - b.at) >= LAUNCHER || (engine.state === "running" && (ended(b.id, b.made) || ended(b.by, b.byMade))))) b.written = this.add(b.line);
    }
  }
  // The engine told of a change: a session may have ended. It isn't left to the next look, a wipe may come before that.
  moved() { if (this.begun.size) { this.ledger(); this.due(); this.keep(); } }
  // Whether the ledger says how the agent in that terminal, or that conversation, was started.
  saysWho({ id, made, conv }) {
    const l = this.led;
    if (!l) return false;
    l.starts ??= new Set(l.facts.lines.filter((e) => e.conv && START.has(e.kind)).map((e) => e.conv));
    return l.starts.has(conv) || (l.facts.terminals.get(id) ?? []).some((e) => START.has(e.kind) && e.at >= made - EARLY);
  }
  writeDown(by, list) {
    this.ledger();
    if (!this.load()) return;
    const stand = this.stand(), { at: where } = stand;
    this.settle(stand);
    this.startedBy(by, list);
    const led = this.known(), tenures = led?.tenures ?? tenuresOf(this.unsaid.join("\n")), now = Date.now();
    const key = (h) => `${h.conv}\n${h.id}\n${h.made}`, held = new Map(list.map((h) => [key(h), h])), lines = [];
    for (const [k, h] of held) {
      const was = tenures.get(k), ws = where(h.id, h.made);
      if (ws === undefined && (!was?.open || this.waits.has(sitOf(h.id, h.made)))) this.wait(h.id, h.made, stand);
      if (!was?.open || (ws && ws !== was.ws)) lines.push(lineOf([now, "in", h.id, h.conv, ws ?? was?.ws, h.made]));
    }
    for (const [k, x] of tenures) {
      if (!x.open || held.has(k)) continue;
      const s = by.get(x.terminal);
      // While that session can't say what it holds, it may well be this one still.
      if (s?.made === x.made && s.is === "unknown") continue;
      // It may have been moved right before it ended.
      const ws = where(x.terminal, x.made);
      if (ws === undefined) this.wait(x.terminal, x.made, stand);
      lines.push(lineOf([now, "out", x.terminal, x.conv, ws ?? x.ws, x.made]));
    }
    if (lines.some(Boolean)) this.unsaid = [...this.unsaid, ...lines.filter(Boolean)];
    if (this.unsaid.length && !this.dark) this.say();
    this.keep();
  }
  // Where a session is isn't known, because what's off can't be read, say. Its lines wait: one without its workspace would let what
  // it held be given for good. What will say it is noted at each look, for it may be moved, and be over by then.
  wait(id, made, { seat }) { const k = sitOf(id, made); this.waits.set(k, { id, made, ...(seat(id, made) ?? this.waits.get(k) ?? { chain: [] }) }); }
  // Those of which it's known now.
  settle({ late }) {
    for (const [k, w] of this.waits) {
      const ws = late(w);
      if (ws === undefined) continue;
      this.waits.delete(k);
      if (ws) this.unsaid = this.unsaid.map((l) => { const f = l.split("\t"); if (f[2] !== w.id || Number(f[6]) !== w.made) return l; f[5] = ws; return f.join("\t"); });
    }
  }
  // Writes them, in their order. What the file says already isn't said twice: before it could be read, nobody knew.
  say() {
    const lines = this.unsaid, has = new Map(this.led.tenures), left = [];
    let shut = false;
    for (const l of lines) {
      const [[k, x]] = tenuresOf(l), was = has.get(k);
      if (shut || this.waits.has(sitOf(x.terminal, x.made))) { left.push(l); continue; }
      if ((x.open ? !was?.open || (x.ws && x.ws !== was.ws) : was?.open) && !this.add(l)) { shut = true; left.push(l); continue; }
      tenuresOf(l, has);
    }
    this.unsaid = left;
    this.ledger();
    if (this.dark) this.unsaid = lines; // until the file itself has said so
  }
  add(line) {
    try { if (!this.there()) return false; fs.appendFileSync(this.file, `${line}\n`); return true; } catch (e) { if (this.why !== e.code) this.log("origins can't be written:", String(e.code)); this.why = e.code; return false; }
  }
  // The first line in it takes over what the launcher's older ledger has, once, as herdr-ws-resume does.
  there() {
    if (fs.existsSync(this.file)) return true;
    const dir = path.dirname(this.file), tmp = `${this.file}.new.${process.pid}`;
    fs.mkdirSync(dir, { recursive: true });
    try {
      try { fs.copyFileSync(`${dir}/parents`, tmp); } catch (e) { if (e.code !== "ENOENT") throw e; fs.writeFileSync(tmp, ""); }
      try { fs.linkSync(tmp, this.file); } catch (e) { if (e.code !== "EEXIST") throw e; }
    } finally { fs.rmSync(tmp, { force: true }); }
    return fs.existsSync(this.file);
  }
}

// Whether a Codex conversation is another one's sub-agent, by the first line of its file.
function isSub(file) {
  let h;
  try {
    h = fs.openSync(file, "r");
    const b = Buffer.alloc(64 * 1024), n = fs.readSync(h, b, 0, b.length, 0);
    return /"source":\{"subagent"/.test(b.toString("utf8", 0, n).split("\n")[0]);
  } catch { return false; } finally { if (h !== undefined) fs.closeSync(h); }
}

// A line of this file's own, or null when something in it can't stand in one.
function lineOf([ms, kind, terminal, conv, ws, made]) {
  return Number.isFinite(made) ? joined([ms, kind, terminal, agentOf(conv), idOf(conv), ws || "-", made, "-", "-"]) : null;
}
function joined(fields) { const f = fields.map(String); return f.some((x) => !x || /[\t\r\n]/.test(x)) ? null : f.join("\t"); }
// This file's own lines: Map "conv\nterminal\nmade" -> { conv, terminal, made, ws, open, from, to }.
// out: those they're added to.
export function tenuresOf(text, out = new Map()) {
  for (const l of String(text ?? "").split("\n")) {
    const f = l.split("\t");
    if (f.length !== 9 || (f[1] !== "in" && f[1] !== "out") || !f[2] || !f[3] || !f[4]) continue;
    const at = Number(f[0]), made = Number(f[6]);
    if (!f[0] || !Number.isFinite(at) || !Number.isFinite(made)) continue;
    const conv = `${NAMES[f[3]] ?? f[3]}:${f[4]}`, k = `${conv}\n${f[2]}\n${made}`, had = out.get(k);
    out.set(k, { conv, terminal: f[2], made, ws: f[5] !== "-" ? f[5] : had?.ws ?? null, open: f[1] === "in", from: had?.from ?? at, to: at });
  }
  return out;
}
// The conversations that began another one, by their id: conversation -> when it was seen first.
function startersOf(facts, tenures) {
  const ids = new Set(facts.lines.map((e) => e.from).filter(Boolean)), out = new Map();
  const add = (conv, at) => { if (ids.has(conv.slice(conv.indexOf(":") + 1)) && !(out.get(conv) <= at)) out.set(conv, at); };
  for (const [conv, [first]] of heldBy(facts)) add(conv, first.at);
  for (const x of tenures.values()) add(x.conv, x.from);
  return out;
}
function beganBy(rows, { facts, tenures, starters }) {
  const has = new Set(rows.map((r) => r.id)), gone = [];
  for (const [conv, began] of starters) { const i = conv.indexOf(":"), id = conv.slice(i + 1); if (!has.has(id)) gone.push({ agent: conv.slice(0, i), id, folders: [], began, parent: null }); }
  const out = whoBegan([...rows, ...gone], facts), by = new Map();
  for (const x of tenures.values()) { if (!by.has(x.terminal)) by.set(x.terminal, []); by.get(x.terminal).push(x); }
  for (const [conv, b] of out) if (b.terminal) out.set(conv, { ...b, sat: satAt({ by, facts, starts: out.starts }, b.terminal, b.at) });
  return out;
}
// What a terminal held at a moment, and what's above that: { convs, above, ws, places }. convs: the one it began last by then
// first. above: those that started its agent, and so on, as far as only terminals are known. ws: the workspaces all those
// terminals were in, and those of an automation whose run one was. One look a minute may be all that wrote it down. places: the
// launcher's word for where one was, where only that knows.
function satAt({ by, facts, starts }, terminal, at) {
  const convs = new Set(), above = new Set(), all = new Set(), places = [], been = new Set();
  for (const todo = [[terminal, at]]; todo.length;) {
    const [t, ms] = todo.shift(), k = `${t}\n${ms}`, to = been.size ? above : convs;
    if (been.has(k)) continue;
    been.add(k);
    const there = (by.get(t) ?? []).filter((x) => x.from <= ms + LATE && (x.open || x.to >= ms - LATE)).sort((a, b) => Number(a.from > ms + EARLY) - Number(b.from > ms + EARLY) || b.from - a.from);
    const ws = there.map((x) => x.ws).filter(Boolean), agent = agentIn(facts, starts, t, ms), place = ws.length ? null : placeAt(facts, t, ms);
    for (const c of [...there.map((x) => x.conv), ...agent.convs]) to.add(c);
    if (place) places.push(place);
    for (const s of agent.starts) { if (s.ws) ws.push(s.ws); if (s.from) above.add(`?:${s.from}`); if (s.by) todo.push([s.by, s.at]); }
    for (const w of ws) all.add(w);
  }
  return { convs: [...convs], above: [...above], ws: [...all], places };
}
// A line that doesn't say in which workspace takes nothing away from the launcher's, which may.
function lastOf(facts, tenures) {
  const out = [...tenures.values()], of = new Map();
  for (const x of out) { const k = `${x.conv}\n${x.terminal}`; if (!of.has(k)) of.set(k, []); of.get(k).push(x); }
  for (const [conv, seen] of heldBy(facts)) for (const { terminal, at } of seen) {
    if (of.get(`${conv}\n${terminal}`)?.some((x) => x.ws && x.made <= at + EARLY && (x.open || x.to >= at - LATE))) continue;
    const place = placeAt(facts, terminal, at);
    if (place) out.push({ conv, terminal, made: null, at, ws: null, place });
  }
  return out;
}
