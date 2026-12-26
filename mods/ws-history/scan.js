#!/usr/bin/env node
// ws-history's reader: the conversations your agents saved on this computer,
// newest first, as JSON. The History screen runs it (Node 20.6 or newer); you can too:
//
//   node scan.js                 JSON: { sessions: [...], counts, notes }
//   node scan.js --list          a table to read
//   node scan.js --days 365      how far back (default 90)
//   node scan.js --limit 500     at most this many whose folder is still there (default 1200)
//   node scan.js --headless      also runs nobody typed into (claude -p)
//   node scan.js --in <folder>   only what ran in that folder or below (repeat it for more)
//   node scan.js --said <agent> <file>   what that conversation's agent said last, whole:
//                                { said, outcome } (History opens a run's report with it)
//   node scan.js --only <agent>/<id>   only that conversation, with every helper and sub-agent under it
//                                (repeat it for more), whatever folder it ran in and however many there
//                                are. Only their transcripts are read: of the others it takes what
//                                the last read kept
//   node scan.js --costs --only …   what each of those cost with all that's under it, and nothing else:
//                                { costs: { "<agent>/<id>": { cost, kind, own, helpers } }, notes }.
//                                cost: US dollars, null when nothing of it has a price; own: whether its own is
//                                in that; helpers: how many under it aren't. One that isn't there has no entry
//   node scan.js --phone <folder> [--days 90] [--all]   for the Mac's part for phones (ws-switcher/phone): every
//                                conversation it knows, one JSON per line. First { gone: [conv...] }, then each row
//                                that's new or different since the last such run (--all: every row), then
//                                { done: { at, days, notes: [{ agent, why: "node" | "unreadable" }], later } }.
//                                --days is how far back it looks for ones it doesn't know yet; the others stay.
//                                <folder> keeps what it needs: index.json (its own cache, saved while it reads, so one
//                                that's ended goes on there the next time), rows.ndjson (the rows it told last) and
//                                lock. Ends with code 75 while another one reads for that folder. What's wiped
//                                meanwhile (forget.js) is left out. One that's gone while one it started is there stays
//                                as a row without a word (`removed`: its id, times and folders)
//   node scan.js --packed <folder>   counts the packed Codex conversations that --phone said "later" of (`later`: how
//                                many), and prints nothing: the next --phone tells them. It may be ended at any moment
//
// It only reads. Where it looks, each agent's own store:
//   Claude Code  ~/.claude/projects/<folder>/<session>.jsonl
//   Codex        ~/.codex/state_<n>.sqlite (its threads table)
//   Pi           ~/.pi/agent/sessions/<folder>/<time>_<session>.jsonl
//   Grok         ~/.grok/sessions/<folder>/<session>/summary.json
//   OpenCode     ~/.local/share/opencode/opencode.db (its session table)
//   Antigravity  ~/.gemini/antigravity-cli/conversation_summaries.db (less any the Agents
//                list's Wipe is still finishing: ~/.herdr/cache/agy-wiped.json), each one's
//                brain/<id>/.system_generated/logs/transcript.jsonl, and for where it
//                ran, the launcher's ~/.herdr/agy/*/*/AGENTS.md and its cache/last_conversations.json
// and two of the launcher's own notes, so a conversation is resumed as it was started
// and one that's open is gone to instead: ~/.herdr/resume/<core>/<terminal>.session
// (which terminal holds which Claude or Antigravity conversation) and
// ~/.herdr/resume/started (the command each one was started with).
//
// A transcript can be many megabytes, so only its first and last pieces are read,
// and what they said is kept in ~/.herdr/cache/history/index.json until the file changes.
// Its compactions (Claude, Pi, Antigravity) are looked for in the whole file, once:
// after that only what a transcript gained is read, since they only grow. In the same
// pass, a Claude transcript's `hc run` calls: the helpers that conversation started.
// What a Claude, Pi or Antigravity agent said last (when it ended its turn with words)
// comes from the same last piece: a row has its start (`said`, `saidMore` when there's
// more) and its outcome line (`outcome`, histfacts.js: reportOf).
//
// Which conversation started which (treefacts.js: link()): the launcher's ledger
// ~/.herdr/resume/parents (herdr-ws-resume writes it), those `hc run` calls matched to
// the conversation whose first prompt is the task, and the agents' own sub-agents:
// Claude's <session>/subagents/agent-<id>.jsonl with its .meta.json beside it (only
// those two are read, and the transcript only stat'ed), Antigravity's
// parent_conversation_id, OpenCode's parent_id and Codex's thread_spawn source. A row
// another started has `parent` (its key) and `helper` ({ name, preset }) or, for a
// sub-agent, `readonly` and `sub` ({ type }). The helpers of a conversation listed are
// listed with it, whatever folder they ran in.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { pipeline } from "node:stream/promises";
import { execFileSync } from "node:child_process";
import { claudeHead, claudeTail, piFacts, codexRow, opencodeRow, grokFacts, agyFacts, agyCwd, agyFolders, agyRow, clean, samePrompt, inside, PROVIDERS, titleOf, ago, COMPACTION, compactionOf, contextAtEnd } from "./histfacts.js";
import { hcRunCalls, ledgerOf, ledgersAsOne, link, WINDOW, EARLY, promptEnd, subRow, codexParentOf } from "./treefacts.js";
import { wipedSince, isOf, fileOf, sweep, keepStarters, LEFT } from "./forget.js";
import { fresh, rateOf, claudeKind, claudeHeadFacts, claudeAssistant, claudeUser, claudeCost, piLine, codexLine, agyLine, agyHead, totalsOf, treeTotals, turnsOf, joined } from "./totalfacts.js";

// node:sqlite says it's experimental on every import; nobody reads that here.
process.removeAllListeners("warning");
process.on("warning", () => {});

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const HOME = process.env.HOME || process.env.USERPROFILE || "";
const days = Math.max(1, Number(value("--days", 90)) || 90);
const limit = Math.max(1, Number(value("--limit", 1200)) || 1200);
const now = Date.now();
const since = now - days * 86400e3;
// --in <folder>, any number of times: a workspace's folders.
const within = args.flatMap((a, i) => (a === "--in" && args[i + 1] ? [args[i + 1].replace(/\/+$/, "") || "/"] : []));
const wanted = (cwd) => !within.length || within.some((dir) => inside(cwd, dir));
const notes = [];
// --only <agent>/<id>, any number of times: those conversations and what's under them (`asked`). `want`: the ones
// whose files are read, which grows as a read shows what's under them; null: every one.
const asked = args.flatMap((a, i) => (a === "--only" && args[i + 1] ? [args[i + 1]] : []));
const want = asked.length || flag("--costs") ? new Set(asked) : null;
// The files left unread that nothing is kept of: { key, made }, made being when they began.
let unread = [];

const HEAD = 64 << 10, MORE = 1 << 20, TAIL = 128 << 10;

function piece(fd, pos, len) {
  const buf = Buffer.alloc(len);
  const n = fs.readSync(fd, buf, 0, len, pos);
  return buf.subarray(0, n).toString("utf8");
}
const readdir = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const stat = (file) => { try { return fs.statSync(file); } catch { return null; } };
// --phone <folder>: what it told last (`before`: conv -> its line), the agents that couldn't be read this time (`bad`: agent -> why),
// the packed files that wait to be counted, and the bytes read.
const phone = flag("--phone") ? { dir: path.resolve(value("--phone", "")), before: new Map(), bad: new Map(), waiting: [], bytes: 0, held: () => true, wiped: agyWiped(), saved: { at: Date.now(), took: 0 } } : null;
if (phone) {
  if (!value("--phone", "") || value("--phone", "").startsWith("-")) { process.stderr.write("--phone needs a folder\n"); process.exit(64); }
  fs.mkdirSync(phone.dir, { recursive: true, mode: 0o700 });
  phone.held = lockIn(phone.dir);
  for (const n of LEFT) fs.rmSync(path.join(phone.dir, n), { force: true });
  try {
    for (const l of fs.readFileSync(path.join(phone.dir, "rows.ndjson"), "utf8").split("\n")) if (l) { try { phone.before.set(JSON.parse(l).conv, l); } catch { /* that one is told again */ } }
  } catch { /* nothing told yet */ }
}
// The same two for --phone, where "couldn't be read" mustn't pass for "isn't there": then its agent is a `bad` one.
const NOT_THERE = new Set(["ENOENT", "ENOTDIR"]);
const failed = (agent, e) => { if (!NOT_THERE.has(e?.code)) phone.bad.set(agent, phone.bad.get(agent) ?? "unreadable"); };
const listed = (dir, agent) => { if (!phone) return readdir(dir); try { return fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { failed(agent, e); return []; } };
const looked = (file, agent) => { if (!phone) return stat(file); try { return fs.statSync(file); } catch (e) { failed(agent, e); return null; } };
const isShut = (file) => { try { fs.statSync(file); return false; } catch (e) { return !NOT_THERE.has(e?.code); } };
// Whether a file is left out: it's older than --days. --phone goes on with every one it knows.
const old = (st, file, conv) => st.mtimeMs < since && !(phone && (cache[file] || phone.before.has(conv)));

// What a file said the last time it was read, while it hasn't changed since.
const cacheFile = phone ? path.join(phone.dir, "index.json") : path.join(HOME, ".herdr", "cache", "history", "index.json");
const SAID = 240; // letters a row keeps of the agent's last words
// Antigravity's were once kept with their blank lines, so what was left of a cut text didn't say that it was cut: read again.
const looksWhole = (e) => { const s = e?.row?.said?.replace(/\n$/, ""); return s?.length > SAID && clean(s, Infinity).length <= SAID; };
const PHONE_V = "9/1"; // --phone's own, which also has to change with the other one
let cache = {};
// Version 8 counted these before they had a rate, so without which calls were long or fast
// (addCall()'s buckets): their transcripts are read again, the rest of it is kept.
const UNPRICED_IN_8 = new Set(["claude-opus-5-6", "gpt-6.3-astra"]);
try {
  const c = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
  if (phone) { if (c.v === PHONE_V) cache = Object.fromEntries(Object.entries(c.files ?? {}).filter(([, e]) => !looksWhole(e))); }
  else if (c.v === 9) cache = c.files ?? {};
  else if (c.v === 8) cache = Object.fromEntries(Object.entries(c.files ?? {}).filter(([, e]) => !Object.keys(e?.k?.t?.by ?? {}).some((b) => UNPRICED_IN_8.has(b.replace(/@.*$/, "").replace(/\[[^\]]*\]$/, "")))));
} catch { cache = {}; }
if (phone) for (const [file, e] of packedIn(phone.dir).packed) cache[file] = e;
// What isn't looked at by a read of a few stays kept as it is.
const kept = want ? { ...cache } : {};
let dirty = false;
// read(old) gets what was kept before; a `_k` it returns (compactions()) is kept beside the row.
// key: whose file it is. With --only, one that isn't wanted is what was kept of it, also when it has grown since: which folder it
// ran in, when it began and what it was asked first stay as they are, and that's what says who started it.
function cached(file, st, key, read) {
  const old = kept[file] ?? cache[file];
  // A copy each time: link() writes on the rows, and that mustn't be kept.
  if (old && old.m === st.mtimeMs && old.s === st.size) { kept[file] = old; return old.row ? { ...old.row } : null; }
  if (want && !want.has(key)) {
    if (!old?.row) unread.push({ key, made: st.birthtimeMs });
    return old?.row ? { ...old.row } : null;
  }
  let row = null;
  try { row = read(old); } catch (e) {
    // --phone: a file that couldn't be read keeps its row from before, and is read from its start the next time.
    if (phone && e?.syscall) { failed(key.slice(0, key.indexOf("/")), e); delete cache[file]; return null; }
    row = null;
  }
  const k = row?._k ?? null;
  if (row) delete row._k;
  kept[file] = k ? { m: st.mtimeMs, s: st.size, row, k } : { m: st.mtimeMs, s: st.size, row };
  dirty = true;
  if (phone) keepSoFar();
  return row ? { ...row } : null;
}

