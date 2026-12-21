#!/usr/bin/env node
// An always-on agent's built-in Slack source, version 1. Read-only: it calls auth.test, conversations.history and
// conversations.replies (and, to name an author it wasn't told about, users.info), nothing that writes.
//
//   node slack-read.mjs ./src-<id>.json      (stdin: the version 1 input; $SLACK_TOKEN: the token, bound by Herdr)
//   node slack-read.mjs --browse             (the workspace, its channels and its people, for setup: no message text)
//
// The config (Herdr writes it beside the agent's report, 0600, never with the token in it):
//   { "version": 1, "team": "T…", "origin": "https://<name>.slack.com", "channels": { "C…": "general" },
//     "people": { "U…": "Avery" }, "me": "U…", "lookbackDays": 7 }
// channels: public (C), private or group (G) and direct messages (D). people: whose messages count; empty ({}) keeps
// every person's (never a bot's). me: your own messages always count (your promises), shown as "me".
//
// The cursor (v2) is a position on Slack's own clock, plus where an unfinished pass stopped:
//   v2:<G>                          every kept message up to G was handed over (G: microseconds, base 36)
//   v2:<G>/<S>/<channel>/<P>/<U>/<Q> a pass in progress: it moves G to S when it ends. S is Slack's time (its Date
//                                   header on auth.test, less a margin) taken before the pass read anything, so a
//                                   message posted while it runs is after S and comes in the next pass, whichever
//                                   channel it's in. The pass goes channel by channel, each one's top-level messages
//                                   oldest first with the thread under each: P the last one done, U and Q the one
//                                   it stopped in and the last message of it handed over.
// No cursor is the first read, a baseline: each channel's top-level messages since the lookback, no thread followed
// (old threads' replies are history). After it, a pass hands over what came after G and follows threads with a
// reply after G (late replies to older threads too). One run stops early, with more, after 25 thread reads, after
// about 40 Slack reads once a channel is done, or with a full page; the next run goes on from there. A message seen
// twice (the margin) keeps its id, so Herdr doesn't count it again. Every list is read to its end (20 pages of 200
// at most), else it stops with exit 10 and the cursor stays. A 429 with Retry-After of 10 s or less is waited out once.
//
// Exit codes (stderr says one short reason, never the token or a message): 2 usage or a config outside the folder,
// 3 a config that doesn't read, 4 no $SLACK_TOKEN, 5 the token is another workspace's, 6 Slack couldn't be reached,
// 7 a redirect (refused: the token never leaves slack.com), 8 rate limited, 9 Slack refused (its error code),
// 10 more than 20 pages.
import fs from "node:fs";
import path from "node:path";

const BASE = "https://slack.com/api";
const PAGES_MAX = 20;
const TEXT_MAX = 500;
const NAMES_MAX = 40;
const REPLIES_MAX = 25;      // thread reads in one run
const CALLS_SOFT = 40;       // Slack reads after which no further channel is started in this run
const MARGIN_S = 30;         // seconds a pass's end stays behind Slack's clock at its start
const RETRY_MAX_S = 10;      // the longest Retry-After waited out (once a run)
const TEAM = /^T[A-Z0-9]{6,}$/, ORIGIN = /^https:\/\/[a-z0-9-]+\.slack\.com$/, CHANNEL = /^[CGD][A-Z0-9]{6,}$/, USER = /^[UW][A-Z0-9]{6,}$/;

const fail = (code, why) => { process.stderr.write(`slack-read: ${why}\n`); process.exit(code); };
const browse = process.argv[2] === "--browse";
const token = String(process.env.SLACK_TOKEN ?? "").trim();
let calls = 0, retried = false, slackNow = null;

