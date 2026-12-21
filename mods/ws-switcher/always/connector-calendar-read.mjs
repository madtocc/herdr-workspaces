#!/usr/bin/env node
// An always-on agent's Google Calendar source on a connected account (Workspace settings > Connectors), version 1.
// Read-only: it runs Composio's named Google Calendar reads on that one account (GOOGLECALENDAR_GET_CALENDAR on
// "primary" for who it is, GOOGLECALENDAR_EVENTS_LIST on each selected calendar), never one that writes, and never by
// user id alone.
//
//   node connector-calendar-read.mjs ./src-<id>.json     (stdin: the version 1 input)
//
// The config (Herdr writes it beside the agent's report, 0600; approval pins it). No key, token or Composio account id:
//   { "version": 1, "connector": { "ws": "<workspace>", "agent": "<agent id>", "source": "<source id>",
//     "connection": "c-…", "user": "<the Google account's address>", "access": "<auth config>:<scopes>" },
//     "account": "<the same address>", "calendars": { "<calendar id>": "<name>" }, "range": { "days": N } | { "from", "to" } }
//
// Before anything is read, as the other connected readers check: this exact config is the one approved for that source
// in the workspace's agents.json; the connection is still in that workspace, connected, Google Calendar, the same
// verified address and the same access it was approved with; no hold is on it; the project key is ready; Composio says
// the account is active under that workspace's user and this project's auth config; and Google names the same address.
// Anything else stops with nothing read.
//
// What it reports, for the selected calendars only and within the range (this Mac's local days): an event added to the
// range, moved, cancelled, or moved out of it, after the source starts (its first check only takes the position). Each
// occurrence of a repeating event is its own item, so a change to one leaves the others alone. Items:
//   { id: "gc-<hash of calendar and event>", thread: the same, revision: the change's time in seconds (Google's
//     `updated`; later changes are higher), at: the same with this Mac's offset, author: the organizer, text: the title,
//     calendar, what changed, its local time in the event's time zone with the offset (and on this Mac, when that
//     differs), url: the event's Google Calendar link }
// The cursor is "gc1:<range>" and, per calendar, ";<calendar>:<last change seen>:<event><start>.…" (hashes and base 36
// minutes; under 500 characters). An event in range that isn't in the cursor and changed after its calendar's last
// change seen is new; one in the cursor that changed and starts at another time moved; one in the cursor that's gone
// from the range was cancelled, moved out or deleted (asked once more, events changed in the last 30 days, to say
// which); one that has passed drops out quietly. A calendar that can't be read (gone, no permission, more than 4 pages)
// is a coverage gap: its events stay as they were (nothing is taken as cancelled for lack of an answer), the page lists
// it in `gaps`, and the others are read. More events in range than the cursor holds: the soonest are followed, and the
// calendars cut short are a gap ("too_many_events").
//
// Exit codes are connector-slack-read.mjs's (alwaysrun.js says them in Activity): 2 usage, 3 a config that doesn't
// read, 4 not the approved config, 5 not the connected account any more, 6 Composio unreachable, 7 a redirect, 8 rate
// limited, 9 Google or Composio refused a read, 11 the project isn't ready, 12 the allowance is used up, 13 the sign-in
// is no longer active, 14 the access changed since approval, 15 its reads wait on a hold.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { client, ComposioError, listIn } from "../connectors/composio.js";
import { readConnections, readProject, projectKey, ConnectorError, holdReads, liftHold, markExpired, readHolds, appendUsage } from "../connectors/store.js";
import { checkAccount, calendarIdentity, CALENDAR_ID } from "../connectors/cli.js";
import { identityMatches, holdFor, GOOGLE_EMAIL } from "../connfacts.js";
import { parseAgentsFile, agentsPath, sourceIdentity, calendarRangeOf, calendarWindow, CALENDARS_MAX } from "../alwaysfacts.js";

const LIST_PAGES = 4;
const LOOKUP_PAGES = 2;
const CURSOR_MAX = 500;
const TITLE_MAX = 80;
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

