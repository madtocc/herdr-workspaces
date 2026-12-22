#!/usr/bin/env node
// An always-on agent's Gmail source on a connected account (Workspace settings > Connectors). Read-only: read runs on the
// account's Claude account (connectors/gmail.js: Haiku, allowed only search_threads, list_labels and get_message by exact
// name on the claude.ai Gmail connector; every other tool refused, every tool that sends, drafts, labels, trashes or
// marks read denied by name). The first run lists each selected label's recent messages as ids, dates and labels only
// (search_threads, metadata only: no subject, no text); a check that finds a message it hasn't seen opens it in a second
// run (get_message in MINIMAL format: sender, subject, Gmail's snippet, date and labels; never the body, an attachment
// or another message of its conversation). Nothing it runs adds or removes a label or marks a message read.
//
//   node connector-gmail-read.mjs ./src-<id>.json     (stdin: the version 1 input)
//
// The config (Herdr writes it beside the agent's report, 0600; approval pins it, so a changed selection, account, model
// or tool list needs approving again). No token in it:
//   { "version": 2, "connector": { "ws": "<workspace>", "agent": "<agent id>", "source": "<source id>", "connection": "c-…",
//     "via": { "kind": "claude", "account": "<Settings > Accounts id>" }, "user": "<the Google account's address>",
//     "access": "haiku:<the read tools>" }, "account": "<the same address>", "labels": { "<label id>": "<name>" } }
//
// Before anything is read: this exact config is the one approved for that source in the workspace's agents.json; the
// connection is still in that workspace, connected, Gmail, reached through the same Claude account, the same verified
// address; the approved model and tools are still Herdr's read list; no hold (a plan limit on that Claude account, a
// rate limit) is on it. In each run, the account must read as the same address, and every list must be of a selected
// label and every opened message one that was asked for: anything else rejects the whole page, and the position stays.
//
// What it reports: each message under one of the selected labels that arrives after the source starts (its first check
// only takes the position), or gets one of them within 3 days of arriving, once, whichever and however many of the
// selected labels it has. Each message is judged on its own labels: a reply in a conversation that has a selected label
// comes only when the reply itself has one, and one without is never opened. Items:
//   { id: "gm-<hash of the message id>", thread: "gm-t<hash of its conversation>" (a later reply that also comes
//     updates the same finding), revision: 1, at: the message's time with this Mac's offset, author: the sender,
//     text: "\"<subject>\" under <its selected labels>: <excerpt>", url: the message in Gmail, opened as that account }
// The cursor is "gm1:<labels>:<floor>:<message><minute>.…" (hashes and base 36 minutes; under 500 characters): the
// floor is the oldest minute still followed (3 days back at most), and the messages seen since then. A message at or
// after the floor that isn't in the cursor is new. A label that can't be read (deleted or renamed in Gmail, no
// permission, more than 3 pages) is a coverage gap: the others are read, the selection stays, and its messages come
// once it's readable again (within the 3 days). A changed set of labels takes the position again. More new messages
// than a page holds come over pages, oldest first.
//
// Exit codes are connector-slack-read.mjs's (alwaysrun.js says them on the agent's page): 2 usage or a config outside the
// folder, 3 a config that doesn't read, 4 this config isn't the approved one, 5 the account isn't the connected one any
// more, 8 rate limited, 9 the read was refused or its answer rejected, 12 the Claude account reached its plan's usage
// limit, 13 the account needs attention, 14 the approved model or read tools aren't Herdr's read list any more, 15 its
// reads wait on a hold, 16 Claude Code isn't installed, 17 the connector's tools differ from Herdr's read list (a read
// tool it names isn't offered: renamed or removed; nothing is read until the list names the real ones).
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { watch, open, gmailQuery, OPEN_MAX } from "../connectors/gmail.js";
import { RunError, CHECK_MS } from "../connectors/claude.js";
import { readConnections, holdReads, liftHold, markAttention, markConnected, readHolds, appendUsage, recordMeasured } from "../connectors/store.js";
import { runRefusal } from "../connectors/cli.js";
import { identityMatches, holdFor, accessOf, identityLabel, mismatchWords, GOOGLE_EMAIL, gmailLabelOk } from "../connfacts.js";
import { parseAgentsFile, agentsPath, sourceIdentity, GMAIL_LABELS_MAX } from "../alwaysfacts.js";

