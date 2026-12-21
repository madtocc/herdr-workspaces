#!/usr/bin/env node
// An always-on agent's Slack source on a connected account (Workspace settings > Connectors), version 1. Read-only:
// one read run on the account's Claude account (connectors/slack.js watch: Haiku, allowed only slack_read_user_profile,
// slack_read_channel and slack_read_thread by exact name; every other tool refused), never a tool that writes.
//
//   node connector-slack-read.mjs ./src-<id>.json     (stdin: the version 1 input)
//
// The config (Herdr writes it beside the agent's report, 0600; approval pins it, so a changed selection, account, model
// or tool list needs approving again). No token in it:
//   { "version": 2, "connector": { "ws": "<workspace>", "agent": "<agent id>", "source": "<source id>", "connection": "c-…",
//     "via": { "kind": "claude", "account": "<Settings > Accounts id>" }, "team": "<workspace name, lowercase>",
//     "user": "U…", "access": "haiku:<the read tools>" }, "origin": "https://<name>.slack.com",
//     "channels": { "C…": "general" }, "people": { "U…": "Avery" }, "me": "U…", "lookbackDays": 7 }
//
// Before anything is read: this exact config is the one approved for that source in the workspace's agents.json (an
// agent running this by hand on a config of its own reads nothing); the connection is still in that workspace,
// connected, reached through the same Claude account, with the same verified identity; the approved model and tools are
// still Herdr's read list; no hold (a plan limit on that Claude account, a rate limit) is on it. In the run itself, the
// profile must name the same person and workspace, and every message must come from a selected conversation, with
// Slack's ids: anything else rejects the whole page, and the position stays.
//
// The cursor: "c2:<G>:<threads>" (G the newest Slack ts read, in microseconds, base 36; threads the newest THREADS_MAX
// messages within the lookback whose thread it follows, "<channel>_<ts µs base 36>" joined by ","); "c1:<G>" (S1's) reads
// as no threads. A baseline (no cursor) reads the lookback; later checks read what came after G (a margin back, seen items
// are never handed twice) and replies since G in the threads the channel read shows and in the ones the cursor follows, so
// a late reply to an older message within the lookback comes once. The threads move with the position: saved only with
// the page. A conversation that can't be read (gone, left, archived, no permission) is a coverage gap: the others are
// read, the page lists it in `gaps`, and G stays where it was.
//
// Exit codes (stderr: one short reason, never a message or a run's output): 2 usage or a config outside the folder,
// 3 a config that doesn't read, 4 this config isn't the approved one, 5 the account isn't the connected one any more
// (removed, another workspace or person), 8 rate limited, 9 the read was refused or its answer rejected, 12 the Claude
// account reached its plan's usage limit, 13 the account needs attention (its Claude account signed out, its connector
// not authorized), 14 the approved model or read tools aren't Herdr's read list any more, 15 its reads wait on a hold,
// 16 Claude Code isn't installed.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { watch } from "../connectors/slack.js";
import { RunError } from "../connectors/claude.js";
import { readConnections, holdReads, liftHold, markAttention, markConnected, readHolds, appendUsage, recordMeasured } from "../connectors/store.js";
import { runRefusal } from "../connectors/cli.js";
import { identityMatches, holdFor, accessOf, identityLabel } from "../connfacts.js";
import { parseAgentsFile, agentsPath, sourceIdentity } from "../alwaysfacts.js";

const TEXT_MAX = 500;
const MARGIN_S = 120;
const THREADS_MAX = 20;
const ORIGIN = /^https:\/\/[a-z0-9-]+\.slack\.com$/, CHANNEL = /^[CGD][A-Z0-9]{6,}$/, USER = /^[UW][A-Z0-9]{6,}$/;
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

