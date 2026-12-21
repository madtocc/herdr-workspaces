#!/usr/bin/env node
// An always-on agent's Gmail source on a connected account (Workspace settings > Connectors), version 1.
// Read-only: the account signs in with Gmail's read-only access (Google refuses any change through it), and this runs
// only Composio's named Gmail reads on that one account, never by user id alone: GMAIL_GET_PROFILE for who it is,
// GMAIL_FETCH_EMAILS on each selected label (message ids, threads, times and labels; no body, no attachment) and
// GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID in "metadata" format for a message not seen yet (its From, Subject and Date
// headers and Gmail's short snippet; never the body, an attachment or another message of its conversation). Nothing it
// runs adds or removes a label or marks a message read.
//
//   node connector-gmail-read.mjs ./src-<id>.json     (stdin: the version 1 input)
//
// The config (Herdr writes it beside the agent's report, 0600; approval pins it). No key, token or Composio account id:
//   { "version": 1, "connector": { "ws": "<workspace>", "agent": "<agent id>", "source": "<source id>",
//     "connection": "c-…", "user": "<the Google account's address>", "access": "<auth config>:<scopes>" },
//     "account": "<the same address>", "labels": { "<label id>": "<name>" } }
//
// Before anything is read, as the other connected readers check: this exact config is the one approved for that source
// in the workspace's agents.json; the connection is still in that workspace, connected, Gmail, the same verified
// address and the same access it was approved with; no hold is on it; the project key is ready; Composio says the
// account is active under that workspace's user and this project's auth config; and Gmail names the same address.
// Anything else stops with nothing read.
//
// What it reports: each message under one of the selected labels that arrives after the source starts (its first
// check only takes the position), or gets one of them within 3 days of arriving, once, whichever and however many of
// the selected labels it has. Each message is judged on its own labels: a reply in a conversation that has a selected
// label comes only when the reply itself has one. Items:
//   { id: "gm-<hash of the message id>", thread: "gm-t<hash of its conversation>" (a later reply that also comes
//     updates the same finding), revision: 1, at: the message's time with this Mac's offset, author: the sender,
//     text: "\"<subject>\" under <its selected labels>: <excerpt>", url: the message in Gmail, opened as that account }
// The cursor is "gm1:<labels>:<floor>:<message><minute>.…" (hashes and base 36 minutes; under 500 characters): the
// floor is the oldest minute still followed (3 days back at most), and the messages seen since then. A message at or
// after the floor that isn't in the cursor is new. A label that can't be read (deleted, no permission) is a coverage
// gap: the others are read, the selection stays, and its messages come once it's readable again (within the 3 days).
// A changed set of labels takes the position again. More new messages than a page holds come over pages, oldest first.
//
// Exit codes are connector-slack-read.mjs's (alwaysrun.js says them in Activity): 2 usage, 3 a config that doesn't
// read, 4 not the approved config, 5 not the connected account any more, 6 Composio unreachable, 7 a redirect, 8 rate
// limited, 9 Gmail or Composio refused a read, 11 the project isn't ready, 12 the allowance is used up, 13 the sign-in
// is no longer active, 14 the access changed since approval, 15 its reads wait on a hold.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { client, ComposioError, listIn } from "../connectors/composio.js";
import { readConnections, readProject, projectKey, ConnectorError, holdReads, liftHold, markExpired, readHolds, appendUsage } from "../connectors/store.js";
import { checkAccount, gmailIdentity } from "../connectors/cli.js";
import { identityMatches, holdFor, GOOGLE_EMAIL, gmailLabelOk } from "../connfacts.js";
import { parseAgentsFile, agentsPath, sourceIdentity, GMAIL_LABELS_MAX } from "../alwaysfacts.js";

// The only Gmail tools this reader runs (a read-only list: the S5 test checks every call made against it).
const GMAIL_READS = ["GMAIL_GET_PROFILE", "GMAIL_FETCH_EMAILS", "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID"];
const LIST_PAGES = 3;
const PER_PAGE = 100;
const LATE_MIN = 3 * 24 * 60;  // a label given within 3 days of a message's arrival still counts
const CURSOR_MAX = 500;
const SUBJECT_MAX = 100, EXCERPT_MAX = 160;
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const MESSAGE_ID = /^[A-Za-z0-9_-]{6,64}$/;