const fail = (code, why) => { process.stderr.write(`connector-calendar-read: ${why}\n`); process.exit(code); };
let api = null, account = null, cn = null;
const hold = async (kind, retryAfterS = null) => { try { await holdReads({ kind, ws: cn?.ws, connection: cn?.connection, retryAfterS }); } catch { /* the exit says it anyway */ } };
// What Google's refusal (through a tool that didn't run) means for one calendar: a gap's word, or a rate limit.
const refusal = (msg) => (/rate ?limit|quota|too many|\b429\b/i.test(msg) ? "rate" : /not ?found|\b404\b|\b410\b|\bgone\b/i.test(msg) ? "not_found"
  : /forbidden|\b403\b|permission|insufficient|access/i.test(msg) ? "no_permission" : "unreadable");
async function out(e) {
  if (e instanceof ConnectorError) {
    if (["missing", "ambiguous", "expired", "invalid", "other-project", "unverified"].includes(e.kind)) fail(11, e.message);
    fail(5, e.message);
  }
  if (e instanceof ComposioError) {
    if (e.kind === "tool" && refusal(e.message) === "rate") { await hold("rate"); fail(8, "Google is rate limiting this account: its reads wait"); }
    if (e.kind === "payment") await hold("allowance");
    if (e.kind === "rate") await hold("rate", e.retryAfter);
    const code = { unreachable: 6, redirect: 7, rate: 8, payment: 12, unauthorized: 11, not_found: 11, forbidden: 9 }[e.kind] ?? 9;
    fail(code, e.message);
  }
  fail(9, "the read stopped on an error");
}
// One named Google Calendar read. Its data, or { refused: why } for a calendar's own refusal; a rate limit holds and exits.
async function gc(slug, args) {
  try { return await api.tool(slug, account, args); }
  catch (e) {
    if (e instanceof ComposioError && e.kind === "tool") {
      const why = refusal(e.message);
      if (why === "rate") { await hold("rate"); fail(8, "Google is rate limiting this account: its reads wait"); }
      return { refused: why };
    }
    return out(e);
  }
}

// --- the config, and that it's the approved one ---
let input;
try { input = JSON.parse(fs.readFileSync(0, "utf8")); } catch { input = null; }
const file = process.argv[2];
if (!input || input.version !== 1 || !file) fail(2, "usage: connector-calendar-read.mjs <config.json> (version 1 input on stdin)");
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
const calendars = isObj(cfg.calendars) ? cfg.calendars : {};
if (!Object.keys(calendars).length || Object.keys(calendars).length > CALENDARS_MAX || !Object.entries(calendars).every(([k, v]) => CALENDAR_ID.test(k) && typeof v === "string")) fail(3, `the config needs 1 to ${CALENDARS_MAX} calendars (id: name)`);
const range = calendarRangeOf(cfg.range);
if (!range) fail(3, "the config's date range isn't one");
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
  try { appendUsage(cn.ws, { kind: "scheduled", at: usage.started, ws: cn.ws, agent: cn.agent, source: cn.source, connection: cn.connection, service: "googlecalendar", calls: usage.tools,
    results: usage.handed ?? 0, outcome: code === 0 ? (usage.handed ? "ok" : "quiet") : "stopped", code }); } catch { /* the check's own result stands */ }
});