// One Slack Web API read: GET, the token in its header, no redirect followed. The answer's JSON, or an exit.
async function api(method, params = {}, { soft = [] } = {}) {
  const qs = Object.entries(params).filter(([, v]) => v != null && v !== "").map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&");
  let res;
  calls++;
  try { res = await fetch(`${BASE}/${method}${qs ? `?${qs}` : ""}`, { headers: { Authorization: `Bearer ${token}` }, redirect: "error" }); }
  catch (e) { return out(/redirect/i.test(`${e?.cause?.message ?? ""} ${e?.message ?? ""}`) ? 7 : 6, /redirect/i.test(`${e?.cause?.message ?? ""} ${e?.message ?? ""}`) ? "Slack answered with a redirect: refused" : "Slack couldn't be reached"); }
  if (res.status >= 300 && res.status < 400) return out(7, "Slack answered with a redirect: refused");
  if (res.status === 429) {
    const wait = Number(res.headers.get("retry-after"));
    if (!retried && Number.isFinite(wait) && wait >= 0 && wait <= RETRY_MAX_S) {
      retried = true;
      await new Promise((r) => setTimeout(r, wait * 1000));
      return api(method, params, { soft });
    }
    return out(8, "Slack is rate limiting this token (rate limited): the next check tries again");
  }
  if (!res.ok) return out(6, `Slack answered HTTP ${res.status}`);
  const date = Date.parse(res.headers.get("date") ?? "");
  if (method === "auth.test" && !Number.isNaN(date)) slackNow = date;
  let j;
  try { j = await res.json(); } catch { return out(6, "Slack's answer isn't JSON"); }
  if (!j || j.ok !== true) {
    const err = String(j?.error ?? "unknown").replace(/[^a-z0-9_]/gi, "").slice(0, 40);
    if (soft.includes(err)) return { ok: false, error: err, needed: String(j?.needed ?? "").replace(/[^a-z0-9:,_]/gi, "").slice(0, 80) };
    if (err === "ratelimited") return out(8, "Slack is rate limiting this token: the next check tries again");
    return out(9, `Slack refused ${method}: ${err}`);
  }
  return j;
}
// The way out: read mode exits with a short reason; browse prints { ok: false } (the screen shows it) and exits.
function out(code, why) {
  if (browse) { process.stdout.write(JSON.stringify({ ok: false, error: why, code })); process.exit(code); }
  return fail(code, why);
}
// Every page of a cursored list (response_metadata.next_cursor), at most `max` pages: { items, truncated }.
async function all(method, params, key, max, opts) {
  const items = [];
  let cursor = null;
  for (let i = 0; i < max; i++) {
    const j = await api(method, { ...params, ...(cursor ? { cursor } : {}) }, opts);
    if (j.ok === false) return { items, error: j.error, needed: j.needed };
    items.push(...(Array.isArray(j[key]) ? j[key] : []));
    cursor = j.response_metadata?.next_cursor || null;
    if (!cursor && !j.has_more) return { items, truncated: false };
    if (!cursor) return { items, truncated: true };
  }
  return { items, truncated: true };
}

if (!token) out(4, "no SLACK_TOKEN: bind a Slack token from Secrets to this source");

if (browse) {
  // auth.test: which workspace and who the token is. Then channels, DMs and people: names and ids only.
  const auth = await api("auth.test");
  const team = String(auth.team_id ?? ""), origin = String(auth.url ?? "").replace(/\/+$/, "").toLowerCase();
  if (!TEAM.test(team)) out(9, "Slack named no workspace for this token");
  if (!ORIGIN.test(origin)) out(9, "This token's workspace isn't on slack.com");
  const missingScopes = [];
  const users = [];
  const u = await all("users.list", { limit: 200 }, "members", 5, { soft: ["missing_scope"] });
  if (u.error) missingScopes.push("users:read");
  else for (const m of u.items) {
    if (!m || m.deleted || m.is_bot || m.id === "USLACKBOT" || !USER.test(String(m.id))) continue;
    const name = String(m.name ?? "").slice(0, 80), displayName = String(m.profile?.display_name || m.profile?.real_name || m.real_name || m.name || m.id).slice(0, 80);
    users.push({ id: m.id, name, displayName });
    if (users.length >= 1000) break;
  }
  const nameOf = new Map(users.map((x) => [x.id, x.displayName]));
  const channels = [];
  let c = await all("conversations.list", { types: "public_channel,private_channel", exclude_archived: true, limit: 200 }, "channels", 5, { soft: ["missing_scope"] });
  if (c.error) { missingScopes.push("groups:read"); c = await all("conversations.list", { types: "public_channel", exclude_archived: true, limit: 200 }, "channels", 5, { soft: ["missing_scope"] }); if (c.error) missingScopes.push("channels:read"); }
  for (const x of c.items ?? []) {
    if (!x || !CHANNEL.test(String(x.id)) || channels.length >= 1000) continue;
    channels.push({ id: x.id, name: String(x.name ?? x.id).slice(0, 80), kind: x.is_private || x.is_group ? "private" : "public", member: Boolean(x.is_member) });
  }
  const d = await all("conversations.list", { types: "im", exclude_archived: true, limit: 200 }, "channels", 2, { soft: ["missing_scope"] });
  if (d.error) missingScopes.push("im:read");
  else for (const x of d.items) {
    if (!x || !CHANNEL.test(String(x.id)) || channels.length >= 1000 || x.user === "USLACKBOT") continue;
    const who = USER.test(String(x.user ?? "")) ? x.user : null;
    channels.push({ id: x.id, name: `DM: ${(who && nameOf.get(who)) || who || x.id}`, kind: "dm", member: true, ...(who ? { user: who } : {}) });
  }
  const meId = String(auth.user_id ?? "");
  const me = USER.test(meId) ? { id: meId, name: String(nameOf.get(meId) ?? auth.user ?? meId).slice(0, 80) } : null;
  process.stdout.write(JSON.stringify({ ok: true, team, teamName: String(auth.team ?? team).slice(0, 80), origin, me, channels, users, missingScopes }));
  process.exit(0);
}