const fail = (code, why) => { process.stderr.write(`connector-gmail-read: ${why}\n`); process.exit(code); };
let api = null, account = null, cn = null;
const hold = async (kind, retryAfterS = null) => { try { await holdReads({ kind, ws: cn?.ws, connection: cn?.connection, retryAfterS }); } catch { /* the exit says it anyway */ } };
// What Gmail's refusal (through a tool that didn't run) means for one label or message: a gap's word, or a rate limit.
const refusal = (msg) => (/rate ?limit|quota|too many|\b429\b/i.test(msg) ? "rate" : /not ?found|\b404\b|\b410\b|\bgone\b|invalid ?label/i.test(msg) ? "not_found"
  : /forbidden|\b403\b|permission|insufficient|access/i.test(msg) ? "no_permission" : "unreadable");
async function out(e) {
  if (e instanceof ConnectorError) {
    if (["missing", "ambiguous", "expired", "invalid", "other-project", "unverified"].includes(e.kind)) fail(11, e.message);
    fail(5, e.message);
  }
  if (e instanceof ComposioError) {
    if (e.kind === "tool" && refusal(e.message) === "rate") { await hold("rate"); fail(8, "Gmail is rate limiting this account: its reads wait"); }
    if (e.kind === "payment") await hold("allowance");
    if (e.kind === "rate") await hold("rate", e.retryAfter);
    const code = { unreachable: 6, redirect: 7, rate: 8, payment: 12, unauthorized: 11, not_found: 11, forbidden: 9 }[e.kind] ?? 9;
    fail(code, e.message);
  }
  fail(9, "the read stopped on an error");
}
// One named Gmail read. Its data, or { refused: why } for a label's or message's own refusal; a rate limit holds and exits.
async function gm(slug, args) {
  if (!GMAIL_READS.includes(slug)) fail(9, `${slug} isn't one of this reader's reads`);
  try { return await api.tool(slug, account, args); }
  catch (e) {
    if (e instanceof ComposioError && e.kind === "tool") {
      const why = refusal(e.message);
      if (why === "rate") { await hold("rate"); fail(8, "Gmail is rate limiting this account: its reads wait"); }
      return { refused: why };
    }
    return out(e);
  }
}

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
if (!isObj(cfg) || cfg.version !== 1 || !isObj(cfg.connector)) fail(3, "the config isn't a version 1 connector config");
cn = cfg.connector;
if (![cn.ws, cn.agent, cn.source].every((x) => PLAIN.test(String(x ?? ""))) || !/^c-[a-z0-9]{6,20}$/.test(String(cn.connection ?? ""))) fail(3, "the config doesn't name its workspace, agent, source and connection");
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
// Each approved check leaves one usage line (Connectors > Usage): its tool calls, how many items it handed over, and
// how it ended. Never a payload.
const usage = { started: Date.now(), tools: 0, handed: null };
process.on("exit", (code) => {
  try { appendUsage(cn.ws, { kind: "scheduled", at: usage.started, ws: cn.ws, agent: cn.agent, source: cn.source, connection: cn.connection, service: "gmail", calls: usage.tools,
    results: usage.handed ?? 0, outcome: code === 0 ? (usage.handed ? "ok" : "quiet") : "stopped", code }); } catch { /* the check's own result stands */ }
});