// The connection, the project, the account and who it is.
let conn;
try { conn = readConnections(cn.ws).connections.find((c) => c.id === cn.connection) ?? null; } catch { conn = null; }
if (!conn || conn.service !== "googlecalendar") fail(5, "the connected account isn't in this workspace any more: nothing was read");
if (conn.status !== "connected") fail(13, `${conn.name} needs attention in Workspace settings > Connectors: nothing was read`);
if (conn.identity.user !== me) fail(5, `${conn.name} is now ${conn.identity.userName}, not the account this source was approved for: nothing was read`);
if (!cn.access || conn.access !== cn.access) fail(14, `${conn.name}'s access changed since this source was approved: edit the source and approve it again. Nothing was read`);
if (holdFor(readHolds(), cn.ws, cn.connection, Date.now())) fail(15, "its reads are waiting (the project's allowance or a rate limit): nothing was read");
let homeZone = null;
try {
  const k = projectKey();
  api = client({ key: k.value, onCall: (what) => { if (what === "tool") usage.tools++; } });
  account = conn.account;
  const acc = await checkAccount(api, readProject(), cn.ws, "googlecalendar", account);
  if (acc.status !== "ACTIVE") { await markExpired(cn.ws, conn.id, account).catch(() => {}); fail(13, `${conn.name}'s sign-in is no longer active (${acc.status.toLowerCase() || "unknown"}): Reconnect it in Workspace settings > Connectors`); }
  const who = await calendarIdentity(api, account);
  if (!identityMatches(who, conn.identity)) fail(5, `${conn.name} now signs in as ${who.userName}, not the account it was connected as: nothing was read`);
  homeZone = who.timeZone;
} catch (e) { await out(e); }

// --- times, in the event's zone and on this Mac ---
const LOCAL = Intl.DateTimeFormat().resolvedOptions().timeZone;
const zoneOk = (z) => { if (typeof z !== "string" || !z || z.length > 64) return false; try { new Intl.DateTimeFormat("en-GB", { timeZone: z }); return true; } catch { return false; } };
const parts = (ms, zone) => Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "longOffset" })
  .formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
