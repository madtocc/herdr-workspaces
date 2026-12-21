#!/usr/bin/env node
// An always-on agent's Slack source on a connected account (Workspace settings > Connectors), version 1. Read-only:
// it runs Composio's named Slack reads on that one account (SLACK_TEST_AUTH, SLACK_FETCH_CONVERSATION_HISTORY,
// SLACK_FETCH_MESSAGE_THREAD_FROM_A_CONVERSATION and, to name an author it wasn't told about,
// SLACK_RETRIEVE_DETAILED_USER_INFORMATION), never one that writes, and never by user id alone.
//
//   node connector-slack-read.mjs ./src-<id>.json     (stdin: the version 1 input)
//
// The config (Herdr writes it beside the agent's report, 0600; approval pins it, so a changed selection or account
// needs approving again). No key, token or Composio account id in it:
//   { "version": 1, "connector": { "ws": "<workspace>", "agent": "<agent id>", "source": "<source id>",
//     "connection": "c-…", "team": "T…", "user": "U…", "access": "<auth config>:<scopes>" }, "team": "T…",
//     "origin": "https://<name>.slack.com",
//     "channels": { "C…": "general" }, "people": { "U…": "Avery" }, "me": "U…", "lookbackDays": 7 }
//
// Before anything is read: this exact config is the one approved for that source in the workspace's agents.json
// (an agent running this by hand on a config of its own reads nothing); the connection is still in that workspace,
// connected, with the same verified team and person and the same access (auth config and scopes) it was approved
// with; no hold (holds.json: the allowance used up, a rate limit) is on it; the project key in Secrets is ready (the connectors' own key,
// read by connectors/store.js and sent only to Composio); Composio says the account is active under that workspace's
// user and this project's auth config (another project's key gets "not found"); and Slack names the same team and
// person. Anything else stops with nothing read.
//
// After that, the same passes, cursor (v2) and bounds as the direct Slack reader (slack-read.mjs, kept as it is so
// its approvals stay valid): baseline first, then what came after the cursor, late replies too; 25 thread reads, about
// 40 reads once a channel is done, or a full page per run; 20 pages per list at most. A conversation that can't be
// read (gone, left, archived, no permission) is a coverage gap: the others are read, the page lists it in `gaps`, and
// the position stays where it was (the next check reads that conversation again from there; what the others gave is
// seen already). The selection is never widened.
//
// Exit codes (stderr: one short reason, never a key, a token or a message): 2 usage or a config outside the folder,
// 3 a config that doesn't read, 4 this config isn't the approved one, 5 the account isn't the connected one any more
// (removed, another team or person, another workspace's), 6 Composio couldn't be reached, 7 a redirect (refused),
// 8 rate limited, 9 Slack or Composio refused a read, 10 more than 20 pages, 11 the Composio project isn't ready
// (no key, expired, refused, changed or another project's), 12 the project's allowance is used up, 13 the account's
// sign-in is no longer active (marked expired in Connectors), 14 the account's access (auth config or scopes) changed
// since this source was approved, 15 its reads wait on a hold (the allowance or a rate limit).
//
// On the allowance used up (Composio 402) or a rate limit (Composio 429, Slack's ratelimited) a hold is written
// (connfacts noteHold), so the next checks wait instead of asking again; a good read lifts the project's hold.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { client, ComposioError } from "../connectors/composio.js";
import { readConnections, readProject, projectKey, ConnectorError, holdReads, liftHold, markExpired, readHolds, appendUsage } from "../connectors/store.js";
import { checkAccount, slackIdentity } from "../connectors/cli.js";
import { identityMatches, holdFor } from "../connfacts.js";
import { parseAgentsFile, agentsPath, sourceIdentity } from "../alwaysfacts.js";

const PAGES_MAX = 20;
const TEXT_MAX = 500;
const NAMES_MAX = 40;
const REPLIES_MAX = 25;
const CALLS_SOFT = 40;
const MARGIN_S = 30;
const TEAM = /^T[A-Z0-9]{6,}$/, ORIGIN = /^https:\/\/[a-z0-9-]+\.slack\.com$/, CHANNEL = /^[CGD][A-Z0-9]{6,}$/, USER = /^[UW][A-Z0-9]{6,}$/;
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const TOOLS = {
  "conversations.history": "SLACK_FETCH_CONVERSATION_HISTORY",
  "conversations.replies": "SLACK_FETCH_MESSAGE_THREAD_FROM_A_CONVERSATION",
  "users.info": "SLACK_RETRIEVE_DETAILED_USER_INFORMATION",
};

