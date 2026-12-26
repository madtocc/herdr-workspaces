#!/usr/bin/env node
// Takes conversations out of what the Mac's part for phones keeps of them (~/.herdr/phone/history: their titles, first and
// last question, the start of the last answer). A wipe runs it, in History, in the Agents list and in agywipe.js, right after it
// moved the files, whether Phone is on or off:
//
//   node forget.js <that folder> <agent>/<id> …
//
// A reader (scan.js --phone) may be running, and the worker has the rows in its memory. So it's written down first
// (`wiped.ndjson`, only ids and when): a reader that began before that leaves them out of all it writes and looks once more
// after each write, and the worker lets go of them. One that begins later goes by what's on the disk, so a conversation that's
// put back is there again.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FILE = "wiped.ndjson";
export const LEFT = ["rows.ndjson.tmp", "index.json.tmp"]; // what a reader that's ended in the middle of a write leaves behind
// The same of one that's ended right at its start (scan.js lockIn()) or of another wipe (put()): their names have its number in them.
const OF_ONE = /^(?:lock(?:\.packed)?\.(\d+)(?:\.old)?|\w+\.ndjson\.(\d+)\.forget|index\.json\.(\d+)\.forget)$/;
const LONG = 64 * 1024; // of that file: then its older half goes
const EARLY = 2000;     // ms: a wipe right before a reader began still counts for it
const convOf = (key) => key.replace(/^antigravity\//, "agy/").replace("/", ":");
const text = (file) => { try { return fs.readFileSync(file, "utf8"); } catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return null; throw e; } };
// Written beside it and put in its place. time: the time it keeps.
function put(file, what, time = null) {
  const tmp = `${file}.${process.pid}.forget`;
  try {
    fs.writeFileSync(tmp, what, { mode: 0o600 });
    if (time) fs.utimesSync(tmp, time, time);
    fs.renameSync(tmp, file);
  } finally { fs.rmSync(tmp, { force: true }); }
}

// What was wiped since then: a Set of "<agent>:<id>" as phones name them.
export function wipedSince(dir, ms) {
  const out = new Set();
  for (const l of (text(path.join(dir, FILE)) ?? "").split("\n")) {
    if (!l) continue;
    try { const [at, conv] = JSON.parse(l); if (at >= ms - EARLY) out.add(conv); } catch { /* cut off */ }
  }
  return out;
}
// Whether a conversation is one of these, or a sub-agent of one.
export const isOf = (conv, set) => set.has(conv) || set.has(conv.split("/")[0]);
// Whether a file is one of theirs, by the id in its path (…/<id>.jsonl, …_<id>.jsonl, …/<id>/…).
export function fileOf(set) {
  const ids = [...set].map((c) => c.slice(c.indexOf(":") + 1)).filter(Boolean);
  return (file) => ids.some((id) => { for (let i = file.indexOf(id); i >= 0; i = file.indexOf(id, i + 1)) if (/^$|[/_-]/.test(file[i - 1] ?? "") && /^$|[/.]/.test(file[i + id.length] ?? "")) return true; return false; });
}

// Takes away what programs that aren't there any more left in the folder under their number.
export function sweep(dir) {
  for (const f of fs.readdirSync(dir)) {
    const pid = Number(OF_ONE.exec(f)?.slice(1).find(Boolean));
    if (pid > 0 && !runs(pid)) fs.rmSync(path.join(dir, f), { force: true });
  }
}
const runs = (pid) => { try { return process.kill(pid, 0); } catch (e) { return e.code === "EPERM"; } };