const fail = (code, why) => { process.stderr.write(`connector-slack-read: ${why}\n`); process.exit(code); };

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
if (!isObj(cfg) || cfg.version !== 2 || !isObj(cfg.connector)) fail(3, "the config isn't a version 2 connector config");
const cn = cfg.connector;
if (![cn.ws, cn.agent, cn.source].every((x) => PLAIN.test(String(x ?? ""))) || !/^c-[a-z0-9]{6,20}$/.test(String(cn.connection ?? ""))) fail(3, "the config doesn't name its workspace, agent, source and connection");
if (!isObj(cn.via) || cn.via.kind !== "claude" || !/^(main|[a-z0-9][a-z0-9_-]{0,31})$/.test(String(cn.via.account ?? ""))) fail(3, "the config doesn't name its Claude account");
if (!USER.test(String(cn.user ?? "")) || !cn.team || cfg.me !== cn.user) fail(3, "the config's person isn't a Slack user id");
if (!ORIGIN.test(String(cfg.origin ?? ""))) fail(3, "the config's origin isn't https://<name>.slack.com");
const channels = isObj(cfg.channels) ? cfg.channels : {};
if (!Object.keys(channels).length || !Object.keys(channels).every((k) => CHANNEL.test(k))) fail(3, "the config needs channel ids (C…, G… or D…)");
const people = isObj(cfg.people) ? cfg.people : {};
if (!Object.keys(people).every((k) => USER.test(k))) fail(3, "the config's people aren't user ids (U… or W…)");
const me = cn.user;
const lookbackDays = Math.max(1, Math.min(14, Number.isInteger(cfg.lookbackDays) ? cfg.lookbackDays : 7));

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

// Each approved check leaves one usage line (Connectors > Usage): its read run (model, tokens, the cost Claude reports),
// its tool calls, how many items it handed over, and how it ended. Never a payload.
const usage = { started: Date.now(), runs: 0, tools: 0, handed: null, run: null };
process.on("exit", (code) => {
  try { appendUsage(cn.ws, { kind: "scheduled", at: usage.started, ws: cn.ws, agent: cn.agent, source: cn.source, connection: cn.connection, service: "slack", calls: usage.tools,
    runs: usage.runs, ...(usage.run ? { run: usage.run } : {}), results: usage.handed ?? 0, outcome: code === 0 ? (usage.handed ? "ok" : "quiet") : "stopped", code }); } catch { /* the check's own result stands */ }
  // What one check used, for Setup's estimate: a whole read run as it reported itself (quiet and with new data apart).
  try { if (code === 0 && usage.run) recordMeasured({ service: "slack", kind: usage.handed ? "data" : "quiet", run: usage.run, at: usage.started }); } catch { /* an estimate, not the check */ }
});

// The connection: still here, connected, the same Claude account and identity, the approved access still Herdr's.
let conn;
try { conn = readConnections(cn.ws).connections.find((c) => c.id === cn.connection) ?? null; } catch { conn = null; }
if (!conn || conn.service !== "slack") fail(5, "the connected account isn't in this workspace any more: nothing was read");
if (JSON.stringify(conn.via) !== JSON.stringify(cn.via)) fail(5, `${conn.name} is reached through another Claude account now, not the one this source was approved with: nothing was read`);
if (conn.identity.team !== cn.team || conn.identity.user !== cn.user) fail(5, `${conn.name} is now ${identityLabel(conn)}, not the account this source was approved for: nothing was read`);
if (conn.status !== "connected") fail(13, `${conn.name} needs attention in Workspace settings > Connectors: nothing was read`);
if (cn.access !== accessOf("slack")) fail(14, "Herdr's Slack read tools or model changed since this source was approved: approve it again in Setup. Nothing was read");
if (holdFor(readHolds(), cn.ws, cn.connection, Date.now(), cn.via)) fail(15, "its reads are waiting (a plan limit or a rate limit): nothing was read");

