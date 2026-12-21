// The connectors' files (connfacts.js has their shapes). Node only. No credential is kept here: reads go through a
// Claude account's own connectors (claude.js). Everything under ~/.herdr/connectors is the person's alone: folders 0700, files 0600, each written whole
// (a 0600 temp file renamed over it) under one lock (a folder only one process can make; stale after 30 s).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { DIR, parseConnections, serializeConnections, plainWs, parseHolds, serializeHolds, noteHold, accountKey, parseAccounts, serializeAccounts,
  parseRequests, serializeRequests, requestId, USAGE_BYTES, USAGE_KEEP, parseMeasured, serializeMeasured, noteMeasured, seenKey } from "../connfacts.js";

export class ConnectorError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}

export const root = () => path.join(os.homedir(), DIR);
const wsDir = (ws) => {
  if (!plainWs(ws)) throw new ConnectorError("usage", "not a workspace id");
  return path.join(root(), ws);
};
export const accountsFile = () => path.join(root(), "accounts.json");
export const connectionsFile = (ws) => path.join(wsDir(ws), "connections.json");

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = fs.statSync(dir);
  if ((st.mode & 0o777) !== 0o700) fs.chmodSync(dir, 0o700);
}
const readText = (file) => { try { return fs.readFileSync(file, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };
function writeAtomic(file, text) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

const LOCK_STALE_MS = 30e3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// fn runs while this process holds the connectors' lock. Never around a network call.
export async function withLock(fn) {
  ensureDir(root());
  const lock = path.join(root(), ".lock");
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(lock, { mode: 0o700 }); break; }
    catch (e) {
      if (e.code !== "EEXIST") throw e;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > LOCK_STALE_MS) { fs.rmdirSync(lock); continue; } } catch { /* gone meanwhile */ }
      if (i > 200) throw new ConnectorError("busy", "Connectors are busy: try again in a moment");
      await sleep(50);
    }
  }
  try { return await fn(); } finally { try { fs.rmdirSync(lock); } catch { /* already gone */ } }
}

export function readConnections(ws) {
  const r = parseConnections(readText(connectionsFile(ws)));
  if (r.error) throw new ConnectorError("failed", `${r.error}: fix it, or move ~/.herdr/connectors/${ws}/connections.json aside`);
  return r.file;
}
// What the last look at this Mac's accounts found (cli.js status), or null.
export const readAccounts = () => parseAccounts(readText(accountsFile()));
export function writeAccounts(a) { writeAtomic(accountsFile(), serializeAccounts(a)); }
export function writeConnections(ws, file) { writeAtomic(connectionsFile(ws), serializeConnections(file)); }
export const newId = (prefix) => `${prefix}-${crypto.randomBytes(8).toString("hex").replace(/[^a-z0-9]/g, "").slice(0, 12)}`;

// --- holds (connfacts noteHold): reads waiting on a Claude account's plan limit or one account's rate limit ---

export const holdsFile = () => path.join(root(), "holds.json");
export const readHolds = () => parseHolds(readText(holdsFile()));
export async function holdReads({ kind, ws = null, connection = null, via = null, retryAfterS = null, until = null, now = Date.now() }) {
  return withLock(() => { const h = noteHold(readHolds(), { kind, ws, connection, via, retryAfterS, until, now }); writeAtomic(holdsFile(), serializeHolds(h)); return h; });
}
// A good read lifts its Claude account's plan hold (via) and, with ws and connection, that connection's rate hold.
export async function liftHold({ via = null, ws = null, connection = null } = {}) {
  const h0 = readHolds();
  const akey = accountKey(via), key = ws && connection ? `${ws}/${connection}` : null;
  if (!(akey && h0.accounts[akey]) && !(key && h0.connections[key])) return;
  await withLock(() => {
    const h = readHolds();
    if (akey) delete h.accounts[akey];
    if (key) delete h.connections[key];
    writeAtomic(holdsFile(), serializeHolds(h));
  });
}