const LATE_MIN = 3 * 24 * 60;  // a label given within 3 days of a message's arrival still counts
const CURSOR_MAX = 500;
const SUBJECT_MAX = 100, EXCERPT_MAX = 160;
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

const fail = (code, why) => { process.stderr.write(`connector-gmail-read: ${why}\n`); process.exit(code); };

// --- the config, and that it's the approved one ---
let input;
try { input = JSON.parse(fs.readFileSync(0, "utf8")); } catch { input = null; }
const file = process.argv[2];
if (!input || input.version !== 1 || !file) fail(2, "usage: connector-gmail-read.mjs <config.json> (version 1 input on stdin)");
const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
const here = real(process.cwd()), target = real(path.resolve(file));
if (!here || !target || !target.startsWith(here + path.sep)) fail(2, "the config must be inside the source's folder");
let bytes, cfg;
try { bytes = fs.readFileSync(target); cfg = JSON.parse(bytes.toString("utf8")); } catch { fail(3, "the config isn't JSON"); }
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
if (!isObj(cfg) || cfg.version !== 2 || !isObj(cfg.connector)) fail(3, "the config isn't a version 2 connector config");
const cn = cfg.connector;
if (![cn.ws, cn.agent, cn.source].every((x) => PLAIN.test(String(x ?? ""))) || !/^c-[a-z0-9]{6,20}$/.test(String(cn.connection ?? ""))) fail(3, "the config doesn't name its workspace, agent, source and connection");
if (!isObj(cn.via) || cn.via.kind !== "claude" || !/^(main|[a-z0-9][a-z0-9_-]{0,31})$/.test(String(cn.via.account ?? ""))) fail(3, "the config doesn't name its Claude account");
if (!GOOGLE_EMAIL.test(String(cn.user ?? "")) || cfg.account !== cn.user) fail(3, "the config's account isn't a Google account's address");
// Never a read without a label: an empty selection must not mean the whole mailbox.
const labels = isObj(cfg.labels) ? cfg.labels : {};
if (!Object.keys(labels).length || Object.keys(labels).length > GMAIL_LABELS_MAX || !Object.entries(labels).every(([k, v]) => gmailLabelOk(k) && typeof v === "string")) fail(3, `the config needs 1 to ${GMAIL_LABELS_MAX} labels (id: name)`);
const me = String(cn.user);

const home = os.homedir();
const agentDir = real(`${home}/.herdr/always-on/${cn.ws}/${cn.agent}`);
if (!agentDir || agentDir !== here) fail(4, "this config isn't in its agent's folder: nothing was read");
if (process.env.HERDR_ALWAYS_SOURCE && process.env.HERDR_ALWAYS_SOURCE !== cn.source) fail(4, "this config belongs to another source: nothing was read");
let agentsText = null;
try { agentsText = fs.readFileSync(agentsPath(home, cn.ws), "utf8"); } catch { agentsText = null; }
const agents = parseAgentsFile(agentsText);
const src = agents.agents?.find((a) => a.id === cn.agent)?.sources?.find((s) => s.id === cn.source) ?? null;
const sha = crypto.createHash("sha256").update(bytes).digest("hex");
let approved = false;
if (src && src.meta?.connection === cn.connection && src.approval?.identity) {
  try {
    const id = JSON.parse(src.approval.identity);
    const pin = String(id.script ?? "");
    const pinned = pin.split(";").some((part) => { const i = part.lastIndexOf("="); return i > 0 && part.slice(i + 1) === sha && real(part.slice(0, i)) === target; });
    approved = pinned && src.approval.identity === sourceIdentity(src, pin);
  } catch { approved = false; }
}
if (!approved) fail(4, "this config isn't the one approved for its source: approve the source in the agent's Setup. Nothing was read");