// The connection, the project, the account and who it is.
let conn;
try { conn = readConnections(cn.ws).connections.find((c) => c.id === cn.connection) ?? null; } catch { conn = null; }
if (!conn || conn.service !== "gmail") fail(5, "the connected account isn't in this workspace any more: nothing was read");
if (conn.status !== "connected") fail(13, `${conn.name} needs attention in Workspace settings > Connectors: nothing was read`);
if (conn.identity.user !== me) fail(5, `${conn.name} is now ${conn.identity.userName}, not the account this source was approved for: nothing was read`);
if (!cn.access || conn.access !== cn.access) fail(14, `${conn.name}'s access changed since this source was approved: edit the source and approve it again. Nothing was read`);
if (holdFor(readHolds(), cn.ws, cn.connection, Date.now())) fail(15, "its reads are waiting (the project's allowance or a rate limit): nothing was read");
try {
  const k = projectKey();
  api = client({ key: k.value, onCall: (what) => { if (what === "tool") usage.tools++; } });
  account = conn.account;
  const acc = await checkAccount(api, readProject(), cn.ws, "gmail", account);
  if (acc.status !== "ACTIVE") { await markExpired(cn.ws, conn.id, account).catch(() => {}); fail(13, `${conn.name}'s sign-in is no longer active (${acc.status.toLowerCase() || "unknown"}): Reconnect it in Workspace settings > Connectors`); }
  const who = await gmailIdentity(api, account);
  if (!identityMatches(who, conn.identity)) fail(5, `${conn.name} now signs in as ${who.userName}, not the account it was connected as: nothing was read`);
} catch (e) { await out(e); }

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
const limit = Math.max(1, Math.min(100, Number(input.limit) || 20));

function iso(ms) {
  const d = new Date(ms), m = -d.getTimezoneOffset(), sg = m >= 0 ? "+" : "-", a = Math.abs(m), pd = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pd(d.getMonth() + 1)}-${pd(d.getDate())}T${pd(d.getHours())}:${pd(d.getMinutes())}:${pd(d.getSeconds())}${sg}${pd(Math.floor(a / 60))}:${pd(a % 60)}`;
}
const clean = (s, max) => { const v = String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim(); return v.length > max ? `${v.slice(0, max - 1)}…` : v; };
// Gmail's snippet comes HTML-escaped ("it&#39;s"): plain text again.
const unescape = (s) => String(s ?? "").replace(/&#(\d{1,6});/g, (_m, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]{1,6});/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
// A message's time: Gmail's internalDate (ms) or Composio's messageTimestamp; null when neither reads.
const timeOf = (x) => { const n = Number(x?.internalDate); if (Number.isFinite(n) && n > 0) return n; const t = Date.parse(String(x?.messageTimestamp ?? x?.date ?? "")); return Number.isNaN(t) ? null : t; };
const idOf = (x) => { const v = String(x?.messageId ?? x?.id ?? ""); return MESSAGE_ID.test(v) ? v : null; };
const threadOf = (x) => { const v = String(x?.threadId ?? x?.thread_id ?? ""); return MESSAGE_ID.test(v) ? v : null; };
const labelsOf = (x) => (Array.isArray(x?.labelIds) ? x.labelIds.map(String) : Array.isArray(x?.label_ids) ? x.label_ids.map(String) : null);
// A header of a "metadata" answer (Gmail's payload.headers, or Composio's flattened fields).
const header = (x, name) => (Array.isArray(x?.payload?.headers) ? x.payload.headers.find((h) => String(h?.name ?? "").toLowerCase() === name.toLowerCase())?.value : null);
const utcDay = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}`; };

const floor0 = saved ? saved.floor : nowMin - LATE_MIN;
const seen = new Map(saved?.seen ?? []);
const items = [], gaps = [];
let more = false;

// Each selected label's messages since the floor (Gmail's after: is whole UTC days: a day earlier, then by minute here).
// listed: message id -> { thread, minute | null, labels: selected label ids it was listed under }
const listed = new Map();
for (const [labelId, name] of Object.entries(labels)) {
  const gap = (why) => gaps.push({ ref: `l${h6(labelId).slice(0, 5)}`, name: clean(name, 80) || "label", why });
  let token = null, pages = 0, refused = null;
  for (; pages < LIST_PAGES; pages++) {
    const d = await gm("GMAIL_FETCH_EMAILS", { user_id: "me", label_ids: [labelId], query: `after:${utcDay((floor0 - 24 * 60) * 60e3)}`, ids_only: false, verbose: false,
      include_payload: false, include_spam_trash: false, max_results: PER_PAGE, ...(token ? { page_token: token } : {}) });
    if (d?.refused) { refused = d.refused; break; }
    const list = listIn(d, ["messages"]);
    if (!list) { refused = "unreadable"; break; }
    for (const x of list) {
      const id = idOf(x);
      if (!id) continue;
      const t = timeOf(x);
      const was = listed.get(id) ?? { thread: threadOf(x), minute: t == null ? null : Math.floor(t / 60e3), under: new Set() };
      was.under.add(labelId);
      listed.set(id, was);
    }
    token = d?.nextPageToken ?? d?.next_page_token ?? null;
    if (!token) break;
  }
  if (refused) gap(refused);
  else if (token) gap("too_many_messages");
}