const fail = (code, why) => { process.stderr.write(`connector-slack-read: ${why}\n`); process.exit(code); };
let calls = 0, api = null, account = null, cn = null;
// The project's allowance used up, or this account rate limited: noted (holds.json) before the exit.
const hold = async (kind, retryAfterS = null) => { try { await holdReads({ kind, ws: cn?.ws, connection: cn?.connection, retryAfterS }); } catch { /* the exit says it anyway */ } };
const slackNow = null;

// One named Slack read on the connected account. Slack's answer (its JSON), or an exit.
async function slack(method, params = {}, { soft = [] } = {}) {
  const args = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== ""));
  calls++;
  let j;
  try { j = await api.tool(TOOLS[method], account, args); }
  catch (e) { return out(e); }
  if (!j || typeof j !== "object") fail(9, `${TOOLS[method]} gave no answer`);
  if (j.ok === false) {
    const err = String(j.error ?? "unknown").replace(/[^a-z0-9_]/gi, "").slice(0, 40);
    if (soft.includes(err)) return { ok: false, error: err };
    if (err === "ratelimited") { await hold("rate"); fail(8, "Slack is rate limiting this account: its reads wait"); }
    fail(9, `Slack refused ${method}: ${err}`);
  }
  return { ...j, ok: true };
}
async function out(e) {
  if (e instanceof ConnectorError) {
    if (["missing", "ambiguous", "expired", "invalid", "other-project", "unverified"].includes(e.kind)) fail(11, e.message);
    fail(5, e.message);
  }
  if (e instanceof ComposioError) {
    if (e.kind === "payment") await hold("allowance");
    if (e.kind === "rate") await hold("rate", e.retryAfter);
    const code = { unreachable: 6, redirect: 7, rate: 8, payment: 12, unauthorized: 11, not_found: 11, forbidden: 9 }[e.kind] ?? 9;
    fail(code, e.message);
  }
  fail(9, "the read stopped on an error");
}
const api_ = (method, params, opts) => slack(method, params, opts);
// Every page of a cursored list, at most `max` pages: { items, truncated }.
async function all(method, params, key, max, opts) {
  const items = [];
  let cursor = null;
  for (let i = 0; i < max; i++) {
    const j = await api_(method, { ...params, ...(cursor ? { cursor } : {}) }, opts);
    if (j.ok === false) return { items, error: j.error };
    items.push(...(Array.isArray(j[key]) ? j[key] : []));
    cursor = j.response_metadata?.next_cursor || null;
    if (!cursor && !j.has_more) return { items, truncated: false };
    if (!cursor) return { items, truncated: true };
  }
  return { items, truncated: true };
}

// --- the config, and that it's the approved one ---
let input;
try { input = JSON.parse(fs.readFileSync(0, "utf8")); } catch { input = null; }
const file = process.argv[2];
if (!input || input.version !== 1 || !file) fail(2, "usage: connector-slack-read.mjs <config.json> (version 1 input on stdin)");
const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
const here = real(process.cwd()), target = real(path.resolve(file));
if (!here || !target || !target.startsWith(here + path.sep)) fail(2, "the config must be inside the source's folder");
let bytes, cfg;
try { bytes = fs.readFileSync(target); cfg = JSON.parse(bytes.toString("utf8")); } catch { fail(3, "the config isn't JSON"); }
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
if (!isObj(cfg) || cfg.version !== 1 || !isObj(cfg.connector)) fail(3, "the config isn't a version 1 connector config");
cn = cfg.connector;
if (![cn.ws, cn.agent, cn.source].every((x) => PLAIN.test(String(x ?? ""))) || !/^c-[a-z0-9]{6,20}$/.test(String(cn.connection ?? ""))) fail(3, "the config doesn't name its workspace, agent, source and connection");
if (!TEAM.test(String(cfg.team ?? "")) || cfg.team !== cn.team || !USER.test(String(cn.user ?? ""))) fail(3, "the config's team and person aren't Slack ids");
if (!ORIGIN.test(String(cfg.origin ?? ""))) fail(3, "the config's origin isn't https://<name>.slack.com");
const channels = isObj(cfg.channels) ? cfg.channels : {};
if (!Object.keys(channels).length || !Object.keys(channels).every((k) => CHANNEL.test(k))) fail(3, "the config needs channel ids (C…, G… or D…)");
const people = isObj(cfg.people) ? cfg.people : {};
if (!Object.keys(people).every((k) => USER.test(k))) fail(3, "the config's people aren't user ids (U… or W…)");
const me = cfg.me == null || cfg.me === "" ? null : String(cfg.me);
if (me != null && !USER.test(me)) fail(3, "the config's me isn't a user id (U… or W…)");
if (Object.keys(people).length && !me) fail(3, "the config needs me (your user id) when it names people");
const lookbackDays = Math.max(1, Math.min(14, Number.isInteger(cfg.lookbackDays) ? cfg.lookbackDays : 7));