// Whether a file is still the one of which that was kept, and only grew: what stood just before the end of the last read is still there.
const goesOn = (fd, st, was) => Boolean(was?.t) && was.off <= st.size && was.ino === st.ino && (was.off === 0 || piece(fd, Math.max(0, was.off - PROBE), Math.min(PROBE, was.off)) === was.pb);
// Every compaction in a transcript: { n, list (the newest KEEP), off (read up to) }, for
// Claude its `hc run` calls (`calls`, the newest CALLS; treefacts.js hcRunCalls()), and
// the running totals of its tokens, calls, cost and turns (`t`, totalfacts.js).
// When the file only grew since `old` read it, it reads on from there; one that got
// smaller or was replaced (another file now, or other bytes where it stopped) is read
// again from its start. `ids`: Claude message ids to keep ("ids", or "usage" with
// each one's numbers) so a tree counts a message once.
const CHUNK = 8 << 20, KEEP = 20, CALLS = 100, PROBE = 16;
const HC_RUN = Buffer.from("hc run"), ASSISTANT = '"type":"assistant"';
// foldersOnly: nothing but the folders its lines were written in (`cw`), which is many times faster.
function compactions(file, st, provider, old, { ids = null, foldersOnly = false } = {}) {
  const fd = fs.openSync(file, "r");
  let out;
  try {
    const was = old?.k;
    const same = goesOn(fd, st, was) && Boolean(was.t.ids) === Boolean(ids) && Boolean(was.t.idsWith) === (ids === "usage");
    const prev = same ? was : { n: 0, list: [], off: 0 };
    out = { n: prev.n, list: [...prev.list], off: prev.off, ino: st.ino, t: same ? was.t : fresh(ids), ...(provider === "claude" ? { calls: [...(prev.calls ?? [])] } : {}), ...(phone ? { cw: [...(prev.cw ?? [])] } : {}) };
    let pos = prev.off, carry = Buffer.alloc(0);
    while (pos < st.size) {
      const len = Math.min(CHUNK, st.size - pos);
      const buf = Buffer.alloc(len);
      const got = fs.readSync(fd, buf, 0, len, pos);
      if (got <= 0) break;
      pos += got;
      const data = carry.length ? Buffer.concat([carry, buf.subarray(0, got)]) : buf.subarray(0, got);
      const nl = data.lastIndexOf(10);
      if (nl < 0) { carry = data; continue; }
      // Only whole lines: the rest waits for the next piece (or the next read).
      if (foldersOnly) claudeFolders(data, nl, out.cw); else wholeLines(provider, data, nl, out);
      carry = data.subarray(nl + 1);
      out.off = pos - carry.length;
    }
    if (phone) phone.bytes += pos - prev.off;
    // The bytes just before where it stopped: the next read checks they're still there.
    out.pb = out.off ? piece(fd, Math.max(0, out.off - PROBE), Math.min(PROBE, out.off)) : "";
  } finally { fs.closeSync(fd); }
  return out;
}
// The whole lines in data, up to its last line's end `nl`, into what's kept of a transcript.
function wholeLines(provider, data, nl, out) {
  const needle = COMPACTION[provider] ? Buffer.from(COMPACTION[provider]) : null;
  if (needle) for (let i = data.indexOf(needle); i >= 0 && i < nl; i = data.indexOf(needle, i)) {
    const from = data.lastIndexOf(10, i) + 1, to = data.indexOf(10, i);
    const c = compactionOf(provider, data.toString("utf8", from, to));
    if (c) { out.n += 1; out.list.push(c); if (out.list.length > KEEP) out.list.shift(); }
    i = to + 1;
  }
  // An assistant's line that runs `hc run`: the helpers it started.
  if (out.calls) {
    for (let i = data.indexOf(HC_RUN); i >= 0 && i < nl; i = data.indexOf(HC_RUN, i)) {
      const from = data.lastIndexOf(10, i) + 1, to = data.indexOf(10, i);
      const line = data.toString("utf8", from, to);
      if (line.includes(ASSISTANT)) for (const c of hcRunCalls(line)) { out.calls.push(c); if (out.calls.length > CALLS) out.calls.shift(); }
      i = to + 1;
    }
  }
  if (out.cw && provider === "claude") claudeFolders(data, nl, out.cw);
  // Each whole line, for the totals.
  for (let a = 0; a < nl;) {
    const b = data.indexOf(10, a);
    if (b > a) { try { totalsLine(provider, data, a, b, out.t, out.cw); } catch { /* a line it can't read counts for nothing */ } }
    a = b + 1;
  }
}
// --phone: every folder a transcript's lines were written in, each once, in the order they came. Claude's own field has
// its session right behind it; a "cwd" without that is something a tool wrote.
const CWD = Buffer.from('"cwd":"'), SESSION = Buffer.from(',"sessionId":');
function claudeFolders(data, nl, folders) {
  let last = null; // the bytes of the one before: mostly it's the same again
  for (let i = data.indexOf(CWD); i >= 0 && i < nl; i = data.indexOf(CWD, i)) {
    const from = i + CWD.length;
    i = from;
    if (last && data.compare(last, 0, last.length, from, Math.min(nl, from + last.length)) === 0) continue;
    let to = data.indexOf(34, from);
    for (let n; to > 0; to = data.indexOf(34, to + 1)) { for (n = 0; data[to - 1 - n] === 92;) n++; if (n % 2 === 0) break; }
    if (to < 0 || to > nl || data.compare(SESSION, 0, SESSION.length, to + 1, Math.min(nl, to + 1 + SESSION.length)) !== 0) continue;
    last = data.subarray(from, to + 1 + SESSION.length);
    let dir = "";
    try { dir = JSON.parse(data.toString("utf8", from - 1, to + 1)); } catch { continue; }
    if (dir && !folders.includes(dir)) folders.push(dir);
  }
}