// Each approved check leaves one usage line (Connectors > Usage): its read runs (model, tokens, the cost Claude
// reports), its tool calls, how many items it handed over, and how it ended. Never a payload.
const usage = { started: Date.now(), runs: 0, tools: 0, handed: null, run: null };
const addRun = (u) => {
  if (!u) return;
  if (!usage.run) { usage.run = { ...u }; return; }
  for (const k of ["inputTokens", "outputTokens", "cacheReadTokens", "cacheCreationTokens", "costUSD", "turns", "ms"]) usage.run[k] = (usage.run[k] ?? 0) + (u[k] ?? 0);
};
process.on("exit", (code) => {
  try { appendUsage(cn.ws, { kind: "scheduled", at: usage.started, ws: cn.ws, agent: cn.agent, source: cn.source, connection: cn.connection, service: "gmail", calls: usage.tools,
    runs: usage.runs, ...(usage.run ? { run: usage.run } : {}), results: usage.handed ?? 0, outcome: code === 0 ? (usage.handed ? "ok" : "quiet") : "stopped", code }); } catch { /* the check's own result stands */ }
  try { if (code === 0 && usage.run) recordMeasured({ service: "gmail", kind: usage.handed ? "data" : "quiet", run: usage.run, at: usage.started }); } catch { /* an estimate, not the check */ }
});

// The connection: still here, connected, the same Claude account and address, the approved access still Herdr's.
let conn;
try { conn = readConnections(cn.ws).connections.find((c) => c.id === cn.connection) ?? null; } catch { conn = null; }
if (!conn || conn.service !== "gmail") fail(5, "the connected account isn't in this workspace any more: nothing was read");
if (JSON.stringify(conn.via) !== JSON.stringify(cn.via)) fail(5, `${conn.name} is reached through another Claude account now, not the one this source was approved with: nothing was read`);
if (conn.identity.user !== me) fail(5, `${conn.name} is now ${identityLabel(conn)}, not the account this source was approved for: nothing was read`);
if (conn.status !== "connected") fail(13, `${conn.name} needs attention in Workspace settings > Connectors: nothing was read`);
if (cn.access !== accessOf("gmail")) fail(14, "Herdr's Gmail read tools or model changed since this source was approved: approve it again in Setup. Nothing was read");
if (holdFor(readHolds(), cn.ws, cn.connection, Date.now(), cn.via)) fail(15, "its reads are waiting (a plan limit or a rate limit): nothing was read");

// Both runs together stay under Herdr's limit for a check, so a slow one ends here, with its usage line and its reason.
const opts = { deadline: usage.started + CHECK_MS };
// A read run that stopped: what it means for the account, then the exit (the position stays).
async function stopped(e) {
  if (e instanceof RunError && e.usage) addRun(e.usage);
  if (!(e instanceof RunError)) fail(9, "the read stopped on an error");
  usage.runs += e.ran || e.usage ? 1 : 0;
  usage.tools += Number(e.calls) || 0;
  const words = runRefusal(e, conn.name).error;
  if (e.kind === "signed-out" || e.kind === "not-authorized") { await markAttention(cn.ws, conn.id, conn.via, words).catch(() => {}); fail(13, words); }
  if (e.kind === "plan") { await holdReads({ kind: "plan", via: conn.via, until: e.until ?? null }).catch(() => {}); fail(12, words); }
  if (e.kind === "rate") { await holdReads({ kind: "rate", ws: cn.ws, connection: conn.id }).catch(() => {}); fail(8, words); }
  if (e.kind === "missing") fail(16, words);
  if (e.kind === "tool" && e.missing) fail(17, words);
  fail(9, words);
}
// Who a run read as: the same Google account, else nothing of it is used.
async function sameAccount(who) {
  if (identityMatches(who, conn.identity)) return;
  const why = mismatchWords(conn, who);
  await markAttention(cn.ws, conn.id, conn.via, why, { me: who }).catch(() => {});
  fail(5, `${why}: nothing was handed over`);
}

// --- the cursor ---
const b36 = (n) => Math.max(0, Math.floor(Number(n))).toString(36);
const hex = (s) => crypto.createHash("sha256").update(s).digest("hex");
const h6 = (msgId) => (parseInt(hex(`msg\n${msgId}`).slice(0, 10), 16) % 36 ** 6).toString(36).padStart(6, "0");
const lsig = (parseInt(hex(JSON.stringify(Object.keys(labels).sort())).slice(0, 8), 16) % 36 ** 4).toString(36).padStart(4, "0");
// { floor: minute, seen: Map(h6 -> minute) } for the same labels only; null: nothing saved (a baseline).
function parseCursor(c) {
  const m = /^gm1:([0-9a-z]{4}):([0-9a-z]{1,10}):([0-9a-z.]*)$/.exec(String(c ?? ""));
  if (!m || m[1] !== lsig) return null;
  const floor = parseInt(m[2], 36);
  const seen = new Map();
  for (const e of m[3].split(".").filter(Boolean)) if (/^[0-9a-z]{7,12}$/.test(e)) seen.set(e.slice(0, 6), floor + parseInt(e.slice(6), 36));
  return { floor, seen };
}
const saved = parseCursor(input.cursor);
const nowMs = Number.isNaN(Date.parse(input.now)) ? Date.now() : Date.parse(input.now);
const nowMin = Math.floor(nowMs / 60e3);
const limit = Math.max(1, Math.min(OPEN_MAX, Number(input.limit) || 20));