// Approved: the agent's folder is this one, its source names this connection, and its approval is current and pins
// this file's exact contents.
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
  try { appendUsage(cn.ws, { kind: "scheduled", at: usage.started, ws: cn.ws, agent: cn.agent, source: cn.source, connection: cn.connection, service: "slack", calls: usage.tools,
    results: usage.handed ?? 0, outcome: code === 0 ? (usage.handed ? "ok" : "quiet") : "stopped", code }); } catch { /* the check's own result stands */ }
});

// The connection, the project, the account and who it is.
let conn;
try { conn = readConnections(cn.ws).connections.find((c) => c.id === cn.connection) ?? null; } catch { conn = null; }
if (!conn || conn.service !== "slack") fail(5, "the connected account isn't in this workspace any more: nothing was read");
if (conn.status !== "connected") fail(13, `${conn.name} needs attention in Workspace settings > Connectors: nothing was read`);
if (conn.identity.team !== cn.team || conn.identity.user !== cn.user) fail(5, `${conn.name} is now ${conn.identity.teamName} · ${conn.identity.userName}, not the account this source was approved for: nothing was read`);
if (!cn.access || conn.access !== cn.access) fail(14, `${conn.name}'s access changed since this source was approved: edit the source and approve it again. Nothing was read`);
// The allowance used up or this account rate limited: nothing is asked until the hold passes.
if (holdFor(readHolds(), cn.ws, cn.connection, Date.now())) fail(15, "its reads are waiting (the project's allowance or a rate limit): nothing was read");
try {
  const k = projectKey();
  api = client({ key: k.value, onCall: (what) => { if (what === "tool") usage.tools++; } });
  account = conn.account;
  const acc = await checkAccount(api, readProject(), cn.ws, "slack", account);
  if (acc.status !== "ACTIVE") { await markExpired(cn.ws, conn.id, account).catch(() => {}); fail(13, `${conn.name}'s sign-in is no longer active (${acc.status.toLowerCase() || "unknown"}): Reconnect it in Workspace settings > Connectors`); }
  calls++;
  const who = await slackIdentity(api, account);
  if (!identityMatches(who, conn.identity)) fail(5, `${conn.name} now signs in as ${who.teamName} · ${who.userName}, not the account it was connected as: nothing was read`);
} catch (e) { await out(e); }

// --- the read: as slack-read.mjs reads, through the connected account ---
const nowMs = Number.isNaN(Date.parse(input.now)) ? Date.now() : Date.parse(input.now);
// Times as whole microseconds (a Slack ts "1766318400.000100" is exact in a Number), the cursor's in base 36.
const us = (ts) => { const m = /^(\d{1,12})\.(\d{1,6})$/.exec(String(ts ?? "")); return m ? Number(m[1]) * 1e6 + Number(m[2].padEnd(6, "0")) : null; };
const tsOf = (u) => `${Math.floor(u / 1e6)}.${String(u % 1e6).padStart(6, "0")}`;
const b36 = (u) => (u == null ? "" : u.toString(36));
const lookback = Math.floor((nowMs - lookbackDays * 86400e3) / 1000) * 1e6;