const offsetOf = (p) => (p.timeZoneName === "GMT" ? "+00:00" : p.timeZoneName.replace(/^GMT/, ""));
function iso(ms) {
  const d = new Date(ms), m = -d.getTimezoneOffset(), sg = m >= 0 ? "+" : "-", a = Math.abs(m), pd = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pd(d.getMonth() + 1)}-${pd(d.getDate())}T${pd(d.getHours())}:${pd(d.getMinutes())}:${pd(d.getSeconds())}${sg}${pd(Math.floor(a / 60))}:${pd(a % 60)}`;
}
// An event's start and end as instants (an all-day event: its days on this Mac), its zone, and whether it's all day.
const dayMs = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? "")); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : NaN; };
function timesOf(e, calZone) {
  const allDay = !e?.start?.dateTime && Boolean(e?.start?.date);
  const start = allDay ? dayMs(e.start.date) : Date.parse(e?.start?.dateTime ?? "");
  const end = allDay ? dayMs(e?.end?.date) : Date.parse(e?.end?.dateTime ?? "");
  const zone = [e?.start?.timeZone, calZone, homeZone, LOCAL].find(zoneOk) ?? "UTC";
  return Number.isNaN(start) ? null : { start, end: Number.isNaN(end) ? start : end, zone, allDay };
}
// "Tue 22 Dec 2026 10:00–10:30 America/Sao_Paulo (UTC-03:00, 08:00 on this Mac)": the event's local time in its own
// zone, and where this Mac's clock differs, its start here. All day: "Tue 22 Dec 2026, all day". (An observation keeps
// 280 characters: this stays near 80.)
function when(t) {
  const p = parts(t.start, t.zone), day = `${p.weekday} ${p.day} ${p.month} ${p.year}`;
  if (t.allDay) return `${day}, all day`;
  const q = parts(t.end, t.zone), endDay = `${q.weekday} ${q.day} ${q.month} ${q.year}`;
  let here = "";
  if (t.zone !== LOCAL) {
    const lp = parts(t.start, LOCAL);
    if (offsetOf(lp) !== offsetOf(p)) here = `, ${lp.day !== p.day ? `${lp.weekday} ${lp.day} ${lp.month} ` : ""}${lp.hour}:${lp.minute} on this Mac`;
  }
  return `${day} ${p.hour}:${p.minute}–${endDay !== day ? `${q.weekday} ${q.day} ${q.month} ` : ""}${q.hour}:${q.minute} ${t.zone} (UTC${offsetOf(p)}${here})`;
}
// "Tue 22 Dec 10:00": an earlier time of the same event, in its zone.
const whenShort = (ms, zone) => { const p = parts(ms, zone); return `${p.weekday} ${p.day} ${p.month} ${p.hour}:${p.minute}`; };

// --- the cursor ---
const b36 = (n) => Math.max(0, Math.floor(Number(n))).toString(36);
const hex = (s) => crypto.createHash("sha256").update(s).digest("hex");
const h5 = (calId, eventId) => (parseInt(hex(`${calId}\n${eventId}`).slice(0, 10), 16) % 36 ** 5).toString(36).padStart(5, "0");
const c4 = (calId) => (parseInt(hex(`cal\n${calId}`).slice(0, 8), 16) % 36 ** 4).toString(36).padStart(4, "0");
const rsig = (parseInt(hex(JSON.stringify(range)).slice(0, 8), 16) % 36 ** 4).toString(36).padStart(4, "0");
// An item's id and thread: the calendar's and the event's hashes, so an event gone from the range (its title not known
// any more) still names the same item.
const itemId = (calId, h) => `gc-${c4(calId)}${h}`;
// { "<c4>": { hw: ms, tracked: Map(h5 -> start minutes) } }, for the same range only; null: nothing saved (a baseline).
function parseCursor(c) {
  const m = /^gc1:([0-9a-z]{4})((?:;[0-9a-z]{4}:[0-9a-z]{1,10}:[0-9a-z.]*)*)$/.exec(String(c ?? ""));
  if (!m || m[1] !== rsig) return null;
  const out = {};
  for (const blk of m[2].split(";").filter(Boolean)) {
    const [k, hw, list] = blk.split(":");
    const tracked = new Map();
    for (const e of list.split(".").filter(Boolean)) if (/^[0-9a-z]{6,12}$/.test(e)) tracked.set(e.slice(0, 5), parseInt(e.slice(5), 36));
    out[k] = { hw: parseInt(hw, 36), tracked };
  }
  return out;
}
const saved = parseCursor(input.cursor);
const nowMs = Number.isNaN(Date.parse(input.now)) ? Date.now() : Date.parse(input.now);
const nowS = Math.floor(nowMs / 1000);
const win = calendarWindow(range, nowMs);
const limit = Math.max(1, Math.min(100, Number(input.limit) || 20));

const clean = (s, max) => { const v = String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim(); return v.length > max ? `${v.slice(0, max - 1)}…` : v; };
const linkOf = (e, t) => {
  const u = String(e?.htmlLink ?? "");
  if (/^https:\/\/(www\.google\.com\/calendar|calendar\.google\.com\/calendar)\/[A-Za-z0-9/_?=&%.-]{1,300}$/.test(u)) return u;
  const d = new Date(t?.start ?? nowMs);
  return `https://calendar.google.com/calendar/r/day/${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};
const scheduled = (e) => e?.status !== "cancelled";
const updatedOf = (e) => { const u = Date.parse(String(e?.updated ?? "")); return Number.isNaN(u) ? null : u; };