// One that's gone while a conversation it started is there keeps its place, without a word of it: what it started is held back
// from a phone by its folders too, and would show without them. rows: conv -> its line, those that are there; it gets the
// places. gone: the same of those that aren't. ledger: ledgerText()'s. since: when the agents were last read, if what was started
// after that has no row yet.
export function keepStarters(rows, gone, ledger, since = null) {
  if (!gone.size) return;
  const read = (lines) => new Map([...lines].map(([c, l]) => [c, JSON.parse(l)]));
  for (const p of places(read(rows), read(gone), ledger, since)) rows.set(p.conv, JSON.stringify(p));
}
// The ledger of who started whom (~/.herdr/resume/origins), and with it the lines it hasn't got yet (owed: ~/.herdr/phone/owed.json, by
// ws-switcher's phone/owed.js): "" when there's none, null when they can't be read now.
export function ledgerText(file, owed = null) {
  const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch (e) { return e.code === "ENOENT" ? "" : null; } }, said = read(file), more = owed ? read(owed) : "";
  if (said === null || !more) return more === null ? null : said;
  try { const { begun = [], lines = [] } = JSON.parse(more); return [said, ...lines, ...begun.map(([l]) => l)].join("\n"); } catch { return said; } // cut off
}
// The same over rows (the worker has them in its memory, histread.js): what's left of those of `gone` that started one of `there`,
// or that may have, by the ledger, or that started one of those. While the ledger can't be read that may be any of them.
export function places(there, gone, ledger, since = null) {
  const out = new Map(), byId = new Map(), started = ledger === null ? null : startersIn(ledger, gone);
  for (const conv of gone.keys()) { const id = idOf(conv); if (!byId.has(id)) byId.set(id, []); byId.get(id).push(conv); }
  // What was started since the last read has no row yet: the ledger knows it alone, and by whom.
  const unread = started && since !== null ? started.after(since).filter((r) => !there.has(r.conv) && !gone.has(r.conv)) : [];
  const left = started ? [...there.values(), ...unread] : [], keep = (conv) => {
    if (there.has(conv) || out.has(conv) || !gone.has(conv)) return;
    const own = [...gone.values()].filter((r) => r.conv.startsWith(`${conv}/`)), p = placeOf(gone.get(conv), own); // its sub-agents are one with it
    out.set(conv, p);
    left.push(p);
  };
  // One that a session held since then may have started something nobody has noted yet: its place stays until the next read.
  for (const conv of gone.keys()) if (!conv.includes("/") && (!started || (since !== null && started.lately(conv, since)))) keep(conv);
  while (left.length) {
    const r = left.pop(), { convs, ids } = started ? started(r) : { convs: [], ids: [] };
    for (const conv of [r.parent, ...convs, ...ids.flatMap((id) => byId.get(id) ?? [])]) if (conv) keep(conv);
  }
  return [...out.values()];
}
const idOf = (conv) => conv.slice(conv.indexOf(":") + 1);
function placeOf(r, own) {
  const agent = r.conv.slice(0, r.conv.indexOf(":")), all = (k) => [...new Set([r, ...own].flatMap((x) => x[k] ?? []))], real = all("real");
  // A Codex one whose file was never read: its folders can't be known any more.
  const untold = agent === "codex" && !r.known && ["later", "node", "file"].includes(r.why);
  return { conv: r.conv, agent, id: idOf(r.conv), parent: r.parent ?? null, folders: all("folders"), ...(real.length ? { real } : {}), seen: [], began: r.began, at: r.at, stub: true, removed: true, ...(untold ? { why: "file" } : {}) };
}
// Who may have started a row, by the ledger's lines (originfacts.js in ws-switcher has the format): row -> { convs, ids }. Which start
// was whose, and what a terminal held then, is ties.js's to say (originfacts.js, holds.js). Here it's enough that it may be, because
// a place that nobody needs shows nothing.
const AGENT = { "claude-code": "claude", antigravity: "agy" };
const SOON = 5e3, WINDOW = 15 * 60e3, LATE = 120e3; // EARLY and WINDOW there, and holds.js's LATE
const plain = (folder) => folder.replace(/(.)\/+$/, "$1").normalize("NFC").toLowerCase();
function startersIn(text, gone) {
  const byConv = new Map(), byPlace = new Map(), byTerminal = new Map(), held = new Map(), sat = new Map();
  const add = (map, k, x) => { if (map.has(k)) map.get(k).push(x); else map.set(k, [x]); }, all = [];
  for (const l of text.split("\n")) {
    const f = l.split("\t"), at = Number(f[0]), agent = AGENT[f[3]] ?? f[3], what = f[4], word = (w) => (w && w !== "-" ? w : null);
    if (f.length !== 9 || !f[0] || !Number.isFinite(at) || !word(what) || f[1] === "place") continue;
    const conv = what.startsWith("/") ? null : `${agent}:${what}`, t = word(f[2]);
    if (conv && t) { add(held, t, { conv, at }); add(sat, conv, { t, at }); }
    if (!["session", "start", "run", "person", "unattended"].includes(f[1])) continue;
    const helper = f[1] === "session" || f[1] === "start", s = { at, conv, agent, folder: conv ? null : plain(what), from: helper ? word(f[5]) : null, by: helper ? word(f[6]) : null };
    if (conv) add(byConv, conv, s); else add(byPlace, `${agent}\t${s.folder}`, s);
    all.push(s);
    if (t) add(byTerminal, t, s);
  }
  const soon = (s, r) => r.began >= s.at - SOON && r.began <= s.at + WINDOW, lost = [...gone.values()].filter((r) => !r.conv.includes("/"));
  const by = (r) => {
    const convs = new Set(), ids = new Set(), been = new Set(), agent = r.conv.slice(0, r.conv.indexOf(":"));
    const starts = [...(byConv.get(r.conv) ?? []), ...(r.folders ?? []).flatMap((at) => (byPlace.get(`${agent}\t${plain(at)}`) ?? []).filter((s) => soon(s, r))),
      ...(sat.get(r.conv) ?? []).flatMap(({ t, at }) => (byTerminal.get(t) ?? []).filter((s) => s.at <= at + SOON))];
    for (let s; (s = starts.pop());) {
      if (s.from) ids.add(s.from);
      if (!s.by || been.has(`${s.by} ${s.at}`)) continue;
      been.add(`${s.by} ${s.at}`);
      for (const h of held.get(s.by) ?? []) if (h.at <= s.at + LATE) convs.add(h.conv);
      for (const up of byTerminal.get(s.by) ?? []) if (up.at <= s.at + SOON) {
        if (up.folder) for (const g of lost) if (g.conv.startsWith(`${up.agent}:`) && soon(up, g) && g.folders?.some((at) => plain(at) === up.folder)) convs.add(g.conv);
        starts.push(up);
      }
    }
    return { convs: [...convs], ids: [...ids] };
  };
  // Those that began after that, as rows without a word: by their conversation, or only by agent and folder.
  by.after = (ms) => all.filter((s) => s.at >= ms - SOON).map((s) => ({ conv: s.conv ?? `${s.agent}:`, parent: null, folders: s.folder ? [s.folder] : [], began: s.at }));
  by.lately = (conv, ms) => (sat.get(conv) ?? []).some((x) => x.at >= ms - SOON);
  return by;
}