function iso(ms) {
  const d = new Date(ms), m = -d.getTimezoneOffset(), sg = m >= 0 ? "+" : "-", a = Math.abs(m), pd = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pd(d.getMonth() + 1)}-${pd(d.getDate())}T${pd(d.getHours())}:${pd(d.getMinutes())}:${pd(d.getSeconds())}${sg}${pd(Math.floor(a / 60))}:${pd(a % 60)}`;
}
const clean = (s, max) => { const v = String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim(); return v.length > max ? `${v.slice(0, max - 1)}…` : v; };
// Gmail's snippet comes HTML-escaped ("it&#39;s"): plain text again.
const unescape = (s) => String(s ?? "").replace(/&#(\d{1,6});/g, (_m, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]{1,6});/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const utcDay = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}`; };

const floor0 = saved ? saved.floor : nowMin - LATE_MIN;
const seen = new Map(saved?.seen ?? []);
const items = [], gaps = [];
let more = false;
const gap = (id, why) => gaps.push({ ref: `l${h6(id).slice(0, 5)}`, name: clean(labels[id], 80) || "label", why });

// --- the list: one run over every selected label (Gmail's after: is whole days: a day before the floor, then by minute) ---
const asks = [];
for (const [id, name] of Object.entries(labels)) {
  const query = gmailQuery(id, name);
  if (query) asks.push({ id, name, query }); else gap(id, "name_not_searchable");
}
// listed: message id -> { thread, minute | null, under: the selected labels it was listed under (its own labels) }
const listed = new Map();
let got = null;
if (asks.length) {
  try { got = await watch(cn.via.account, { labels: asks, after: utcDay((floor0 - 24 * 60) * 60e3), expect: conn.identity }, opts); }
  catch (e) { await stopped(e); }
  usage.runs = 1;
  addRun(got.usage);
  usage.tools = got.calls;
  await sameAccount(got.me);
  // Every list of a selected label, or the whole page is rejected (the position stays).
  if (Object.keys(got.results).some((l) => !asks.some((a) => a.id === l)) || Object.keys(got.labels).some((l) => !Object.hasOwn(labels, l)))
    fail(9, "the read's answer held a label that wasn't selected: the whole page was rejected");
  if (Object.values(got.results).some((r) => r.error === "rate")) {
    await holdReads({ kind: "rate", ws: cn.ws, connection: conn.id }).catch(() => {});
    fail(8, `Gmail is rate limiting ${conn.name} just now: its reads wait`);
  }
  for (const a of asks) {
    const l = got.labels[a.id] ?? null, r = got.results[a.id] ?? null;
    // Gone from Gmail, or renamed there (Gmail's search names a label by its name): a gap, the selection kept.
    if (!l || !r) { gap(a.id, "unreadable"); continue; }
    if (!l.found) { gap(a.id, "not_found"); continue; }
    if (!/^[A-Z][A-Z_]*$/.test(a.id) && l.name && l.name !== a.name.trim()) { gap(a.id, "renamed_in_gmail"); continue; }
    if (r.error) { gap(a.id, r.error); continue; }
    // Left out by the run: said, and found by the next checks (what's received in the last 3 days and not seen is new).
    if (r.truncated) gap(a.id, "too_many_messages"); else if (r.partial) gap(a.id, "incomplete_answer");
    for (const m of r.messages) {
      // Judged on its own labels: another message of a listed conversation without this label isn't listed under it.
      if (!m.labelIds.includes(a.id)) continue;
      const was = listed.get(m.id) ?? { thread: m.thread, minute: m.minute, under: new Set() };
      was.under.add(a.id);
      listed.set(m.id, was);
    }
  }
}