if (!saved) {
  // The first look (or a changed set of labels): the position only, nothing reported.
  for (const [id, x] of listed) { const mn = x.minute ?? nowMin; if (mn >= floor0) seen.set(h6(id), mn); }
} else {
  // New: at or after the floor, not seen yet; oldest first (a message without a listed time is looked at, then judged
  // by its own time).
  const fresh = [...listed].filter(([id, x]) => !seen.has(h6(id)) && (x.minute == null || x.minute >= floor0))
    .sort((a, b) => (a[1].minute ?? nowMin) - (b[1].minute ?? nowMin) || a[0].localeCompare(b[0]));
  for (const [id, x] of fresh) {
    if (items.length >= limit) { more = true; break; }
    const d = await gm("GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID", { user_id: "me", message_id: id, format: "metadata" });
    if (d?.refused) continue; // gone meanwhile (deleted, moved to Trash): it isn't listed again
    const m = [d, d?.message, d?.data, d?.details].find((v) => isObj(v) && (idOf(v) === id)) ?? (isObj(d) ? d : {});
    const t = timeOf(m) ?? (x.minute != null ? x.minute * 60e3 : null);
    const minute = t == null ? nowMin : Math.floor(t / 60e3);
    if (minute < floor0) { seen.set(h6(id), Math.max(minute, floor0)); continue; } // older than the floor: not new
    // Judged on its own labels: a selected one it has now (a reply without one stays out).
    const own = labelsOf(m);
    const mine = Object.keys(labels).filter((l) => (own ? own.includes(l) : x.under.has(l)));
    if (!mine.length) continue;
    const subject = clean(m.subject ?? header(m, "Subject"), SUBJECT_MAX) || "(no subject)";
    const sender = clean(m.sender ?? m.from ?? header(m, "From"), 80) || "unknown sender";
    const excerpt = clean(unescape(m.snippet ?? m.preview?.body ?? ""), EXCERPT_MAX);
    const thread = threadOf(m) ?? x.thread ?? id;
    items.push({ id: `gm-${hex(`msg\n${id}`).slice(0, 16)}`, thread: `gm-t${hex(`thread\n${thread}`).slice(0, 16)}`, revision: 1, at: iso(t ?? nowMs), author: sender,
      text: clean(`"${subject}" under ${mine.map((l) => clean(labels[l], 40)).join(", ")}${excerpt ? `: ${excerpt}` : ""}`, 280),
      url: `https://mail.google.com/mail/u/${encodeURIComponent(me)}/#all/${id}` });
    seen.set(h6(id), minute);
  }
}

// The next floor: 3 days back, never past a message still waiting for its page; then the newest seen that fit.
const waiting = items.length >= limit ? [...listed].filter(([id, x]) => !seen.has(h6(id)) && x.minute != null && x.minute >= floor0).map(([, x]) => x.minute) : [];
let floor = Math.max(floor0, Math.min(nowMin - LATE_MIN, ...waiting));
const kept = [...seen].filter(([, mn]) => mn >= floor).sort((a, b) => b[1] - a[1]);
const encode = (f, list) => `gm1:${lsig}:${b36(f)}:${list.map(([h, mn]) => `${h}${b36(mn - f)}`).join(".")}`;
let n = kept.length;
while (n > 0 && encode(floor, kept.slice(0, n)).length > CURSOR_MAX) n--;
if (n < kept.length) floor = Math.max(floor, kept[n][1] + 1);
const cursor = encode(floor, kept.slice(0, n).filter(([, mn]) => mn >= floor));

items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
if (more && cursor === String(input.cursor ?? "")) more = false;
// A good read: the project's allowance is back (its hold lifted).
await liftHold({ project: true }).catch(() => {});
usage.handed = items.length;
process.stdout.write(JSON.stringify({ version: 1, items, next: cursor, more, ...(gaps.length ? { gaps: [...new Map(gaps.map((g) => [g.ref, g])).values()] } : {}) }));