// A connection whose connector stopped answering (the Claude account signed out, the connector no longer authorized)
// or that reported another identity: marked for attention with why, so Connectors says what stopped and how to fix it.
// Only while it's still reached the same way (via): a connection changed meanwhile isn't touched. A good read marks it
// connected again (markConnected). me: the identity read instead; one Herdr isn't sure of (Gmail, connfacts gmailSenders)
// is kept as `seen`, for the person to confirm. identity (markConnected): the identity as the person just confirmed it.
export async function markAttention(ws, connection, via, why, { me = null, now = Date.now() } = {}) {
  const seen = me?.unsure ? { senders: me.senders, top: me.top } : null;
  return withLock(() => {
    const f = readConnections(ws);
    const c = f.connections.find((x) => x.id === connection);
    if (!c || JSON.stringify(c.via) !== JSON.stringify(via) || (c.status !== "connected" && c.why === why && seenKey(c.seen) === seenKey(seen))) return false;
    const { seen: _old, ...rest } = c;
    writeConnections(ws, { ...f, connections: f.connections.map((x) => (x.id === connection ? { ...rest, status: "attention", why, attentionAt: now, ...(seen ? { seen } : {}) } : x)) });
    return true;
  });
}
export async function markConnected(ws, connection, via, { identity = null, now = Date.now() } = {}) {
  const c0 = readConnections(ws).connections.find((x) => x.id === connection);
  if (!c0 || c0.status === "connected") return false;
  return withLock(() => {
    const f = readConnections(ws);
    const c = f.connections.find((x) => x.id === connection);
    if (!c || JSON.stringify(c.via) !== JSON.stringify(via)) return false;
    const next = { ...c, ...(identity ? { identity } : {}), status: "connected", verifiedAt: now };
    delete next.why; delete next.attentionAt; delete next.seen;
    writeConnections(ws, { ...f, connections: f.connections.map((x) => (x.id === connection ? next : x)) });
    return true;
  });
}

// --- measured.json (connfacts noteMeasured): what the newest read runs used, for Setup's estimate ---
// Written by a reader as it ends (synchronously: it runs in the exit handler), whole and atomically. Two readers ending at
// once may each keep their own run: either is a real measurement, so no lock is taken.
export const measuredFile = () => path.join(root(), "measured.json");
export const readMeasured = () => parseMeasured(readText(measuredFile()));
export function recordMeasured({ service, kind, run, at }) {
  const before = readMeasured();
  const next = noteMeasured(before, { service, kind, run, at });
  if (next !== before) writeAtomic(measuredFile(), serializeMeasured(next));
}

// --- one-time lookups (connfacts "one-time lookups"): requests, results, usage ---

export const requestsFile = (ws) => path.join(wsDir(ws), "requests.json");
export function readRequests(ws) {
  const r = parseRequests(readText(requestsFile(ws)));
  if (r.error) throw new ConnectorError("failed", `${r.error}: move ~/.herdr/connectors/${ws}/requests.json aside`);
  return r.file;
}
export function writeRequests(ws, file) { writeAtomic(requestsFile(ws), serializeRequests(file)); }
const resultFile = (ws, id) => {
  if (!requestId(id)) throw new ConnectorError("usage", "not a request id");
  return path.join(wsDir(ws), "results", `${id}.json`);
};
export function writeResult(ws, id, value) { writeAtomic(resultFile(ws, id), JSON.stringify(value) + "\n"); }
export function readResult(ws, id) { const t = readText(resultFile(ws, id)); try { return t == null ? null : JSON.parse(t); } catch { return null; } }
export function dropResult(ws, id) { try { fs.unlinkSync(resultFile(ws, id)); } catch { /* not there */ } }
// The ids of the results on disk (a request's, once read and until its requester takes it).
export function resultIds(ws) {
  let names;
  try { names = fs.readdirSync(path.join(wsDir(ws), "results")); } catch { return []; }
  return names.map((n) => /^(rq-[a-z0-9]{8,20})\.json$/.exec(n)?.[1]).filter(Boolean);
}