// One whole line of a transcript, data[a, b), into a running state (totalfacts.js).
// Claude's lines can be megabytes (a tool's output, a big file written): only the
// pieces needed are found in the bytes and parsed, never the whole line.
const USAGE = Buffer.from('"usage":{'), STAMP = Buffer.from('"timestamp":"'), TOOL_RESULT = Buffer.from('"toolUseResult":');
const ANSWERS = Buffer.from('"toolUseResult":{"questions":'), META = Buffer.from('"isMeta":true'), COMPACT_SUMMARY = Buffer.from('"isCompactSummary":true');
const HEAD_BYTES = 640;
const PARENT_UUID = 0x70, COST_STATE = Buffer.from('{"type":"cost-state"');
function totalsLine(provider, data, a, b, t, folders = null) {
  if (provider === "claude") {
    // Only user and assistant lines ({"parentUuid":…) and cost-state lines count; the
    // rest (snapshots, requests kept for debugging) are passed over unread.
    if (data[a + 2] !== PARENT_UUID && data.compare(COST_STATE, 0, COST_STATE.length, a, Math.min(b, a + COST_STATE.length)) !== 0) return;
    const head = data.toString("utf8", a, Math.min(b, a + HEAD_BYTES));
    const kind = claudeKind(head);
    if (!kind) return;
    const line = data.subarray(a, b);
    if (kind === "cost") { claudeCost(t, JSON.parse(line.toString("utf8")).totalCostUSD); return; }
    if (kind === "assistant") {
      const { model, id } = claudeHeadFacts(head);
      // The message's usage is its last object of that name; the line's time comes after it.
      const u = line.lastIndexOf(USAGE);
      const end = u >= 0 ? objectEnd(line, u + USAGE.length - 1) : -1;
      const usage = end > 0 ? JSON.parse(line.toString("utf8", u + USAGE.length - 1, end + 1)) : null;
      claudeAssistant(t, { id, model, usage, at: stampAt(line, Math.max(0, end)) });
      return;
    }
    // A user line: a prompt, or a tool's result (part of the agent's turn), except your
    // answers to its questions (AskUserQuestion): the wait for them is yours, so they
    // start a turn like a prompt. Claude's own notes (meta lines: a command's output,
    // what it adds to a prompt) and a compaction's summary (written when a turn needed
    // room, or on /compact between turns) are neither.
    const s = line.indexOf(STAMP);
    const r = line.indexOf(TOOL_RESULT, Math.max(0, s)), tool = r >= 0;
    if (!tool && (line.indexOf(META) >= 0 || line.indexOf(COMPACT_SUMMARY) >= 0)) return;
    const answer = tool && line.compare(ANSWERS, 0, ANSWERS.length, r, Math.min(line.length, r + ANSWERS.length)) === 0;
    claudeUser(t, { prompt: answer || !tool, at: stampAt(line, Math.max(0, s)) });
  } else if (provider === "antigravity") {
    // Its steps' fields come before their content, which can be big.
    const o = agyHead(data.toString("utf8", a, Math.min(b, a + HEAD_BYTES)));
    agyLine(t, o.type === "PLANNER_RESPONSE" && o.input_tokens == null && b - a < (1 << 20) ? JSON.parse(data.toString("utf8", a, b)) : o);
  } else if (provider === "pi") piLine(t, JSON.parse(data.toString("utf8", a, b)));
  else if (provider === "codex") {
    const o = JSON.parse(data.toString("utf8", a, b)), dir = folders && (o.type === "session_meta" || o.type === "turn_context") ? o.payload?.cwd : null;
    if (typeof dir === "string" && dir && !folders.includes(dir)) folders.push(dir);
    codexLine(t, o);
  }
}
// Where the JSON object starting at buf[i] ('{') ends (its '}'), or -1.
function objectEnd(buf, i) {
  let depth = 0, str = false;
  for (let j = i; j < buf.length; j++) {
    const c = buf[j];
    if (str) { if (c === 92) j++; else if (c === 34) str = false; continue; }
    if (c === 34) str = true;
    else if (c === 123) depth++;
    else if (c === 125 && --depth === 0) return j;
  }
  return -1;
}
// The first "timestamp" at or after `from` in a line, as ms.
function stampAt(line, from) {
  const i = line.indexOf(STAMP, from);
  if (i < 0) return null;
  const s = i + STAMP.length, e = line.indexOf(34, s);
  const t = e > s && e - s < 40 ? Date.parse(line.toString("utf8", s, e)) : NaN;
  return Number.isFinite(t) ? t : null;
}
// A transcript read only for its totals (a Codex rollout, an Antigravity sub-agent's):
// its running state, kept in the cache like a row's; null when it isn't there.
function totalsFile(file, provider, key) {
  const st = typeof file === "string" && file ? looked(file, provider) : null;
  if (!st?.isFile()) return null;
  cached(file, st, key, (old) => ({ _k: compactions(file, st, provider, old) }));
  return kept[file]?.k?.t ?? null;
}
// --phone: a Codex conversation that was packed (<its file>.zst) is counted too, but not here: unpacking them all takes
// long, and a read mustn't wait for it. A run of its own (--packed) does that, and until then they say "later". Answers
// what a row needs: { _t, file, folders }, or with `why` when it isn't counted: "file", "node" (this Node can't unpack
// it) or "later".
const ZST = ".zst", canUnpack = () => typeof zlib.createZstdDecompress === "function";
function codexFile(plain, key) {
  if (!phone) return { _t: totalsFile(plain, "codex", key) };
  const t = totalsFile(plain, "codex", key);
  if (t) return { _t: t, file: plain, folders: kept[plain].k.cw };
  const file = `${plain}${ZST}`, st = plain ? looked(file, "codex") : null;
  if (!st?.isFile()) return { why: "file" };
  const known = cache[file], before = cache[plain];
  if (known && known.m === st.mtimeMs && known.s === st.size) kept[file] = known;
  // Packed since it was counted: it keeps the time of the file it was, so that one was read to its end.
  else if (before?.k?.t && Math.abs(before.m - st.mtimeMs) <= 1 && before.k.off === before.s) keepPacked(phone.dir, file, kept[file] = { m: st.mtimeMs, s: st.size, row: null, k: { t: before.k.t, cw: before.k.cw } });
  else if (!canUnpack()) return { file, why: "node" };
  else { phone.waiting.push(file); return { file, why: "later" }; }
  const k = kept[file].k;
  return k ? { _t: k.t, file, folders: k.cw } : { file, why: "file" };
}
// packed.ndjson: what's kept of each packed one, a line each, added the moment it's counted: [version, file, its time,
// its size, { t, cw } or null when it's damaged]. The newest line of a file counts, half a line doesn't.
function keepPacked(dir, file, e) { fs.appendFileSync(path.join(dir, "packed.ndjson"), `\n${JSON.stringify([PHONE_V, file, e.m, e.s, e.k ?? null])}\n`, { mode: 0o600 }); }
function packedIn(dir) {
  const out = new Map();
  let lines = 0;
  try {
    for (const l of fs.readFileSync(path.join(dir, "packed.ndjson"), "utf8").split("\n")) {
      if (!l) continue;
      lines += 1;
      try { const [v, file, m, s, k] = JSON.parse(l); if (v === PHONE_V) out.set(file, { m, s, row: null, ...(k ? { k } : {}) }); } catch { /* cut off */ }
    }
  } catch { /* none yet */ }
  return { packed: out, lines };
}
// --packed <folder>: works off what the last --phone run left waiting, the newest first. It can be ended at any moment:
// each one is kept as soon as it's counted.
async function workOff(dir) {
  lockIn(dir, "lock.packed");
  try { os.setPriority(19); } catch { /* as it is, then */ }
  const { packed, lines } = packedIn(dir);
  let waiting = [];
  try { waiting = JSON.parse(fs.readFileSync(path.join(dir, "waiting.json"), "utf8")); } catch { /* nothing waits */ }
  // Lines nobody needs any more go when there are more of them than of the others.
  const there = [...packed].filter(([f]) => stat(f));
  if (lines > 2 * there.length + 100) {
    const file = path.join(dir, "packed.ndjson");
    fs.writeFileSync(`${file}.tmp`, there.map(([f, e]) => `${JSON.stringify([PHONE_V, f, e.m, e.s, e.k ?? null])}\n`).join(""), { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  }
  if (!canUnpack()) return;
  for (const file of waiting) {
    const st = stat(file), was = packed.get(file);
    if (!st?.isFile() || (was && was.m === st.mtimeMs && was.s === st.size)) continue;
    let k = { n: 0, list: [], t: fresh(), cw: [] }, parts = [];
    try {
      await pipeline(fs.createReadStream(file), zlib.createZstdDecompress({ chunkSize: 1 << 20 }), async (pieces) => {
        for await (const p of pieces) {
          parts.push(p);
          if (p.lastIndexOf(10) < 0) continue;
          const data = parts.length > 1 ? Buffer.concat(parts) : p, nl = data.lastIndexOf(10);
          wholeLines("codex", data, nl, k);
          parts = nl + 1 < data.length ? [data.subarray(nl + 1)] : [];
        }
      });
    } catch (e) {
      if (e?.syscall) continue; // it couldn't be read: it goes on waiting
      k = null; // damaged: it isn't tried again until it changes
    }
    keepPacked(dir, file, { m: st.mtimeMs, s: st.size, k: k && { t: k.t, cw: k.cw } });
  }
}
// What a row says about them: how many, the newest KEEP, and what's in the context at the end.
const compactFields = (k, tail) => ({ compactions: k.n, compacted: k.list, context: contextAtEnd(tail, k.list[k.list.length - 1]), _k: k });
// What a row says of the agent's last words (facts from claudeTail, piFacts, agyFacts):
// their start, and whether there's more to read with --said.
const saidFields = (f) => ({
  ...(f?.said ? { said: clean(f.said, SAID), ...(f.said.length > SAID || f.said.includes("\n") ? { saidMore: true } : {}) } : {}),
  ...(f?.outcome ? { outcome: f.outcome } : {}),
});

// --- Claude Code ---
// The start of a transcript whose first MORE bytes end inside a prompt (a pasted picture stands in its line), read on to that line's end and
// no further. Null when they end in another line, a tool's result too, or the line isn't written to its end yet or is longer than LINE. What's
// answered is kept beside the row, so it's read once: the prompt no longer than it takes to know it again.
const LINE = 32 << 20;
function bigHead(fd, st, text) {
  const start = text.slice(text.lastIndexOf("\n") + 1), role = /(?<!\\)"role":"(\w+)"/.exec(start);
  if (role?.[1] !== "user" || /^\s*,\s*"content":\[\{[^{}[]*"tool_(?:use_id|result)"/.test(start.slice(role.index + role[0].length, role.index + 1000))) return null;
  for (let pos = MORE, most = Math.min(st.size, MORE + LINE); pos < most;) {
    const buf = Buffer.alloc(Math.min(MORE, most - pos)), got = fs.readSync(fd, buf, 0, buf.length, pos), nl = buf.subarray(0, got).indexOf(10);
    if (phone) phone.bytes += got;
    if (nl >= 0) { const h = claudeHead(piece(fd, 0, pos + nl)); return { ...h, first: h.first && clean(h.first, 4000), firstEnd: promptEnd(h.first) }; }
    if (got <= 0) break;
    pos += got;
  }
  return null;
}
function claudeRow(file, st, id, old, ids) {
  const fd = fs.openSync(file, "r");
  try {
    let text = piece(fd, 0, Math.min(HEAD, st.size));
    let head = claudeHead(text);
    // The desktop app writes big lines before the first prompt: look further once.
    if ((!head.cwd || !head.first) && st.size > HEAD) { text = piece(fd, 0, Math.min(MORE, st.size)); head = claudeHead(text); }
    const big = (!head.cwd || !head.first) && st.size > MORE ? (old?.k?.big && goesOn(fd, st, old.k) ? old.k.big : bigHead(fd, st, text)) : null;
    if (big) head = big;
    const tail = claudeTail(st.size <= text.length ? text : piece(fd, Math.max(0, st.size - TAIL), TAIL));
    if (!head.cwd || head.side) return null;
    if (!head.first && !tail.title && !tail.last && !phone) return null; // opened and closed with nothing asked
    return {
      provider: "claude", id, file, cwd: head.cwd, title: clean(tail.title, 120), first: clean(head.first, 240), firstEnd: big ? big.firstEnd : promptEnd(head.first),
      last: samePrompt(head.first, tail.last) ? "" : clean(tail.last, 240),
      model: tail.model ?? "", branch: head.branch ?? "", started: head.started ?? st.birthtimeMs, updated: tail.ended ?? st.mtimeMs,
      via: head.entry === "claude-desktop" ? "app" : "", headless: head.entry === "sdk-cli", ...saidFields(tail),
      ...(head.first || tail.title || tail.last ? {} : { stub: true }),
      ...compactFields({ ...compactions(file, st, "claude", old, { ids }), ...(big ? { big } : {}) }, tail),
    };
  } finally { fs.closeSync(fd); }
}
function scanClaude(out) {
  const root = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(HOME, ".claude"), "projects");
  if (phone) return claudeForPhone(root, out);
  for (const d of readdir(root)) {
    if (!d.isDirectory()) continue;
    const entries = readdir(path.join(root, d.name));
    const folders = new Set(entries.filter((e) => e.isDirectory()).map((e) => e.name));
    for (const f of entries) {
      if (!f.isFile() || !f.name.endsWith(".jsonl")) continue;
      const file = path.join(root, d.name, f.name);
      const st = stat(file);
      if (!st || st.mtimeMs < since) continue;
      const id = f.name.slice(0, -6);
      // One with sub-agents keeps its message ids: a tree counts a message once.
      const row = cached(file, st, `claude/${id}`, (old) => claudeRow(file, st, id, old, folders.has(id) ? "ids" : null));
      if (!row || (row.headless && !flag("--headless"))) continue;
      // Its hc run calls, kept once in the cache beside the compactions (link() reads them).
      row.calls = kept[file]?.k?.calls ?? [];
      row._t = kept[file]?.k?.t;
      out.push(row);
      if (folders.has(id) && (!want || want.has(`claude/${id}`))) claudeSubs(path.join(root, d.name, id, "subagents"), row, out);
    }
  }
}
// The same for --phone. One conversation can have a file in two project folders: the longer one is it, and it also went
// on in the folders of the other.
const longerFirst = (a, b) => b.st.size - a.st.size || b.st.mtimeMs - a.st.mtimeMs || (a.file < b.file ? -1 : 1);
function claudeForPhone(root, out) {
  const found = new Map(); // id -> its files
  for (const d of listed(root, "claude")) {
    if (!d.isDirectory()) continue;
    const dir = path.join(root, d.name), entries = listed(dir, "claude");
    const folders = new Set(entries.filter((e) => e.isDirectory()).map((e) => e.name));
    for (const f of entries) {
      if (!f.isFile() || !f.name.endsWith(".jsonl")) continue;
      const file = path.join(dir, f.name), id = f.name.slice(0, -6), st = looked(file, "claude");
      if (!st) continue;
      if (!found.has(id)) found.set(id, []);
      found.get(id).push({ file, st, subs: folders.has(id) ? path.join(dir, id, "subagents") : null });
    }
  }
  for (const [id, files] of found) {
    if (files.every((c) => old(c.st, c.file, `claude:${id}`))) continue;
    files.sort(longerFirst);
    const subs = files.flatMap((c) => c.subs ?? []);
    const read = files.map((c) => ({ row: cached(c.file, c.st, `claude/${id}`, (was) => claudeRow(c.file, c.st, id, was, subs.length ? "ids" : null)), k: kept[c.file]?.k }));
    const { row, k } = read.find((r) => r.row) ?? {};
    if (!row) continue;
    const flows = claudeFlows(subs, id);
    out.push({ ...row, calls: k?.calls ?? [], _t: k?.t, folders: read.flatMap((r) => r.k?.cw ?? []).concat(flows.flatMap((f) => kept[f].k.cw)), files: [...files.map((c) => c.file), ...flows] });
    claudeSubsForPhone(subs, row, out);
  }
}
// The files of its workflows' agents (subagents/workflows/<run>/agent-<id>.jsonl). They have no row of their own and aren't counted, but the
// conversation went on where they ran, so their folders and files are its own. Only what's new in them is read.
const FLOW_AGENT = /^agent-.+\.jsonl$/;
function claudeFlows(dirs, id) {
  const out = [];
  for (const dir of dirs.map((d) => path.join(d, "workflows"))) for (const w of listed(dir, "claude")) {
    if (!w.isDirectory()) continue;
    for (const f of listed(path.join(dir, w.name), "claude")) {
      if (!f.isFile() || !FLOW_AGENT.test(f.name)) continue;
      const file = path.join(dir, w.name, f.name), st = looked(file, "claude");
      if (st && cached(file, st, `claude/${id}`, (was) => ({ _k: compactions(file, st, "claude", was, { foldersOnly: true }) }))) out.push(file);
    }
  }
  return out;
}
// Its sub-agents, all of them however old, with their times out of their files: a file's own time changes when it's copied.
function claudeSubsForPhone(dirs, parent, out) {
  const found = new Map();
  for (const dir of dirs) {
    for (const f of listed(dir, "claude")) {
      if (!f.isFile() || !f.name.endsWith(".jsonl")) continue;
      const file = path.join(dir, f.name), st = looked(file, "claude");
      if (!st) continue;
      if (!found.has(f.name)) found.set(f.name, []);
      found.get(f.name).push({ file, st });
    }
  }
  for (const [name, files] of found) {
    const { file, st } = files.sort(longerFirst)[0], id = name.slice(0, -6);
    const row = cached(file, st, `claude/${parent.id}`, (was) => {
      let meta = {};
      try { meta = JSON.parse(fs.readFileSync(`${file.slice(0, -6)}.meta.json`, "utf8")) ?? {}; } catch { meta = {}; }
      const k = compactions(file, st, "claude", was, { ids: "usage" }), turns = turnsOf(k.t);
      const fd = fs.openSync(file, "r");
      let head, tail;
      try { const text = piece(fd, 0, Math.min(HEAD, st.size)); head = claudeHead(text); tail = claudeTail(st.size <= HEAD ? text : piece(fd, Math.max(0, st.size - TAIL), TAIL)); } finally { fs.closeSync(fd); }
      return { ...subRow("claude", id, `claude/${parent.id}`, { title: meta.description || `sub-agent ${id.replace(/^agent-/, "").slice(0, 8)}`, type: meta.agentType, cwd: parent.cwd,
        started: head.started ?? turns[0]?.[0] ?? st.birthtimeMs, updated: tail.ended ?? turns.at(-1)?.[1] ?? st.mtimeMs }), file, ...compactFields(k, tail) };
    });
    if (row) out.push({ ...row, cwd: parent.cwd, _t: kept[file]?.k?.t, folders: kept[file]?.k?.cw, files: files.map((c) => c.file) });
  }
}
// Its own sub-agents (the Agent tool): agent-<id>.jsonl, read for its totals like the
// conversation's own (each message's numbers kept with its id), and the small
// agent-<id>.meta.json beside it ({ agentType, description }).
function claudeSubs(dir, parent, out) {
  for (const f of readdir(dir)) {
    if (!f.isFile() || !f.name.endsWith(".jsonl")) continue;
    const file = path.join(dir, f.name);
    const st = stat(file);
    if (!st || st.mtimeMs < since) continue;
    const row = cached(file, st, `claude/${parent.id}`, (old) => {
      let meta = {};
      try { meta = JSON.parse(fs.readFileSync(`${file.slice(0, -6)}.meta.json`, "utf8")) ?? {}; } catch { meta = {}; }
      const id = f.name.slice(0, -6);
      // Without its .meta.json: "sub-agent" and its id, short.
      return { ...subRow("claude", id, `claude/${parent.id}`, { title: meta.description || `sub-agent ${id.replace(/^agent-/, "").slice(0, 8)}`, type: meta.agentType, cwd: parent.cwd, started: st.birthtimeMs, updated: st.mtimeMs }),
        _k: compactions(file, st, "claude", old, { ids: "usage" }) };
    });
    if (row) out.push({ ...row, cwd: parent.cwd, _t: kept[file]?.k?.t });
  }
}

// --- Pi ---
function piRow(file, st, old) {
  const fd = fs.openSync(file, "r");
  try {
    let text = piece(fd, 0, Math.min(HEAD, st.size));
    let facts = piFacts(text);
    // Its instructions come first and can be long.
    if (!facts.first && st.size > HEAD) { text = piece(fd, 0, Math.min(MORE, st.size)); facts = piFacts(text); }
    if (st.size > text.length) facts = piFacts(text, piece(fd, Math.max(0, st.size - TAIL), TAIL));
    const id = facts.id ?? /_([0-9a-f-]{8,})\.jsonl$/.exec(file)?.[1];
    if (!id || !facts.cwd || (!facts.first && !phone)) return null;
    return {
      provider: "pi", id, file, cwd: facts.cwd, title: clean(facts.name, 120), first: clean(facts.first, 240), firstEnd: promptEnd(facts.first),
      last: samePrompt(facts.first, facts.last) ? "" : clean(facts.last, 240), model: facts.model ?? "", branch: "",
      started: facts.started ?? st.birthtimeMs, updated: facts.ended ?? st.mtimeMs, via: "", ...saidFields(facts), ...(facts.first ? {} : { stub: true }),
      ...compactFields(compactions(file, st, "pi", old), facts),
    };
  } finally { fs.closeSync(fd); }
}
function scanPi(out) {
  const root = path.join(process.env.PI_CODING_AGENT_DIR || path.join(HOME, ".pi", "agent"), "sessions");
  for (const d of listed(root, "pi")) {
    if (!d.isDirectory()) continue;
    for (const f of listed(path.join(root, d.name), "pi")) {
      if (!f.isFile() || !f.name.endsWith(".jsonl")) continue;
      const file = path.join(root, d.name, f.name), id = /_([0-9a-f-]{8,})\.jsonl$/.exec(file)?.[1];
      const st = looked(file, "pi");
      if (!st || old(st, file, `pi:${id}`)) continue;
      const row = cached(file, st, `pi/${id}`, (old) => piRow(file, st, old));
      if (row) out.push({ ...row, _t: kept[file]?.k?.t });
    }
  }
}

// --- Grok ---
function scanGrok(out) {
  const root = path.join(process.env.GROK_HOME || path.join(HOME, ".grok"), "sessions");
  for (const d of listed(root, "grok")) {
    if (!d.isDirectory()) continue;
    const dir = path.join(root, d.name);
    let prompts = null; // session id -> the first thing asked in it
    for (const s of listed(dir, "grok")) {
      if (!s.isDirectory()) continue;
      const file = path.join(dir, s.name, "summary.json");
      const st = looked(file, "grok");
      if (!st || old(st, file, `grok:${s.name}`)) continue;
      const row = cached(file, st, `grok/${s.name}`, () => {
        if (!prompts) {
          prompts = new Map();
          try {
            for (const l of fs.readFileSync(path.join(dir, "prompt_history.jsonl"), "utf8").split("\n")) {
              if (!l) continue;
              const o = JSON.parse(l);
              if (o.session_id && o.prompt && !o.is_bash && !prompts.has(o.session_id)) prompts.set(o.session_id, o.prompt);
            }
          } catch { /* no prompts kept for this folder */ }
        }
        const r = grokFacts(fs.readFileSync(file, "utf8"), prompts.get(s.name) ?? "");
        // One that was known and says nothing any more (cut off, no JSON) wasn't removed: that's for cached() to keep.
        if (!r && phone?.before.has(`grok:${s.name}`)) throw Object.assign(new Error("no summary"), { syscall: "parse" });
        return r && (r.title || r.first) ? r : r && phone ? { ...r, stub: true } : null;
      });
      if (row) out.push(phone ? { ...row, file } : row);
    }
  }
}

// --- the two that keep a database ---
async function sqlite(file, sql, agent) {
  let has = false; // whether this Node can open one at all
  try {
    const { DatabaseSync } = await import("node:sqlite");
    has = true;
    const db = new DatabaseSync(file, { readOnly: true });
    try { return db.prepare(sql).all(); } finally { db.close(); }
  } catch { /* an older Node, or it couldn't open: the sqlite3 program next */ }
  try {
    const text = execFileSync("sqlite3", ["-readonly", "-json", file, sql], { encoding: "utf8", maxBuffer: 256 << 20, timeout: 20000, stdio: ["ignore", "pipe", "ignore"] });
    return text.trim() ? JSON.parse(text) : [];
  } catch (e) {
    if (phone) phone.bad.set(agent, !has && e?.code === "ENOENT" ? "node" : "unreadable");
    return null;
  }
}
// --phone: an agent whose database isn't where it was, while what's in `beside` is, wasn't taken off the Mac: it's kept elsewhere
// now, or in another form.
const lostDatabase = (agent, beside) => { if (phone && readdir(beside).length) phone.bad.set(agent, "unreadable"); };
// Nor is one that has other columns than it had, or none of what was there: Codex begins a new file for a new form, and that may be empty
// at first. When most of what was known isn't in it, though the files of those are still there, what's known stays.
const CODEX_COLUMNS = ["id", "rollout_path", "source", "cwd", "title", "first_user_message", "archived", "created_at", "updated_at"];
function lostRows(agent, found) {
  const known = [...phone.before].filter(([c, l]) => !l.includes('"removed":true') && c.startsWith(`${agent === "antigravity" ? "agy" : agent}:`)), there = (l) => { const r = JSON.parse(l); return [r.file, ...(r.seen ?? []).map((s) => s[2])].some((f) => f && (stat(f) || stat(`${f}${ZST}`))); };
  if (known.filter(([c, l]) => !found.has(c) && there(l)).length * 2 > known.length) phone.bad.set(agent, "unreadable");
}
const anyRollout = (dir) => readdir(dir).some((e) => (e.isDirectory() ? anyRollout(path.join(dir, e.name)) : /^rollout-.*\.jsonl(\.zst)?$/.test(e.name)));
// Which of a database's rows are read. --phone reads them all and leaves out what's older than --days and not known.
const wantedRow = (conv, updated) => !phone || updated >= since || phone.before.has(conv);
async function scanCodex(out) {
  const home = process.env.CODEX_HOME || path.join(HOME, ".codex");
  // state_<n>.sqlite: the highest n is the one Codex uses now.
  const dbs = readdir(home).map((f) => /^state_(\d+)\.sqlite$/.exec(f.name)).filter(Boolean).sort((a, b) => Number(b[1]) - Number(a[1]));
  if (!dbs.length) return lostDatabase("codex", path.join(home, "sessions"));
  const rows = await sqlite(path.join(home, dbs[0][0]), phone ? "select * from threads order by updated_at desc" : `select * from threads where archived = 0 and updated_at >= ${Math.floor(since / 1000)} order by updated_at desc limit ${limit * 2}`, "codex");
  if (!rows) return notes.push("Codex's conversations couldn't be read: that needs Node 22.13 or newer, or the sqlite3 program.");
  if (phone && (rows.length ? CODEX_COLUMNS.some((c) => !(c in rows[0])) || rows.some((r) => !r.id) : anyRollout(path.join(home, "sessions")))) return void phone.bad.set("codex", "unreadable");
  if (phone) lostRows("codex", new Set(rows.map((r) => `codex:${r.id}`)));
  for (const r of rows) {
    if (phone) { codexForPhone(r, out); continue; }
    const parent = codexParentOf(r.source);
    if (parent) {
      out.push({ ...subRow("codex", String(r.id), `codex/${parent}`, { title: r.title || r.first_user_message, type: r.agent_role || r.agent_nickname || "", cwd: r.cwd,
        started: Number(r.created_at_ms) || Number(r.created_at) * 1000 || 0, updated: Number(r.updated_at_ms) || Number(r.updated_at) * 1000 || 0 }), _t: totalsFile(r.rollout_path, "codex", `codex/${r.id}`) });
      continue;
    }
    const row = codexRow(r);
    if (row) out.push({ ...row, _t: totalsFile(r.rollout_path, "codex", `codex/${r.id}`) });
  }
}
// Every thread, with one History doesn't list (archived, or a run without a person) as a stub.
function codexForPhone(r, out) {
  const started = Number(r.created_at_ms) || Number(r.created_at) * 1000 || 0, updated = Number(r.updated_at_ms) || Number(r.updated_at) * 1000 || 0;
  if (!r.id || !wantedRow(`codex:${r.id}`, updated)) return;
  const parent = codexParentOf(r.source), cwd = String(r.cwd ?? "");
  const row = Number(r.archived) ? null : parent
    ? subRow("codex", String(r.id), `codex/${parent}`, { title: r.title || r.first_user_message, type: r.agent_role || r.agent_nickname || "", cwd, started, updated }) : codexRow(r);
  let { folders, ...got } = codexFile(typeof r.rollout_path === "string" ? r.rollout_path : "", `codex/${r.id}`);
  // Its file is gone or damaged, and it hasn't gone on since that was read: the folders it had then are all it has.
  const was = got.why === "file" ? toldOf(`codex:${r.id}`) : null;
  if (was?.at === updated && isShut(r.rollout_path)) return; // its folder is closed to this program: what was told of it stays (withKnown())
  if (was?.at === updated && (was.known || !["later", "node", "file"].includes(was.why))) { folders = was.folders; got.known = true; }
  out.push({ ...(row ?? { provider: "codex", id: String(r.id), cwd, started, updated, stub: true, ...(parent ? { parent: `codex/${parent}`, readonly: true } : {}) }), ...got, folders: [...(folders ?? []), cwd] });
}
async function scanOpencode(out) {
  const file = path.join(process.env.XDG_DATA_HOME || path.join(HOME, ".local", "share"), "opencode", "opencode.db");
  if (!stat(file)) return [...(phone?.before.keys() ?? [])].some((c) => c.startsWith("opencode:")) ? lostDatabase("opencode", path.dirname(file)) : undefined;
  const rows = await sqlite(file, `select id, parent_id, directory, title, model, time_created, time_updated, time_archived from session ${phone ? "" : `where time_updated >= ${Math.floor(since)} `}order by time_updated desc${phone ? "" : ` limit ${limit}`}`, "opencode");
  if (!rows) return notes.push("OpenCode's conversations couldn't be read: that needs Node 22.13 or newer, or the sqlite3 program.");
  for (const r of rows) {
    if (!wantedRow(`opencode:${r.id}`, Number(r.time_updated) || 0)) continue;
    if (r.parent_id && !r.time_archived) {
      out.push(subRow("opencode", String(r.id), `opencode/${r.parent_id}`, { title: r.title, cwd: r.directory, started: Number(r.time_created) || 0, updated: Number(r.time_updated) || 0 }));
      continue;
    }
    const row = opencodeRow(r);
    if (row && (row.title || row.first)) out.push(row);
    else if (phone && r.id) out.push({ provider: "opencode", id: String(r.id), cwd: String(r.directory ?? ""), started: Number(r.time_created) || 0, updated: Number(r.time_updated) || 0, stub: true, ...(r.parent_id ? { parent: `opencode/${r.parent_id}`, readonly: true } : {}) });
  }
}

// --- Antigravity ---
// Wiped from the Agents list and not finished yet (ws-agents/agywipe.js: it waits for
// every Antigravity to close, and looks once more after): left out meanwhile, with
// its sub-agents' conversations.
function agyWiped() {
  const wiped = new Set();
  try {
    const ids = JSON.parse(fs.readFileSync(path.join(HOME, ".herdr", "cache", "agy-wiped.json"), "utf8")).ids;
    if (ids && typeof ids === "object") {
      for (const [id, e] of Object.entries(ids)) {
        wiped.add(id);
        if (Array.isArray(e?.tree)) for (const t of e.tree) wiped.add(String(t));
      }
    }
  } catch { /* none */ }
  return wiped;
}
async function scanAntigravity(out) {
  const home = path.join(HOME, ".gemini", "antigravity-cli");
  const file = path.join(home, "conversation_summaries.db");
  if (!stat(file)) return lostDatabase("antigravity", path.join(home, "brain"));
  const stamp = (t) => new Date(t).toISOString().replace("T", " ").replace("Z", "");
  const rows = await sqlite(file, `select conversation_id, title, preview, last_modified_time, workspace_uris, parent_conversation_id, nesting_depth from conversation_summaries ${phone ? "" : `where last_modified_time >= '${stamp(since)}' `}order by last_modified_time desc${phone ? "" : ` limit ${limit * 2}`}`, "antigravity");
  if (!rows) return notes.push("Antigravity's conversations couldn't be read: that needs Node 22.13 or newer, or the sqlite3 program.");
  const agyDir = path.join(HOME, ".herdr", "agy");
  const rules = new Map();
  const readRules = (dir) => {
    if (!rules.has(dir)) { try { rules.set(dir, fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8").slice(-4096)); } catch { rules.set(dir, null); } }
    return rules.get(dir);
  };
  // The folder each conversation was last open in, as Antigravity keeps it (folder -> id).
  const lastIn = new Map();
  try { for (const [dir, id] of Object.entries(JSON.parse(fs.readFileSync(path.join(home, "cache", "last_conversations.json"), "utf8")))) lastIn.set(id, dir); } catch { /* none kept */ }
  const wiped = agyWiped();
  if (phone) lostRows("antigravity", new Set([...rows.map((r) => `agy:${r.conversation_id}`), ...[...wiped].map((id) => `agy:${id}`)]));
  for (const r of rows) {
    if (!/^[0-9A-Za-z-]+$/.test(String(r.conversation_id)) || wiped.has(String(r.conversation_id))) continue;
    let uris = [];
    try { uris = JSON.parse(r.workspace_uris || "[]"); } catch { uris = []; }
    const cwd = agyCwd(uris, agyDir, readRules, lastIn.get(r.conversation_id));
    if (phone) { agyForPhone(r, cwd, agyFolders(uris, agyDir, readRules), path.join(home, "brain", String(r.conversation_id), ".system_generated", "logs", "transcript.jsonl"), out); continue; }
    // A sub-agent's: under its parent, read-only, its transcript not read.
    if (r.parent_conversation_id || Number(r.nesting_depth) > 0) {
      if (!/^[0-9A-Za-z-]+$/.test(String(r.parent_conversation_id ?? ""))) continue;
      const updated = Date.parse(String(r.last_modified_time ?? "").replace(" ", "T")) || 0;
      const sub = subRow("antigravity", String(r.conversation_id), `antigravity/${r.parent_conversation_id}`, { title: r.title || r.preview, cwd: cwd ?? "", started: updated, updated });
      out.push({ ...sub, _t: totalsFile(path.join(home, "brain", r.conversation_id, ".system_generated", "logs", "transcript.jsonl"), "antigravity", `antigravity/${r.conversation_id}`) });
      continue;
    }
    const log = path.join(home, "brain", r.conversation_id, ".system_generated", "logs", "transcript.jsonl");
    const st = stat(log);
    const row = agyWithFacts(r, cwd, log, st);
    if (row && (!row.headless || flag("--headless"))) out.push(row);
  }
}
// A conversation's row with what its transcript says, when it's there.
function agyWithFacts(r, cwd, log, st) {
  const facts = st ? cached(log, st, `antigravity/${r.conversation_id}`, (old) => {
    const fd = fs.openSync(log, "r");
    let f;
    try { f = agyFacts(piece(fd, 0, Math.min(HEAD, st.size)), st.size > HEAD ? piece(fd, Math.max(0, st.size - TAIL), TAIL) : ""); } finally { fs.closeSync(fd); }
    return { ...f, said: f.said ? clean(f.said, Infinity).slice(0, SAID + 2) + (f.said.includes("\n") ? "\n" : "") : null, ...compactFields(compactions(log, st, "antigravity", old), f) };
  }) : null;
  const row = agyRow(r, facts ?? {}, cwd);
  if (row && facts) Object.assign(row, { compactions: facts.compactions, compacted: facts.compacted, context: facts.context, firstEnd: promptEnd(facts.first), ...saidFields(facts) });
  if (row && st) { row.file = log; row._t = kept[log]?.k?.t; }
  return row;
}
function agyForPhone(r, cwd, folders, log, out) {
  const id = String(r.conversation_id), st = looked(log, "antigravity"), dated = Date.parse(String(r.last_modified_time ?? "").replace(" ", "T"));
  // Some have the year 1 there: then its transcript says when it was.
  let updated = dated > 0 ? dated : st?.mtimeMs ?? 0;
  if (!wantedRow(`agy:${id}`, updated)) return;
  const up = /^[0-9A-Za-z-]+$/.test(String(r.parent_conversation_id ?? "")) ? String(r.parent_conversation_id) : null;
  const facts = up ? null : agyWithFacts(r, cwd, log, st), t = up ? totalsFile(log, "antigravity", `antigravity/${id}`) : kept[log]?.k?.t;
  if (!(dated > 0)) updated = (t && turnsOf(t).at(-1)?.[1]) || updated;
  const bare = { provider: "antigravity", id, cwd: cwd ?? "", started: updated, updated, stub: true };
  let row;
  if (up) {
    row = { ...subRow("antigravity", id, `antigravity/${up}`, { title: r.title || r.preview, cwd: cwd ?? "", started: (t && turnsOf(t)[0]?.[0]) || updated, updated }), ...(t ? { _t: t, file: log } : {}) };
  } else row = Number(r.nesting_depth) > 0 ? bare : facts ?? bare;
  out.push({ ...row, started: row.started > 0 ? row.started : updated, updated, folders });
}

// --- the launcher's notes ---
// Which terminal holds which Claude session now, on the core this Herdr uses (the
// default one unless HC_SESSION names another), where addresses are bare.
function openNotes() {
  const map = new Map();
  const dir = path.join(process.env.HERDR_WS_RESUME_DIR || path.join(HOME, ".herdr", "resume"), process.env.HC_SESSION || "default");
  for (const f of readdir(dir)) {
    if (!f.name.endsWith(".session")) continue;
    try { const id = fs.readFileSync(path.join(dir, f.name), "utf8").split("\n")[0].trim(); if (id) map.set(id, f.name.slice(0, -8)); } catch { /* gone meanwhile */ }
  }
  return map;
}
// The command each Claude session was started with: the last one noted wins.
function startNotes() {
  const map = new Map();
  try {
    for (const l of fs.readFileSync(path.join(process.env.HERDR_WS_RESUME_DIR || path.join(HOME, ".herdr", "resume"), "started"), "utf8").split("\n")) {
      const i = l.indexOf("\t");
      if (i > 0) map.set(l.slice(0, i), l.slice(i + 1));
    }
  } catch { /* nothing noted yet */ }
  return map;
}

// The costs Claude Code last handed its status line, per session (the most it
// reported): herdr-ws-statusline keeps them in ~/.herdr/agents/<core>/<terminal>.json.
function statusCosts() {
  const map = new Map();
  const dir = process.env.HERDR_WS_AGENTS_DIR || path.join(HOME, ".herdr", "agents");
  for (const core of readdir(dir)) {
    if (!core.isDirectory()) continue;
    for (const f of readdir(path.join(dir, core.name))) {
      if (!f.isFile() || !f.name.endsWith(".json")) continue;
      try {
        const s = JSON.parse(fs.readFileSync(path.join(dir, core.name, f.name), "utf8"))?.status;
        const usd = Number(s?.cost?.total_cost_usd);
        if (typeof s?.session_id === "string" && Number.isFinite(usd)) map.set(s.session_id, Math.max(map.get(s.session_id) ?? 0, usd));
      } catch { /* being written, or not one of Claude's */ }
    }
  }
  return map;
}

// --said <agent> <file>: that conversation's last words, whole, and nothing else.
const SAID_TAIL = 1 << 20;
if (flag("--said")) {
  const i = args.indexOf("--said"), agent = args[i + 1], file = args[i + 2];
  const parse = { claude: (t) => claudeTail(t), pi: (t) => piFacts("", t), antigravity: (t) => agyFacts("", t) }[agent];
  let said = null, outcome = null;
  const st = parse && file ? stat(file) : null;
  if (st) {
    const fd = fs.openSync(file, "r");
    try { ({ said, outcome } = parse(piece(fd, Math.max(0, st.size - SAID_TAIL), Math.min(SAID_TAIL, st.size)))); } finally { fs.closeSync(fd); }
  }
  process.stdout.write(JSON.stringify({ said: said ? said.slice(0, 20000) : null, outcome }));
  process.exit(0);
}

if (flag("--packed")) {
  const dir = value("--packed", "");
  if (!dir || dir.startsWith("-")) { process.stderr.write("--packed needs a folder\n"); process.exit(64); }
  await workOff(path.resolve(dir));
  process.exit(0);
}

let sessions = [];
const safely = async (name, fn) => { try { await fn(sessions); } catch (e) { if (!notes.some((n) => n.startsWith(`${name}: `))) notes.push(`${name}: ${String(e?.message ?? e)}`); } };
async function scanAll() {
  sessions = []; unread = [];
  await safely("Claude Code", scanClaude);
  await safely("Pi", scanPi);
  await safely("Grok", scanGrok);
  await safely("Codex", scanCodex);
  await safely("OpenCode", scanOpencode);
  await safely("Antigravity", scanAntigravity);
}
await scanAll();

const open = openNotes(), started = startNotes();

// Who started whom (treefacts.js link()), with the launcher's ledger; folders compared
// by where they really are (/tmp is /private/tmp on macOS).
const reals = new Map();
const real = (p) => { if (!reals.has(p)) { let r = p; try { r = fs.realpathSync(p); } catch { /* gone */ } reals.set(p, r); } return reals.get(p); };
// --phone: the same of one that isn't there, by the closest folder above it that is.
const stood = new Map();
const stands = (p) => { if (!stood.has(p)) { let r = p; try { r = fs.realpathSync(p); } catch { if (path.dirname(p) !== p) r = path.join(stands(path.dirname(p)), path.basename(p)); } stood.set(p, r); } return stood.get(p); };
let ledger = { sessions: [], starts: [] };
const noted = (name) => fs.readFileSync(path.join(process.env.HERDR_WS_RESUME_DIR || path.join(HOME, ".herdr", "resume"), name), "utf8");
try { ledger = ledgerOf(noted("parents")); } catch { /* none yet */ }
// --phone also knows what the ledger was cut of since: `origins` has the same lines, all of them.
if (phone) {
  // One that can't be read now mustn't pass for one without a line: who started whom would be lost, and with it what holds a row back.
  const texts = ["parents", "origins"].map((n) => { try { return noted(n); } catch (e) { if (e.code === "ENOENT") return ""; process.stderr.write(`${e.code}\n`); process.exit(1); } });
  ledger = ledgerOf(ledgersAsOne(...texts));
  phone.origins = texts[1];
  keepUnread();
}
// --phone: who started one is often known only by that one's own transcript, which is gone with it. Then what was told stays.
function keepParents() {
  const by = new Map(sessions.map((s) => [`${s.provider}/${s.id}`, s]));
  if (!sessions.some((s) => s.line)) return;
  for (const s of sessions) {
    const was = s.line || s.parent ? null : phone.before.get(convOfRow(s));
    if (!was?.includes('"parent":"')) continue;
    const { parent, helper } = JSON.parse(was), key = parent ? keyOfConv(parent) : null;
    if (by.get(key)?.line) Object.assign(s, { parent: key, helper: helper ?? { name: "", preset: "" } });
  }
}
const linkAll = () => link(sessions, ledger, (a, b) => Boolean(a && b) && (a === b || real(a) === real(b)));
linkAll();
if (phone) keepParents();
// With --only, what's under those conversations is read too, a step at a time until a read shows nothing more. Of the files
// nothing is kept of yet, the ones the ledger names as started by one of them, and those made soon enough after an `hc run`
// of theirs, or after a start the ledger has no conversation for, to be that helper.
while (want) {
  const before = want.size, keyOf = (s) => `${s.provider}/${s.id}`, mine = sessions.filter((s) => want.has(keyOf(s)));
  for (const s of sessions) if (s.parent && want.has(s.parent)) want.add(keyOf(s));
  const ids = new Set([...want].map((k) => k.slice(k.indexOf("/") + 1))), calls = mine.flatMap((s) => s.calls ?? []);
  for (const e of ledger.sessions) if (e.parent && ids.has(e.parent) && unread.some((u) => u.key === `${e.provider}/${e.id}`)) want.add(`${e.provider}/${e.id}`);
  const starts = ledger.starts.filter((e) => e.parent && ids.has(e.parent)), soon = (u, at) => u.made >= at - EARLY && u.made <= at + WINDOW;
  for (const u of unread) if (calls.some((c) => soon(u, c.at)) || starts.some((e) => u.key.startsWith(`${e.provider}/`) && soon(u, e.at))) want.add(u.key);
  if (want.size === before) break;
  await scanAll();
  linkAll();
}

// Each row's totals (totalfacts.js totalsOf()); a Claude conversation's cost is the
// newest Claude Code reported: in its transcript (cost-state) or to its status line.
const reportedCosts = sessions.some((s) => s.provider === "claude") ? statusCosts() : new Map();
for (const s of sessions) if (s._t) s.totals = totalsOf(s._t, s.provider, { reported: s.provider === "claude" ? reportedCosts.get(s.id) : null, sub: Boolean(s.readonly) });

const there = new Map();
const gone = (cwd) => { if (!cwd) return false; if (!there.has(cwd)) there.set(cwd, Boolean(stat(cwd)?.isDirectory())); return !there.get(cwd); };
const keyOf = (s) => `${s.provider}/${s.id}`;
// A Claude sub-agent ran in its parent's process: a cost Claude Code reported for the parent holds its.
const heldByParent = (s, parent) => Boolean(s.readonly && s.provider === "claude" && parent?.provider === "claude" && parent.totals?.costKind === "reported");
// The model that made most of its calls, when the row doesn't name one (a sub-agent's).
const modelOf = (s) => s.model || Object.entries(s._t?.by ?? {}).sort((a, b) => b[1][5] - a[1][5])[0]?.[0]?.split("@")[0] || "";
if (phone) {
  let code = 1;
  // Never an error's own sentence: it can have a piece of what was being read in it, and this goes into a log.
  try { code = await tellPhone(); } catch (e) { process.stderr.write(`${e?.code ?? e?.name}${/scan\.js:\d+/.exec(e?.stack)?.[0].replace(/^/, " at ") ?? ""}\n`); }
  process.exit(code);
}

// A folder that's gone (a removed worktree, a deleted scratch folder) can't be resumed
// in: those don't count toward the limit, so they never crowd out the ones that can.
// Up to a third as many again are listed, from the same stretch of time. Sub-agents
// and helpers come with the conversation that started them, wherever they ran.
const all = sessions.filter((s) => !s.readonly && (want ? asked.includes(`${s.provider}/${s.id}`) : s.updated >= since && wanted(s.cwd))).sort((a, b) => b.updated - a.updated);
const usable = all.filter((s) => !gone(s.cwd));
const live = want ? usable : usable.slice(0, limit);
// How many more there are, older than the newest `limit`: the list says it stopped there.
const left = usable.length - live.length;
const oldest = !want && live.length === limit ? live[live.length - 1].updated : 0;
const lost = all.filter((s) => gone(s.cwd) && s.updated >= oldest).slice(0, want ? Infinity : Math.ceil(limit / 3));
const picked = new Map([...live, ...lost].map((s) => [keyOf(s), s]));
const under = new Map();
for (const s of sessions) if (s.parent) { if (!under.has(s.parent)) under.set(s.parent, []); under.get(s.parent).push(s); }
for (const list = [...picked.values()]; list.length;) {
  for (const c of under.get(keyOf(list.pop())) ?? []) if (!picked.has(keyOf(c))) { picked.set(keyOf(c), c); list.push(c); }
}
const known = new Map(sessions.map((s) => [keyOf(s), s]));
const rows = [...picked.values()].sort((a, b) => b.updated - a.updated).map((s) => {
  const { headless: _h, calls: _c, _t, ...row } = s;
  if (!s.readonly && (s.provider === "claude" || s.provider === "antigravity")) {
    if (open.has(s.id)) row.terminal = open.get(s.id);
    if (started.has(s.id)) row.words = started.get(s.id);
  }
  // Its parent, when it was read but isn't listed (another folder): what it's called.
  if (s.parent && !picked.has(s.parent) && known.has(s.parent)) row.parentTitle = titleOf(known.get(s.parent));
  if (gone(s.cwd)) row.gone = true;
  // A row with helpers or sub-agents: its tree's numbers (as --tree gives them), which
  // History shows on its line and in its table.
  if (under.has(keyOf(s))) { const { key: _k, ...tree } = treeOf(s); row.tree = tree; }
  return row;
});

if (dirty || Object.keys(kept).length !== Object.keys(cache).length) {
  try {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(`${cacheFile}.${process.pid}.tmp`, JSON.stringify({ v: 9, files: kept }));
    fs.renameSync(`${cacheFile}.${process.pid}.tmp`, cacheFile);
  } catch { /* the next read parses them again */ }
}

// --tree <key> [--json]: that conversation's tree (it and every helper and sub-agent
// under it, as History shows them) with its totals, one entry per conversation and the
// ones that couldn't be counted, as JSON.
if (flag("--tree")) {
  const want = value("--tree", "");
  const root = known.get(want);
  if (!root) { process.stderr.write(`no conversation ${want}\n`); process.exit(1); }
  process.stdout.write(JSON.stringify(treeOf(root)));
  process.exit(0);
}
// --costs: the numbers alone.
if (flag("--costs")) {
  const costs = {};
  for (const k of asked) {
    const root = known.get(k);
    if (!root) continue;
    const { totals, notCounted } = treeOf(root), out = new Set(notCounted.map((x) => x.key));
    costs[k] = { cost: totals.cost, kind: totals.costKind, own: !out.has(k) && root.totals?.cost > 0, helpers: out.size - (out.has(k) ? 1 : 0) };
  }
  process.stdout.write(JSON.stringify({ v: 1, at: now, costs, notes }));
  process.exit(0);
}
function treeOf(root) {
  const conversations = [], notCounted = [], entries = [];
  const seen = new Set();
  const nameOf = (s) => s.helper?.name || s.helper?.preset || s.sub?.type || clean(titleOf(s), 60);
  const visit = (s, parent) => {
    const k = keyOf(s);
    if (seen.has(k)) return;
    seen.add(k);
    const name = nameOf(s);
    if (!s.totals) {
      notCounted.push({ key: k, name, why: s.provider === "grok" || s.provider === "opencode" ? `${PROVIDERS[s.provider].name} has no token counts` : "its transcript isn't there" });
    } else {
      const t = s.totals;
      const inParent = heldByParent(s, parent);
      conversations.push({ key: k, name, provider: s.provider, model: modelOf(s), in: t.in, cacheWrite: t.cacheWrite, cacheRead: t.cacheRead, out: t.out, calls: t.calls, cost: t.cost, costKind: t.costKind, workMs: t.workMs, ...(t.standIns ? { standIns: t.standIns } : {}), ...(inParent ? { inParent } : {}) });
      entries.push({ key: k, totals: t, turns: turnsOf(s._t), ids: s._t.ids, inParent });
      if (t.cost == null && !inParent) {
        const missing = [...new Set(Object.keys(s._t.by).map((b) => b.split("@")[0]))].filter((m) => !rateOf(m));
        notCounted.push({ key: k, name, why: t.calls ? `no rate for ${missing.join(", ") || "its model"}` : "no model calls" });
      }
    }
    for (const c of [...(under.get(k) ?? [])].sort((a, b) => a.started - b.started)) visit(c, s);
  };
  visit(root, null);
  return { key: keyOf(root), totals: treeTotals(entries), conversations, notCounted };
}

const counts = {};
for (const s of rows) if (!s.readonly) counts[s.provider] = (counts[s.provider] ?? 0) + 1;

if (flag("--list")) {
  const tilde = (p) => (HOME && (p === HOME || p.startsWith(HOME + "/")) ? "~" + p.slice(HOME.length) : p);
  for (const s of rows) console.log([ago(s.updated, now).padStart(4), (PROVIDERS[s.provider]?.name ?? s.provider).padEnd(11), clean(tilde(s.cwd), 44).padEnd(44), titleOf(s)].join("  "));
  for (const n of notes) console.error(n);
} else {
  // core: the herdr-core whose notes were read (the Wipe dialog reads Pi's stats notes there).
  process.stdout.write(JSON.stringify({ v: 1, at: now, days, sessions: rows, counts, notes, limit, left, core: process.env.HC_SESSION || "default" }));
}

// --- --phone ---
// One reader at a time in a folder: `lock` names the process that reads. One that ended without taking it away doesn't
// hold it, and neither does another program that got its number since. Answers whether this one still has it.
function lockIn(dir, name = "lock") {
  const file = path.join(dir, name), own = `${process.pid} ${now} ${Math.random()}\n`, mine = `${file}.${process.pid}`;
  const text = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
  const reads = (was, at) => {
    const pid = Number.parseInt(was, 10);
    if (!(pid > 0) || pid === process.pid) return false;
    try { process.kill(pid, 0); } catch { return false; }
    let out;
    try { out = execFileSync("ps", ["-o", "stat=,lstart=", "-p", String(pid)], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" }, stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch (e) { return e?.code === "ENOENT"; }
    const [, state, began] = /^(\S+)\s+(.+)$/.exec(out) ?? [];
    return !state?.startsWith("Z") && !(Date.parse(began) > at + 2000);
  };
  // One that takes over may have moved it away by mistake, and puts it back at once (below): not there isn't lost yet.
  const held = () => { for (let i = 0; i < 20; i++) { const t = text(file); if (t !== null) return t === own; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10); } return false; };
  // Two that take over at once: the one whose name stands there in the end reads.
  fs.writeFileSync(mine, own, { mode: 0o600 });
  try {
    for (let i = 0; i < 5; i++) {
      try { fs.linkSync(mine, file); break; } catch (e) { if (e.code !== "EEXIST") throw e; }
      const was = text(file), at = stat(file)?.mtimeMs;
      if (was === null || at === undefined) continue; // it ended just now
      if (reads(was, at)) break;
      // Left behind. Taken away under another name, so that one somebody took meanwhile can be put back.
      try {
        fs.renameSync(file, `${mine}.old`);
        if (text(`${mine}.old`) !== was) { try { fs.linkSync(`${mine}.old`, file); } catch { /* there's another one */ } }
        fs.unlinkSync(`${mine}.old`);
      } catch { /* somebody else did */ }
    }
  } finally { fs.unlinkSync(mine); }
  if (!held()) process.exit(75);
  sweep(dir);
  process.on("exit", () => { if (held()) fs.unlinkSync(file); });
  return held;
}
// How a phone names a conversation: "claude:<id>", "agy:<id>", "?:<id>" when only the id is known.
function convOf(key) { return key.replace(/^antigravity\//, "agy/").replace("/", ":"); }
function convOfRow(s) { return s.provider === "claude" && s.readonly ? `${convOf(s.parent)}/${s.id}` : convOf(`${s.provider}/${s.id}`); }
function keyOfConv(conv) { return conv.replace(/^agy:/, "antigravity:").replace(":", "/"); }
// What was told before and wasn't found now, though it isn't gone: its agent couldn't be read, or it went to another
// project folder just while this one looked. It stays as it was told, and the others still find it as who started them.
// That last one goes for those that are gone too (`removed`), which tellPhone() leaves out but for their place.
// Of a Claude sub-agent that's gone while its conversation isn't, the folders stay that one's (`left`): it ran there.
function keepUnread() {
  const now = new Set(sessions.map(convOfRow));
  const left = new Map(); // conversation -> what was told of those of its sub-agents that are gone
  let dirs = null;
  const moved = (id, sub) => {
    const root = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(HOME, ".claude"), "projects");
    dirs ??= listed(root, "claude").filter((d) => d.isDirectory()).map((d) => path.join(root, d.name));
    return dirs.some((d) => stat(sub ? path.join(d, id, "subagents", `${sub}.jsonl`) : path.join(d, `${id}.jsonl`)));
  };
  for (const [conv, line] of phone.before) {
    if (now.has(conv)) continue;
    const [, provider, id, sub] = /^([^/]+)\/([^/]+)(?:\/(.+))?$/.exec(keyOfConv(conv)) ?? [];
    if (!provider) continue;
    const removed = !(phone.bad.has(provider) || (provider === "claude" && moved(id, sub)));
    const r = JSON.parse(line);
    if (removed && sub) { if (!left.has(id)) left.set(id, []); left.get(id).push(r); continue; }
    sessions.push({ provider, id: sub ?? id, cwd: r.folder ?? r.folders?.[0] ?? "", first: r.first ?? "", started: r.began ?? 0, updated: r.at ?? 0, stub: Boolean(r.stub), line, removed,
      ...(r.parent ? { parent: keyOfConv(r.parent), helper: r.helper ?? { name: "", preset: "" } } : {}), ...(sub || r.sub ? { readonly: true } : {}) });
  }
  for (const s of sessions) if (s.provider === "claude" && !s.readonly && !s.removed && left.has(s.id)) { if (s.line) s.line = JSON.stringify(withLeft(JSON.parse(s.line), left.get(s.id))); else s.left = left.get(s.id); }
}
// A row with the folders of those behind its own, and where they led. The same row when it has them all.
function withLeft(r, those) {
  const more = (k) => [...new Set([...(r[k] ?? []), ...those.flatMap((x) => x[k] ?? [])])], folders = more("folders"), real = more("real");
  return { ...r, folders, ...(real.length ? { real } : {}) };
}
// What was told of one last, or null.
function toldOf(conv) { const l = phone.before.get(conv); return l ? JSON.parse(l) : null; }
// What one was told to have gone on in stays its own, behind what's said now: a file that's cut short or overwritten doesn't name
// them all any more, and Antigravity's is only in the launcher's rules folder, which goes after a while. Told rows are only taken
// apart when theirs are others.
function withTold(conv, folders) {
  const line = phone.before.get(conv);
  if (!line || line.includes(`"folders":${JSON.stringify(folders)}`)) return folders;
  return [...new Set([...folders, ...(JSON.parse(line).folders ?? [])])];
}
// Where folders really are, those of them that are somewhere else than they're written: a link may lead into another workspace,
// and be gone or lead elsewhere the next time. So what was seen stays, and is asked again only when the conversation went on.
function realOf(conv, folders, seen, at) {
  const now = [...new Set(folders.map(stands))].filter((p) => !folders.includes(p));
  if (!now.length && !phone.before.get(conv)?.includes('"real":[')) return [];
  const was = toldOf(conv), had = was?.real ?? [];
  return was && was.at === at && JSON.stringify(was.seen) === JSON.stringify(seen) ? had : [...new Set([...had, ...now])];
}
// A row as a phone's part gets it.
function phoneRow(s, parent, subs) { return s.left ? withLeft(rowOf(s, parent, subs), s.left) : rowOf(s, parent, subs); }
function rowOf(s, parent, subs) {
  const parentConv = s.parent ? convOf(s.parent) : null;
  // Where it began: Codex and a Claude sub-agent say it in their file (the sub-agent's row has its starter's folder).
  const own = s.readonly && s.provider === "claude", went = s.folders ?? [];
  const folder = (s.provider === "codex" || own ? went[0] : s.cwd) || s.cwd || null;
  const folders = withTold(convOfRow(s), [...new Set([folder, own ? null : s.cwd, ...went].filter(Boolean))]);
  // Its files as they were when they were read: [size, time, path], so that somebody can tell later whether it went on since.
  const seen = (s.files ?? [s.file]).flatMap((f) => (f && kept[f] ? [[kept[f].s, kept[f].m, f]] : []));
  // A Codex one whose file wasn't read (codexFile()'s why) may have gone on in folders nobody knows: a stub says that too.
  // known: it's gone, but not the folders it had (codexForPhone()).
  const real = realOf(convOfRow(s), folders, seen, s.updated), more = { ...(real.length ? { real } : {}), ...(s.known ? { known: true } : {}) };
  if (s.stub || s.headless) return { conv: convOfRow(s), agent: s.provider === "antigravity" ? "agy" : s.provider, id: s.id, parent: parentConv, folders, seen, began: s.started, at: s.updated, stub: true, ...(s.why ? { why: s.why } : {}), ...more };
  const inParent = heldByParent(s, parent), t = s.totals ?? null;
  // A conversation with its own Claude sub-agents is one family, never told apart. A sub-agent's is its parent's.
  const family = own ? [] : [s, ...subs].filter((x) => x.totals).map((x) => ({ totals: x.totals, turns: turnsOf(x._t), ids: x._t.ids, inParent: heldByParent(x, s) }));
  const why = s.provider === "grok" || s.provider === "opencode" ? "counts" : !t ? s.why ?? "file" : !t.calls && !(t.cost > 0) ? "calls" : t.cost == null && !inParent ? "price" : null;
  return {
    conv: convOfRow(s), agent: s.provider === "antigravity" ? "agy" : s.provider, id: s.id, file: s.file ?? null, seen, folders, folder, folderGone: gone(folder),
    title: s.title ?? "", first: s.first ?? "", last: s.last ?? "", said: s.said ?? null, model: modelOf(s), branch: s.branch ?? "", began: s.started, at: s.updated, outside: s.via === "app",
    parent: parentConv, helper: s.readonly ? null : s.helper ?? null, sub: s.readonly ? { type: s.sub?.type ?? "" } : null,
    context: s.context ?? null, compactions: s.compactions ?? null, compacted: s.compacted ?? [],
    totals: t, why, inParent, family: family.length ? treeTotals(family) : null, turns: joined(family.flatMap((x) => x.turns)), ...more,
  };
}
async function tellPhone() {
  const byKey = new Map(sessions.map((s) => [keyOf(s), s])), subs = new Map();
  for (const s of sessions) if (s.readonly && s.provider === "claude" && !s.line) { if (!subs.has(s.parent)) subs.set(s.parent, []); subs.get(s.parent).push(s); }
  for (const list of subs.values()) list.sort((a, b) => a.started - b.started);
  const rows = new Map();
  for (const s of [...sessions].sort((a, b) => b.updated - a.updated)) {
    const conv = convOfRow(s);
    if (!s.removed && !rows.has(conv)) rows.set(conv, s.line ?? JSON.stringify(phoneRow(s, s.parent ? byKey.get(s.parent) : null, s.readonly ? [] : subs.get(keyOf(s)) ?? [])));
  }
  const gone = new Map([...phone.before].filter(([c]) => !rows.has(c)));
  const without = () => { const out = takenOut(); for (const [c, l] of rows) if (isOf(c, out)) { gone.set(c, l); rows.delete(c); } keepStarters(rows, gone, phone.origins); return out.size; };
  let wiped = without();
  const goneNow = [...phone.before.keys()].filter((c) => !rows.has(c));
  const told = [...rows].filter(([c, l]) => flag("--all") || phone.before.get(c) !== l).map(([, l]) => l);
  if (!phone.held()) return 75;
  // The cache first: whatever happens to the rest, what was read needn't be read again.
  keepIndex();
  keepWaiting();
  const agents = [...phone.bad].map(([agent, why]) => ({ agent: agent === "antigravity" ? "agy" : agent, why }));
  process.stdout.on("error", () => { /* write() below says it */ });
  const say = (text) => new Promise((done, no) => process.stdout.write(text, (e) => (e ? no(e) : done())));
  await say(`${JSON.stringify({ gone: goneNow })}\n`);
  for (let i = 0; i < told.length; i += 200) await say(`${told.slice(i, i + 200).join("\n")}\n`);
  await say(`${JSON.stringify({ done: { at: now, days, notes: agents, later: phone.waiting.length } })}\n`);
  // Only now is it told: a run that's stopped before this says the same again the next time.
  const file = path.join(phone.dir, "rows.ndjson");
  // Its time is when the agents were last read, so it changes with every run.
  if (!goneNow.length && ![...rows].some(([c, l]) => phone.before.get(c) !== l) && stat(file)) fs.utimesSync(file, new Date(), new Date());
  else for (let n = -1; n !== wiped; wiped = without()) {
    n = wiped;
    fs.writeFileSync(`${file}.tmp`, [...rows.values(), ""].join("\n"), { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  }
  return 0;
}
// What was wiped since this one began, or waits for its wipe: not a word of it is written any more. Asked again after each write,
// because a wipe takes out only what it finds there.
function takenOut() { return new Set([...[...phone.wiped].map((id) => `agy:${id}`), ...wipedSince(phone.dir, now)]); }
// What --packed works off.
function keepWaiting() {
  const file = path.join(phone.dir, "waiting.json"), text = JSON.stringify(phone.waiting);
  try { if (fs.readFileSync(file, "utf8") === text) return; } catch { /* none yet */ }
  fs.writeFileSync(`${file}.tmp`, text, { mode: 0o600 });
  fs.renameSync(`${file}.tmp`, file);
}
// Every entry stays until its file is gone (packed ones have a file of their own). Written again only when there's something to save: while a phone is looking
// this runs every few seconds, and a transcript's last lines are read again sooner than all of this is written.
function keepIndex() {
  let less = false;
  const mine = fileOf(takenOut());
  for (const [file, e] of Object.entries(cache)) {
    if (file.endsWith(ZST)) continue;
    if (mine(file)) { less = true; continue; }
    if (kept[file]) continue;
    try { fs.statSync(file); } catch (x) { if (NOT_THERE.has(x?.code)) { less = true; continue; } }
    kept[file] = e;
  }
  const was = stat(cacheFile)?.mtimeMs ?? 0;
  if (!less && !(dirty && (phone.bytes > 32 << 20 || now - was > 300e3 || now < was))) return;
  saveIndex(kept);
}
function saveIndex(files) {
  const began = Date.now(), all = Object.entries(files).filter(([f]) => !f.endsWith(ZST));
  try {
    for (let out = takenOut(), n = -1; n !== out.size; out = takenOut()) {
      n = out.size;
      const mine = fileOf(out);
      fs.writeFileSync(`${cacheFile}.tmp`, JSON.stringify({ v: PHONE_V, files: Object.fromEntries(n ? all.filter(([f]) => !mine(f)) : all) }), { mode: 0o600 });
      fs.renameSync(`${cacheFile}.tmp`, cacheFile);
    }
  } catch { /* the next read parses them again */ }
  phone.saved = { at: Date.now(), took: Date.now() - began };
}
// A first read can take longer than it's given (histread.js ends it), so what it has is saved as it goes, and the next one
// begins there. Never more than a tenth of its time.
function keepSoFar() {
  if (Date.now() - phone.saved.at >= Math.max(1000, 10 * phone.saved.took) && phone.held()) saveIndex({ ...cache, ...kept });
}