const items = [], gaps = [];
let more = false;
// One item: an event's change, a new revision of the same item each time. e: the event (null: not found again).
function emit(calId, h, e, { rev, at, what, t }) {
  // A deleted event comes back as its id and status only: "An event" (the finding keeps the title it had).
  const title = e?.summary || (e?.start && e.status !== "cancelled") ? `"${clean(e.summary, TITLE_MAX) || "(no title)"}"` : "An event";
  const rep = e?.recurringEventId ? " · one occurrence of a repeating event" : "";
  items.push({ id: itemId(calId, h), thread: itemId(calId, h), revision: Math.max(1, rev), at: iso(at),
    author: clean(e?.organizer?.displayName || e?.organizer?.email, 80) || clean(calendars[calId], 80) || "calendar",
    text: `${title} on ${clean(calendars[calId], 40)}: ${what}${rep}`, url: linkOf(e, t) });
}
// A list's pages: { list, zone, truncated } or { refused }.
async function pages(args, max) {
  const list = [];
  let token = null, zone = null;
  for (let page = 1; page <= max; page++) {
    const d = await gc("GOOGLECALENDAR_EVENTS_LIST", { ...args, maxResults: 250, ...(token ? { pageToken: token } : {}) });
    if (d?.refused) return { refused: d.refused };
    const got = listIn(d, ["items", "events"]);
    if (!got) return { refused: "unreadable" };
    list.push(...got.filter((e) => typeof e?.id === "string" && e.id && e.id.length <= 1024));
    zone ??= typeof d?.timeZone === "string" ? d.timeZone : null;
    token = d?.nextPageToken ?? d?.next_page_token ?? null;
    if (!token) return { list, zone, truncated: false };
  }
  return { list, zone, truncated: true };
}

const next = {};   // c4 -> { hw, tracked: Map(h5 -> { start, soon }) } as it'll be saved
const keepAs = (k, blk) => { next[k] = { hw: blk.hw, tracked: new Map([...blk.tracked].map(([h, s]) => [h, s])) }; };
cals: for (const [calId, name] of Object.entries(calendars)) {
  const k = c4(calId), before = saved?.[k] ?? null;
  if (items.length >= limit) { more = true; break; }
  const gap = (why) => { gaps.push({ ref: `k${k}`, name: clean(name, 80) || "calendar", why }); if (before) keepAs(k, before); };
  if (!win) { next[k] = { hw: before?.hw ?? 0, tracked: new Map() }; continue; } // the range of dates is over: nothing to follow
  const got = await pages({ calendarId: calId, timeMin: iso(win.from), timeMax: iso(win.to), singleEvents: true, showDeleted: true }, LIST_PAGES);
  if (got.refused) { gap(got.refused); continue; }
  if (got.truncated) { gap("too_many_events"); continue; }
  const present = new Map();
  for (const e of got.list) { const t = timesOf(e, got.zone); if (t) present.set(h5(calId, e.id), { e, t, u: updatedOf(e) ?? 0 }); }
  const maxU = Math.max(0, ...[...present.values()].map((x) => x.u));
  const inRange = (x) => scheduled(x.e) && x.t.end > win.from && x.t.start < win.to;
  if (!before) {
    // The first look at this calendar (or a new range): its position only, nothing reported.
    next[k] = { hw: maxU, tracked: new Map([...present].filter(([, x]) => inRange(x)).map(([h, x]) => [h, Math.floor(x.t.start / 60e3)])) };
    continue;
  }
  const tracked = new Map(before.tracked);
  let hw = before.hw;
  // Changes since its last change seen, oldest first.
  const changed = [...present].filter(([, x]) => x.u > before.hw).sort((a, b) => a[1].u - b[1].u);
  for (let i = 0; i < changed.length; i++) {
    const [h, x] = changed[i];
    const old = tracked.get(h), startMin = Math.floor(x.t.start / 60e3);
    const rev = Math.floor(x.u / 1000);
    let what = null;
    if (!scheduled(x.e)) { if (old != null) what = `cancelled (it was ${when({ ...x.t, start: old * 60e3, end: old * 60e3 + (x.t.end - x.t.start) })})`; tracked.delete(h); }
    else if (!inRange(x)) { tracked.delete(h); }
    else if (old == null) { what = `new in range: ${when(x.t)}`; tracked.set(h, startMin); }
    else if (old !== startMin) { what = `moved from ${whenShort(old * 60e3, x.t.zone)} to ${when(x.t)}`; tracked.set(h, startMin); }
    else tracked.set(h, startMin);
    if (what) {
      if (items.length >= limit) {
        // The page is full: what's left of this calendar waits (its last change seen stays before it).
        more = true;
        if (old != null) tracked.set(h, old); else tracked.delete(h);
        hw = i > 0 && changed[i - 1][1].u === x.u ? x.u - 1 : hw;
        next[k] = { hw, tracked };
        break cals;
      }
      emit(calId, h, x.e, { rev, at: x.u, what, t: x.t });
    }
    hw = x.u;
  }
  hw = Math.max(hw, maxU);
  // Followed events gone from the range: passed (quietly), or cancelled, moved out or deleted (asked once to say which).
  const gone = [...tracked].filter(([h, s]) => !present.has(h) && s * 60e3 >= win.from);
  for (const [h, s] of [...tracked]) if (!present.has(h) && s * 60e3 < win.from) tracked.delete(h);
  if (gone.length) {
    const look = await pages({ calendarId: calId, updatedMin: iso(nowMs - 30 * 864e5), timeMin: iso(nowMs - 30 * 864e5), timeMax: iso(nowMs + 400 * 864e5), singleEvents: true, showDeleted: true }, LOOKUP_PAGES);
    const found = new Map((look.list ?? []).map((e) => [h5(calId, e.id), e]));
    for (const [h, s] of gone) {
      if (items.length >= limit) { more = true; break; }
      const e = found.get(h), t = e ? timesOf(e, look.zone) : null, u = e ? updatedOf(e) : null;
      const was = whenShort(s * 60e3, t?.zone ?? [got.zone, homeZone, LOCAL].find(zoneOk) ?? "UTC");
      if (e && t && scheduled(e) && t.end > win.from && t.start < win.to) continue; // back in range meanwhile: the next check sees it
      const rev = Math.max(nowS, u ? Math.floor(u / 1000) : 0);
      const what = !e ? `no longer in range: moved far, deleted, or no longer shared with this account (it was ${was})`
        : !scheduled(e) ? `cancelled (it was ${was})` : `moved outside the range, to ${when(t)} (it was ${was})`;
      emit(calId, h, e ?? null, { rev, at: u ?? nowMs, what, t: t ?? { start: s * 60e3 } });
      tracked.delete(h);
    }
  }
  next[k] = { hw, tracked };
}
// Calendars not reached (a full page) keep their saved position.
for (const id of Object.keys(calendars)) { const k = c4(id); if (!next[k] && saved?.[k]) keepAs(k, saved[k]); }