// usage.jsonl: one JSON line appended (O_APPEND, 0600), never a payload. Throws when it can't be written: a lookup is
// then refused before anything is read. Kept to its newest lines once it passes USAGE_BYTES (under the lock).
// A Google Calendar source's followed meetings by Google's event id: { "<item key>": "<event id>" } (ids only, never a
// title or a time). Google's list of events leaves out a cancelled or deleted one, so a followed meeting that leaves the
// range is looked up by its id (get_event) to say whether it was cancelled or moved. Not a position: a missing entry
// only makes the words vaguer ("no longer in range"). <ws>/events/<agent>.<source>.json, 0600.
const eventIdsFile = (ws, agent, source) => {
  if (!plainWs(agent) || !plainWs(source)) throw new ConnectorError("usage", "not an agent or source id");
  return path.join(wsDir(ws), "events", `${agent}.${source}.json`);
};
const EVENT_KEY = /^[0-9a-z]{9}$/;
export function readEventIds(ws, agent, source) {
  let o = null;
  try { o = JSON.parse(readText(eventIdsFile(ws, agent, source)) ?? "null"); } catch { o = null; }
  const ids = o && typeof o === "object" && o.v === 1 && o.ids && typeof o.ids === "object" ? o.ids : {};
  return Object.fromEntries(Object.entries(ids).filter(([k, v]) => EVENT_KEY.test(k) && typeof v === "string" && /^[A-Za-z0-9_.@-]{1,1024}$/.test(v)));
}
export function writeEventIds(ws, agent, source, ids) {
  writeAtomic(eventIdsFile(ws, agent, source), JSON.stringify({ v: 1, ids }) + "\n");
}

// How long a stretch of time (seconds) a Slack source's next read asks for, after one that ran out of time: { v: 1, s, r, n, m }.
// r: whether its replies end with the stretch too (0 no, they're read up to now; 1 from the next read on; 2 already so).
// n: the reads that ended in time since it last changed. m: the longest that did before a longer one ran out of time.
// Not a position: without it a read asks for everything since the position. Gone once the source has caught up.
// <ws>/stretch/<agent>.<source>.json, 0600.
const stretchFile = (ws, agent, source) => {
  if (!plainWs(agent) || !plainWs(source)) throw new ConnectorError("usage", "not an agent or source id");
  return path.join(wsDir(ws), "stretch", `${agent}.${source}.json`);
};
export function readStretch(ws, agent, source) {
  try { const o = JSON.parse(readText(stretchFile(ws, agent, source)) ?? "null"), int = (v) => (Number.isInteger(v) && v > 0 ? v : 0); return int(o?.s) ? { s: o.s, r: Math.min(2, int(o.r)), n: int(o.n), m: int(o.m) } : null; } catch { return null; }
}
export function writeStretch(ws, agent, source, v) {
  if (v) writeAtomic(stretchFile(ws, agent, source), JSON.stringify({ v: 1, s: v.s, r: v.r, n: v.n, m: v.m }) + "\n");
  else try { fs.unlinkSync(stretchFile(ws, agent, source)); } catch { /* none was kept */ }
}

export const usageFile = (ws) => path.join(wsDir(ws), "usage.jsonl");
export function appendUsage(ws, rec) {
  const file = usageFile(ws);
  ensureDir(path.dirname(file));
  const line = JSON.stringify({ v: 1, ...rec, t: Date.now() }) + "\n";
  const fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT, 0o600);
  try { fs.writeSync(fd, line); } finally { fs.closeSync(fd); }
  let size = 0;
  try { size = fs.statSync(file).size; } catch { /* gone meanwhile */ }
  if (size > USAGE_BYTES) {
    const lines = readText(file).split("\n").filter(Boolean);
    // The newest lines that fit in three quarters of the cap (and at most USAGE_KEEP), so a month of checks is kept and the
    // next appends don't rewrite the file again at once.
    const cap = Math.floor(USAGE_BYTES * 3 / 4);
    let from = lines.length, bytes = 0;
    while (from > 0 && lines.length - from < USAGE_KEEP && bytes + lines[from - 1].length + 1 <= cap) { from--; bytes += lines[from].length + 1; }
    writeAtomic(file, lines.slice(from).join("\n") + "\n");
  }
}