// keys: ["claude/<id>", …], as History has them. What can't be read any more goes whole: the next read makes it anew.
export function forget(dir, keys) {
  if (!fs.existsSync(dir)) return;
  const began = Date.now(), log = path.join(dir, FILE), had = text(log) ?? "";
  if (had.length > LONG) put(log, had.slice(had.indexOf("\n", had.length >> 1) + 1));
  fs.appendFileSync(log, [...new Set(keys.map(convOf))].map((c) => `${JSON.stringify([Date.now(), c])}\n`).join(""), { mode: 0o600 });
  sweep(dir);
  // Another wipe at the same moment may have put back what this one took out, or this one what that one did.
  for (let convs = wipedSince(dir, began), n = 0; n !== convs.size; convs = wipedSince(dir, began)) { n = convs.size; strip(dir, convs); }
}
function strip(dir, convs) {
  // What a reader left behind that was ended in the middle of a write. One that's still there looks after its own.
  if (!reading(dir)) for (const n of LEFT) fs.rmSync(path.join(dir, n), { force: true });
  const rows = path.join(dir, "rows.ndjson"), told = text(rows);
  if (told !== null) {
    const at = fs.statSync(rows).mtime; // that's when the agents were last read
    const all = new Map(), there = new Map(), gone = new Map();
    for (const l of told.split("\n")) if (l) { try { const { conv, removed } = JSON.parse(l); all.set(conv, l); (removed || isOf(conv, convs) ? gone : there).set(conv, l); } catch { /* cut off: the next read tells it again */ } }
    keepStarters(there, gone, ledgerText(path.join(dir, "../../resume/origins"), path.join(dir, "../owed.json")), Number(at));
    const left = [...[...all.keys()].filter((c) => there.has(c)).map((c) => there.get(c)), ""].join("\n");
    if (left !== told) put(rows, left, at);
  }
  const index = path.join(dir, "index.json"), kept = text(index), mine = fileOf(convs);
  if (kept === null) return;
  let c = null;
  try { c = JSON.parse(kept); } catch { /* it's only a cache */ }
  if (!c?.files) return fs.rmSync(index, { force: true });
  const files = Object.entries(c.files), left = files.filter(([f]) => !mine(f));
  if (left.length !== files.length) put(index, JSON.stringify({ ...c, files: Object.fromEntries(left) }));
}
// Whether a reader is there: the number in its lock (scan.js lockIn()) is a program's.
function reading(dir) {
  const pid = Number.parseInt(text(path.join(dir, "lock")) ?? "", 10);
  return pid > 0 && runs(pid);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, ...keys] = process.argv.slice(2);
  if (!dir || !keys.length || !keys.every((k) => /^[a-z]+\/[\w.-]+$/.test(k))) { process.stderr.write("forget.js <folder> <agent>/<id> …\n"); process.exit(64); }
  try { forget(path.resolve(dir), keys); } catch (e) { process.stderr.write(`${e?.code ?? e?.name}\n`); process.exit(1); }
}