// The cursor: v2 (above), or v1:<ts> (a single position, as the first version wrote it), else none (a baseline).
function parseCursor(c) {
  const s = String(c ?? "");
  const v1 = /^v1:(\d{1,12}\.\d{1,6})$/.exec(s);
  if (v1) return { G: us(v1[1]), pass: null };
  const m = /^v2:([0-9a-z]{0,12})(?:\/([0-9a-z]{1,12})\/([CGD][A-Z0-9]{6,})\/([0-9a-z]{0,12})\/([0-9a-z]{0,12})\/([0-9a-z]{0,12}))?$/.exec(s);
  if (!m) return { G: null, pass: null };
  const n = (x) => (x ? parseInt(x, 36) : null);
  return { G: n(m[1]), pass: m[2] ? { S: n(m[2]), ch: m[3], P: n(m[4]), U: n(m[5]), Q: n(m[6]) } : null };
}
const cur = parseCursor(input.cursor);
const G = cur.G, baseline = G == null;
const after = Math.max(G ?? 0, lookback);
const order = Object.keys(channels);
// A pass in progress goes on (from its channel's start when that channel is no longer watched); else one starts now.
const pass = cur.pass && order.includes(cur.pass.ch) ? cur.pass
  : { S: Math.floor((slackNow ?? Date.now()) / 1000 - MARGIN_S) * 1e6, ch: order[0], P: null, U: null, Q: null };

const keep = (m) => {
  if (!m || us(m.ts) == null || !m.user || m.bot_id) return false;
  if (m.subtype && !["thread_broadcast", "file_share", "me_message"].includes(m.subtype)) return false;
  if (!(us(m.ts) > after)) return false;
  return Object.keys(people).length ? Object.hasOwn(people, m.user) || m.user === me : true;
};
const limit = Math.max(1, Math.min(100, Number(input.limit) || 20));
const list = [], handed = new Set();
let replies = 0, stopped = false, ci = order.indexOf(pass.ch), P = pass.P, U = pass.U, Q = pass.Q;
const first = ci;
// Slack's answers that mean this one conversation can't be read now (a coverage gap, never the end of it).
const GAP = ["channel_not_found", "not_in_channel", "is_archived", "missing_scope", "access_denied", "team_access_not_granted", "no_permission"];
const gaps = [];
channels: for (; ci < order.length; ci++) {
  const ch = order[ci];
  if (ci > first && calls >= CALLS_SOFT) { stopped = true; break; }
  const h = await all("conversations.history", { channel: ch, oldest: tsOf(lookback), limit: 200, inclusive: false }, "messages", PAGES_MAX, { soft: GAP });
  if (h.error) { gaps.push({ ref: ch, name: String(channels[ch] ?? ch).slice(0, 80), why: h.error }); P = null; U = null; Q = null; continue; }
  if (h.truncated) fail(10, `#${String(channels[ch]).slice(0, 40) || ch} has more than ${PAGES_MAX} pages since the lookback: nothing was handed over`);
  // Top-level messages (a reply sent to the channel too counts as one), oldest first; a thread is read under its parent.
  const tops = h.items.filter((m) => us(m?.ts) != null && (!m.thread_ts || m.thread_ts === m.ts || m.subtype === "thread_broadcast")).sort((a, b) => us(a.ts) - us(b.ts));
  for (const m of tops) {
    const t = us(m.ts);
    if (P != null && t <= P) continue;
    const resume = U === t ? Q : null;
    const its = [];
    if (keep(m)) its.push({ ch, m, th: m.thread_ts && m.thread_ts !== m.ts ? m.thread_ts : null });
    // A thread with a reply after G: its replies since (late ones to older threads too). Not in a baseline.
    if (!baseline && Number(m.reply_count) > 0 && us(m.latest_reply) > after) {
      if (replies >= REPLIES_MAX) { stopped = true; U = resume != null ? t : null; Q = resume; break channels; }
      replies++;
      const r = await all("conversations.replies", { channel: ch, ts: m.ts, oldest: tsOf(after), limit: 200 }, "messages", PAGES_MAX);
      if (r.truncated) fail(10, `a thread in #${String(channels[ch]).slice(0, 40) || ch} has more than ${PAGES_MAX} pages: nothing was handed over`);
      for (const x of r.items.filter((y) => us(y?.ts) != null).sort((a, b) => us(a.ts) - us(b.ts))) if (x.ts !== m.ts && keep(x)) its.push({ ch, m: x, th: m.ts });
    }
    let last = null;
    for (const it of its) {
      const k = us(it.m.ts);
      if (resume != null && k <= resume) continue;
      const key = `${ch}/${it.m.ts}`;
      if (!handed.has(key)) {
        if (list.length >= limit) { stopped = true; Q = last ?? resume; U = Q != null ? t : null; break channels; }
        list.push(it); handed.add(key);
      }
      last = k;
    }
    P = t; U = null; Q = null;
  }
  P = null; U = null; Q = null;
}