// The next cursor: each calendar's last change seen and the soonest followed events that fit.
const blocks = Object.entries(next);
const all = blocks.flatMap(([k, v]) => [...v.tracked].map(([h, s]) => ({ k, h, s }))).sort((a, b) => a.s - b.s);
const head = `gc1:${rsig}` + blocks.map(([k, v]) => `;${k}:${b36(v.hw)}:`).join("");
let room = CURSOR_MAX - head.length;
const keep = new Map(blocks.map(([k]) => [k, []]));
const cut = new Set();
for (const x of all) {
  const piece = `${x.h}${b36(x.s)}`;
  const cost = piece.length + (keep.get(x.k).length ? 1 : 0);
  if (cost > room) { cut.add(x.k); continue; }
  room -= cost;
  keep.get(x.k).push(piece);
}
const cursor = `gc1:${rsig}` + blocks.map(([k, v]) => `;${k}:${b36(v.hw)}:${keep.get(k).join(".")}`).join("");
for (const k of cut) { const id = Object.keys(calendars).find((c) => c4(c) === k); if (id && !gaps.some((g) => g.ref === `k${k}`)) gaps.push({ ref: `k${k}`, name: clean(calendars[id], 80) || "calendar", why: "too_many_events" }); }

items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
if (more && cursor === String(input.cursor ?? "")) more = false;
// A good read: the project's allowance is back (its hold lifted).
await liftHold({ project: true }).catch(() => {});
usage.handed = items.length;
process.stdout.write(JSON.stringify({ version: 1, items, next: cursor, more, ...(gaps.length ? { gaps: [...new Map(gaps.map((g) => [g.ref, g])).values()] } : {}) }));