const waiting = [];
if (!saved) {
  // The first look (or a changed set of labels): the position only, nothing reported.
  for (const [id, x] of listed) { const mn = x.minute ?? nowMin; if (mn >= floor0) seen.set(h6(id), mn); }
} else {
  // New: at or after the floor, not seen yet; oldest first, a page at a time, each opened once in the second run.
  const fresh = [...listed].filter(([id, x]) => !seen.has(h6(id)) && (x.minute == null || x.minute >= floor0))
    .sort((a, b) => (a[1].minute ?? nowMin) - (b[1].minute ?? nowMin) || a[0].localeCompare(b[0]));
  const pick = fresh.slice(0, limit);
  if (fresh.length > pick.length) { more = true; for (const [, x] of fresh.slice(limit)) if (x.minute != null) waiting.push(x.minute); }
  if (pick.length) {
    let r;
    try { r = await open(cn.via.account, { ids: pick.map(([id]) => id), expect: conn.identity }, opts); }
    catch (e) { await stopped(e); }
    usage.runs += 1;
    addRun(r.usage);
    usage.tools += r.calls;
    await sameAccount(r.me);
    for (const [id, x] of pick) {
      const m = r.messages.find((v) => v.id === id) ?? null;
      // Not answered, or the get failed: still new, opened again next check (the floor waits for it).
      if (!m || m.error) { if (x.minute != null) waiting.push(x.minute); continue; }
      if (!m.found) continue; // gone meanwhile (deleted, or moved to Trash): it isn't listed again
      const t = m.ms ?? (x.minute != null ? x.minute * 60e3 : null);
      const minute = t == null ? nowMin : Math.floor(t / 60e3);
      if (minute < floor0) { seen.set(h6(id), Math.max(minute, floor0)); continue; } // older than the floor: not new
      // Judged on its own labels: a selected one it has now (a reply without one stays out).
      const own = m.labelIds.length ? m.labelIds : [...x.under];
      const mine = Object.keys(labels).filter((l) => own.includes(l));
      if (!mine.length) continue;
      const subject = clean(m.subject, SUBJECT_MAX) || "(no subject)";
      const sender = m.sender ? (m.senderName ? `${clean(m.senderName, 60)} <${m.sender}>` : m.sender) : "unknown sender";
      const excerpt = clean(unescape(m.snippet), EXCERPT_MAX);
      items.push({ id: `gm-${hex(`msg\n${id}`).slice(0, 16)}`, thread: `gm-t${hex(`thread\n${x.thread}`).slice(0, 16)}`, revision: 1, at: iso(t ?? nowMs), author: clean(sender, 120),
        text: clean(`"${subject}" under ${mine.map((l) => clean(labels[l], 40)).join(", ")}${excerpt ? `: ${excerpt}` : ""}`, 280),
        url: `https://mail.google.com/mail/u/${encodeURIComponent(me)}/#all/${id}` });
      seen.set(h6(id), minute);
    }
  }
}

// The next floor: 3 days back, never past a message still waiting to be opened; then the newest seen that fit.
let floor = Math.max(floor0, Math.min(nowMin - LATE_MIN, ...waiting));
const kept = [...seen].filter(([, mn]) => mn >= floor).sort((a, b) => b[1] - a[1]);
const encode = (f, list) => `gm1:${lsig}:${b36(f)}:${list.map(([h, mn]) => `${h}${b36(mn - f)}`).join(".")}`;
let n = kept.length;
while (n > 0 && encode(floor, kept.slice(0, n)).length > CURSOR_MAX) n--;
if (n < kept.length) floor = Math.max(floor, kept[n][1] + 1);
const cursor = encode(floor, kept.slice(0, n).filter(([, mn]) => mn >= floor));

items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
if (more && cursor === String(input.cursor ?? "")) more = false;
// A good read: the account is answering (its attention, plan and rate holds lifted).
if (got) {
  await markConnected(cn.ws, conn.id, conn.via).catch(() => {});
  await liftHold({ via: conn.via, ws: cn.ws, connection: conn.id }).catch(() => {});
}
usage.handed = items.length;
process.stdout.write(JSON.stringify({ version: 1, items, next: cursor, more, ...(gaps.length ? { gaps: [...new Map(gaps.map((g) => [g.ref, g])).values()] } : {}) }));