// --- the read ---
const nowMs = Number.isNaN(Date.parse(input.now)) ? Date.now() : Date.parse(input.now);
// Times as whole microseconds (a Slack ts "1766318400.000100" is exact in a Number), the cursor's in base 36.
const us = (ts) => { const m = /^(\d{1,12})\.(\d{1,6})$/.exec(String(ts ?? "")); return m ? Number(m[1]) * 1e6 + Number(m[2].padEnd(6, "0")) : null; };
const tsOf = (u) => `${Math.floor(u / 1e6)}.${String(u % 1e6).padStart(6, "0")}`;
const lookback = Math.floor((nowMs - lookbackDays * 86400e3) / 1000) * 1e6;
const m0 = /^c([12]):([0-9a-z]{1,12})(?::((?:[CGD][A-Z0-9]{6,20}_[0-9a-z]{1,12},?){0,20}))?$/.exec(String(input.cursor ?? ""));
const G = m0 ? parseInt(m0[2], 36) : null, baseline = G == null;
// The threads the position follows: still selected, still within the lookback.
const followed = (m0?.[3] ?? "").split(",").filter(Boolean).map((x) => { const [channel, t] = x.split("_"); return { channel, us: parseInt(t, 36) }; })
  .filter((x) => Object.hasOwn(channels, x.channel) && Number.isFinite(x.us) && x.us > lookback);
const after = Math.max(G ?? 0, lookback);
// A margin back from G: a message that landed just before the last read finished is read again (seen ones aren't handed twice).
const oldest = Math.max(lookback, (G ?? 0) - MARGIN_S * 1e6);
let got;
try { got = await watch(cn.via.account, { channels, oldest: tsOf(oldest), threadsAfter: baseline ? null : tsOf(after), threads: followed.map((x) => ({ channel: x.channel, ts: tsOf(x.us) })) }); }
catch (e) {
  if (e instanceof RunError && e.usage) usage.run = e.usage;
  if (e instanceof RunError) {
    usage.runs = e.kind === "missing" || e.kind === "not-authorized" || e.kind === "signed-out" ? 0 : 1;
    const words = runRefusal(e, conn.name).error;
    if (e.kind === "signed-out" || e.kind === "not-authorized") { await markAttention(cn.ws, conn.id, conn.via, words).catch(() => {}); fail(13, words); }
    if (e.kind === "plan") { await holdReads({ kind: "plan", via: conn.via, until: e.until ?? null }).catch(() => {}); fail(12, words); }
    if (e.kind === "rate") { await holdReads({ kind: "rate", ws: cn.ws, connection: conn.id }).catch(() => {}); fail(8, words); }
    if (e.kind === "missing") fail(16, words);
    fail(9, words);
  }
  fail(9, "the read stopped on an error");
}
usage.runs = 1;
usage.run = got.usage;
usage.tools = got.calls;
// Who the run read as: the same person in the same workspace, else nothing of it is used.
if (!identityMatches(got.me, conn.identity)) {
  const why = `${conn.name} now reads as ${identityLabel({ service: "slack", identity: got.me })}, not the account it was added as`;
  await markAttention(cn.ws, conn.id, conn.via, why).catch(() => {});
  fail(5, `${why}: nothing was handed over`);
}
// Every message from a selected conversation, or the whole page is rejected (the position stays).
if (got.messages.some((m) => !Object.hasOwn(channels, m.channel))) fail(9, "the read's answer held a conversation that wasn't selected: the whole page was rejected");
if (got.errors.some((x) => !Object.hasOwn(channels, x.channel))) fail(9, "the read's answer named a conversation that wasn't selected: the whole page was rejected");