// --- read mode ---
let input;
try { input = JSON.parse(fs.readFileSync(0, "utf8")); } catch { input = null; }
const file = process.argv[2];
if (!input || input.version !== 1 || !file) fail(2, "usage: slack-read.mjs <config.json> (version 1 input on stdin)");
// The config's real path, inside the source's folder's real path, before it's read (a link can't lead it out).
const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
const here = real(process.cwd()), target = real(path.resolve(file));
if (!here || !target || !target.startsWith(here + path.sep)) fail(2, "the config must be inside the source's folder");
let cfg;
try { cfg = JSON.parse(fs.readFileSync(target, "utf8")); } catch { fail(3, "the config isn't JSON"); }
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
if (!isObj(cfg) || cfg.version !== 1) fail(3, "the config isn't version 1");
if (!TEAM.test(String(cfg.team ?? ""))) fail(3, "the config's team isn't a Slack team id (T…)");
if (!ORIGIN.test(String(cfg.origin ?? ""))) fail(3, "the config's origin isn't https://<name>.slack.com");
const channels = isObj(cfg.channels) ? cfg.channels : {};
if (!Object.keys(channels).length || !Object.keys(channels).every((k) => CHANNEL.test(k))) fail(3, "the config needs channel ids (C…, G… or D…)");
const people = isObj(cfg.people) ? cfg.people : {};
if (!Object.keys(people).every((k) => USER.test(k))) fail(3, "the config's people aren't user ids (U… or W…)");
const me = cfg.me == null || cfg.me === "" ? null : String(cfg.me);
if (me != null && !USER.test(me)) fail(3, "the config's me isn't a user id (U… or W…)");
if (Object.keys(people).length && !me) fail(3, "the config needs me (your user id) when it names people");
const lookbackDays = Math.max(1, Math.min(14, Number.isInteger(cfg.lookbackDays) ? cfg.lookbackDays : 7));

const auth = await api("auth.test");
if (auth.team_id !== cfg.team) fail(5, "this token belongs to another Slack workspace: nothing was read");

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
channels: for (; ci < order.length; ci++) {
  const ch = order[ci];
  if (ci > first && calls >= CALLS_SOFT) { stopped = true; break; }
  const h = await all("conversations.history", { channel: ch, oldest: tsOf(lookback), limit: 200, inclusive: false }, "messages", PAGES_MAX);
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
  const j = await api("users.info", { user: id }, { soft: ["missing_scope", "user_not_found", "user_not_visible"] });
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
const next = more ? `v2:${b36(G)}/${b36(pass.S)}/${order[ci]}/${b36(P)}/${b36(U)}/${b36(Q)}` : `v2:${b36(Math.max(G ?? 0, pass.S))}`;
process.stdout.write(JSON.stringify({ version: 1, items, next, more }));