// Names: people's, me as "me", users.info for an author it wasn't told about (best effort, a few per check).
const names = new Map(Object.entries(people).map(([k, v]) => [k, String(v).slice(0, 80)]));
if (me) names.set(me, "me");
let asked = 0;
async function nameOf(id) {
  if (names.has(id)) return names.get(id);
  if (!USER.test(id) || asked >= NAMES_MAX) return id;
  asked++;
  const j = await api_("users.info", { user: id }, { soft: ["missing_scope", "user_not_found", "user_not_visible"] });
  const n = j.ok === false ? id : String(j.user?.profile?.display_name || j.user?.profile?.real_name || j.user?.name || id).slice(0, 80);
  names.set(id, n);
  return n;
}
const label = (ch) => String(channels[ch] ?? ch).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 60);
async function textOf(raw) {
  let s = String(raw ?? "");
  const ids = [...s.matchAll(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g)].map((x) => x[1]);
  for (const id of new Set(ids)) { const n = id === me ? "me" : await nameOf(id); s = s.split(new RegExp(`<@${id}(?:\\|[^>]*)?>`)).join(`@${n}`); }
  s = s.replace(/<#([CGD][A-Z0-9]+)\|([^>]*)>/g, (_, id, n) => `#${n || label(id)}`).replace(/<#([CGD][A-Z0-9]+)>/g, (_, id) => `#${label(id)}`)
    .replace(/<!(here|channel|everyone)(?:\|[^>]*)?>/g, "@$1").replace(/<!subteam\^[A-Z0-9]+\|?([^>]*)>/g, (_, n) => `@${n || "group"}`)
    .replace(/<([^<>|]+)\|([^<>]+)>/g, "$2").replace(/<([^<>]+)>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return s.length > TEXT_MAX ? `${s.slice(0, TEXT_MAX - 1)}…` : s;
}
function iso(ms) {
  const d = new Date(ms), m = -d.getTimezoneOffset(), sg = m >= 0 ? "+" : "-", a = Math.abs(m), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${sg}${p(Math.floor(a / 60))}:${p(a % 60)}`;
}

// The page: what this run handed over, oldest first. The cursor: where the pass stopped (more), or its end.
const items = [];
for (const { ch, m, th } of list.sort((a, b) => us(a.m.ts) - us(b.m.ts) || a.ch.localeCompare(b.ch))) {
  const tsNoDot = m.ts.replace(".", "");
  items.push({ id: `${ch}-${tsNoDot}`.slice(0, 64), thread: `${ch}-${(th ?? m.ts).replace(".", "")}`, revision: 1, at: iso(Math.floor(us(m.ts) / 1000)),
    author: m.user === me ? "me" : await nameOf(m.user), text: `${/^DM\b/.test(label(ch)) ? label(ch) : `#${label(ch)}`}: ${await textOf(m.text)}`,
    url: `${cfg.origin}/archives/${ch}/p${tsNoDot}${th ? `?thread_ts=${th}&cid=${ch}` : ""}` });
}
const more = stopped;
// A gap holds the position (G) where it was, so the conversation is read from there once it's back.
const next = more ? `v2:${b36(G)}/${b36(pass.S)}/${order[ci]}/${b36(P)}/${b36(U)}/${b36(Q)}` : gaps.length ? `v2:${b36(G)}` : `v2:${b36(Math.max(G ?? 0, pass.S))}`;
// A good read: the project's allowance is back (its hold lifted).
await liftHold({ project: true }).catch(() => {});
usage.handed = items.length;
process.stdout.write(JSON.stringify({ version: 1, items, next, more, ...(gaps.length ? { gaps } : {}) }));