const keep = (m) => {
  const t = us(m.ts);
  if (t == null || !m.user || m.bot) return false;
  if (!(t > (baseline ? lookback : oldest))) return false;
  return Object.keys(people).length ? Object.hasOwn(people, m.user) || m.user === me : true;
};
const names = new Map(Object.entries(people).map(([k, v]) => [k, String(v).slice(0, 80)]));
const labelOf = (ch) => String(channels[ch] ?? ch).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 60);
function textOf(raw) {
  let s = String(raw ?? "");
  s = s.replace(/<@([UW][A-Z0-9]+)(?:\|([^>]*))?>/g, (_, id, n) => `@${id === me ? "me" : names.get(id) ?? n ?? id}`)
    .replace(/<#([CGD][A-Z0-9]+)\|([^>]*)>/g, (_, id, n) => `#${n || labelOf(id)}`).replace(/<#([CGD][A-Z0-9]+)>/g, (_, id) => `#${labelOf(id)}`)
    .replace(/<!(here|channel|everyone)(?:\|[^>]*)?>/g, "@$1").replace(/<([^<>|]+)\|([^<>]+)>/g, "$2").replace(/<([^<>]+)>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return s.length > TEXT_MAX ? `${s.slice(0, TEXT_MAX - 1)}…` : s;
}
function iso(ms) {
  const d = new Date(ms), m = -d.getTimezoneOffset(), sg = m >= 0 ? "+" : "-", a = Math.abs(m), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${sg}${p(Math.floor(a / 60))}:${p(a % 60)}`;
}

const limit = Math.max(1, Math.min(100, Number(input.limit) || 20));
const seen = new Set();
const list = got.messages.filter((m) => keep(m) && !seen.has(`${m.channel}/${m.ts}`) && seen.add(`${m.channel}/${m.ts}`)).sort((a, b) => us(a.ts) - us(b.ts) || a.channel.localeCompare(b.channel));
const page = list.slice(0, limit);
const items = page.map((m) => {
  const tsNoDot = m.ts.replace(".", "");
  return { id: `${m.channel}-${tsNoDot}`.slice(0, 64), thread: `${m.channel}-${(m.thread ?? m.ts).replace(".", "")}`, revision: 1, at: iso(Math.floor(us(m.ts) / 1000)),
    author: m.user === me ? "me" : names.get(m.user) ?? m.author ?? m.user,
    text: `${/^DM\b/.test(labelOf(m.channel)) ? labelOf(m.channel) : `#${labelOf(m.channel)}`}: ${textOf(m.text)}`,
    url: `${cfg.origin}/archives/${m.channel}/p${tsNoDot}${m.thread ? `?thread_ts=${m.thread}&cid=${m.channel}` : ""}` };
});
const GAP = { channel_not_found: 1, not_in_channel: 1, is_archived: 1, missing_scope: 1, access_denied: 1, no_permission: 1 };
const gaps = got.errors.map((x) => ({ ref: x.channel, name: String(channels[x.channel] ?? x.channel).slice(0, 80), why: GAP[x.error] ? x.error : "unreadable" }));
// More than this page held (or the run said it stopped short): the next check goes on from the last handed message.
const more = list.length > page.length || got.more;
const newest = page.reduce((n, m) => Math.max(n, us(m.ts)), G ?? 0);
const startedAt = Math.floor(usage.started / 1000 - MARGIN_S) * 1e6;
// The threads to follow from here: those followed already, each message read that has replies or that the page could
// hand (a reply may come later), and the parents of replies read; the newest THREADS_MAX within the lookback.
const follow = new Map(followed.map((x) => [`${x.channel}_${x.us}`, x]));
for (const m of got.messages) {
  const t = us(m.thread ?? m.ts);
  if (t == null || t <= lookback) continue;
  if (m.thread || m.replies > 0 || keep(m)) follow.set(`${m.channel}_${t}`, { channel: m.channel, us: t });
}
const threadList = [...follow.values()].sort((a, b) => b.us - a.us).slice(0, THREADS_MAX).map((x) => `${x.channel}_${x.us.toString(36)}`);
while (threadList.join(",").length > 480) threadList.pop();
const pos = (g) => `c2:${g.toString(36)}${threadList.length ? `:${threadList.join(",")}` : ""}`;
const next = gaps.length ? (G == null ? null : pos(G)) : pos(more ? newest : Math.max(newest, Math.min(startedAt, Math.floor(nowMs / 1000) * 1e6)));
// A good read: the account is answering (its attention, plan and rate holds lifted).
await markConnected(cn.ws, conn.id, conn.via).catch(() => {});
await liftHold({ via: conn.via, ws: cn.ws, connection: conn.id }).catch(() => {});
usage.handed = items.length;
process.stdout.write(JSON.stringify({ version: 1, items, ...(next ? { next } : {}), more, ...(gaps.length ? { gaps } : {}) }));
