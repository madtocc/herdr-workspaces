#!/usr/bin/env node
// An always-on agent's Google Calendar source on a connected account (Workspace settings > Connectors). Read-only: one
// read run on the account's Claude account (connectors/calendar.js watch: Haiku, allowed only list_events and get_event
// by exact name on the claude.ai Google Calendar connector; every other tool refused), never a tool that writes. A check
// where a followed meeting left the range makes a second run (calendar.js lookup: get_event on its id).
//
//   node connector-calendar-read.mjs ./src-<id>.json     (stdin: the version 1 input)
//
// The config (Herdr writes it beside the agent's report, 0600; approval pins it, so a changed selection, account, model
// or tool list needs approving again). No token in it:
//   { "version": 2, "connector": { "ws": "<workspace>", "agent": "<agent id>", "source": "<source id>", "connection": "c-…",
//     "via": { "kind": "claude", "account": "<Settings > Accounts id>" }, "user": "<the Google account's address>",
//     "access": "haiku:<the read tools>" }, "account": "<the same address>", "calendars": { "<calendar id>": "<name>" },
//     "range": { "days": N } | { "from", "to" } }
//
// Before anything is read: this exact config is the one approved for that source in the workspace's agents.json; the
// connection is still in that workspace, connected, Google Calendar, reached through the same Claude account, the same
// verified address; the approved model and tools are still Herdr's read list; no hold (a plan limit on that Claude
// account, a rate limit) is on it. In each run, the account must read as the same address, and every event must come
// from a selected calendar: anything else rejects the whole page, and the position stays.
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
// from the range was cancelled, moved out or deleted: Google's list leaves cancelled events out, so it's asked for by
// its id (get_event; the ids of followed meetings are kept in the connectors' store, store.js readEventIds) to say
// which. One that has passed drops out quietly. A calendar that can't be read (gone, no permission, free/busy only, more
// than 4 pages) is a coverage gap: its events stay as they were (nothing is taken as cancelled for lack of an answer),
// the page lists it in `gaps`, and the others are read. More events in range than the cursor holds: the soonest are
// followed, and the calendars cut short are a gap ("too_many_events").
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
import { watch, lookup, CALENDAR_ID } from "../connectors/calendar.js";
import { RunError, CHECK_MS } from "../connectors/claude.js";
import { readConnections, holdReads, liftHold, markAttention, markConnected, readHolds, appendUsage, recordMeasured, readEventIds, writeEventIds } from "../connectors/store.js";
import { runRefusal } from "../connectors/cli.js";
import { identityMatches, holdFor, accessOf, identityLabel, mismatchWords, GOOGLE_EMAIL } from "../connfacts.js";
import { parseAgentsFile, agentsPath, sourceIdentity, calendarRangeOf, calendarWindow, CALENDARS_MAX } from "../alwaysfacts.js";

const CURSOR_MAX = 500;
const TITLE_MAX = 80;
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

const fail = (code, why) => { process.stderr.write(`connector-calendar-read: ${why}\n`); process.exit(code); };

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
if (!isObj(cfg) || cfg.version !== 2 || !isObj(cfg.connector)) fail(3, "the config isn't a version 2 connector config");
const cn = cfg.connector;
if (![cn.ws, cn.agent, cn.source].every((x) => PLAIN.test(String(x ?? ""))) || !/^c-[a-z0-9]{6,20}$/.test(String(cn.connection ?? ""))) fail(3, "the config doesn't name its workspace, agent, source and connection");
if (!isObj(cn.via) || cn.via.kind !== "claude" || !/^(main|[a-z0-9][a-z0-9_-]{0,31})$/.test(String(cn.via.account ?? ""))) fail(3, "the config doesn't name its Claude account");
if (!GOOGLE_EMAIL.test(String(cn.user ?? "")) || cfg.account !== cn.user) fail(3, "the config's account isn't a Google account's address");
const calendars = isObj(cfg.calendars) ? cfg.calendars : {};
if (!Object.keys(calendars).length || Object.keys(calendars).length > CALENDARS_MAX || !Object.entries(calendars).every(([k, v]) => CALENDAR_ID.test(k) && typeof v === "string")) fail(3, `the config needs 1 to ${CALENDARS_MAX} calendars (id: name)`);
const range = calendarRangeOf(cfg.range);
if (!range) fail(3, "the config's date range isn't one");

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
  try { appendUsage(cn.ws, { kind: "scheduled", at: usage.started, ws: cn.ws, agent: cn.agent, source: cn.source, connection: cn.connection, service: "googlecalendar", calls: usage.tools,
    runs: usage.runs, ...(usage.run ? { run: usage.run } : {}), results: usage.handed ?? 0, outcome: code === 0 ? (usage.handed ? "ok" : "quiet") : "stopped", code }); } catch { /* the check's own result stands */ }
  try { if (code === 0 && usage.run) recordMeasured({ service: "googlecalendar", kind: usage.handed ? "data" : "quiet", run: usage.run, at: usage.started }); } catch { /* an estimate, not the check */ }
});

// The connection: still here, connected, the same Claude account and address, the approved access still Herdr's.
let conn;
try { conn = readConnections(cn.ws).connections.find((c) => c.id === cn.connection) ?? null; } catch { conn = null; }
if (!conn || conn.service !== "googlecalendar") fail(5, "the connected account isn't in this workspace any more: nothing was read");
if (JSON.stringify(conn.via) !== JSON.stringify(cn.via)) fail(5, `${conn.name} is reached through another Claude account now, not the one this source was approved with: nothing was read`);
if (conn.identity.user !== cn.user) fail(5, `${conn.name} is now ${identityLabel(conn)}, not the account this source was approved for: nothing was read`);
if (conn.status !== "connected") fail(13, `${conn.name} needs attention in Workspace settings > Connectors: nothing was read`);
if (cn.access !== accessOf("googlecalendar")) fail(14, "Herdr's Google Calendar read tools or model changed since this source was approved: approve it again in Setup. Nothing was read");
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
async function sameAccount(me) {
  if (identityMatches(me, conn.identity)) return;
  const why = mismatchWords(conn, me);
  await markAttention(cn.ws, conn.id, conn.via, why).catch(() => {});
  fail(5, `${why}: nothing was handed over`);
}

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
let homeZone = null;
function timesOf(e, calZone) {
  if (!e?.start) return null;
  const start = e.allDay ? dayMs(e.start) : Date.parse(e.start);
  const end = e.allDay ? dayMs(e.end) : Date.parse(e.end ?? "");
  const zone = [e.timeZone, calZone, homeZone, LOCAL].find(zoneOk) ?? "UTC";
  return Number.isNaN(start) ? null : { start, end: Number.isNaN(end) ? start : end, zone, allDay: e.allDay };
}
// "Tue 22 Dec 2026 10:00–10:30 America/Sao_Paulo (UTC-03:00, 08:00 on this Mac)": the event's local time in its own
// zone, and where this Mac's clock differs, its start here. All day: "Tue 22 Dec 2026, all day".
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
  if (e?.link) return e.link;
  const d = new Date(t?.start ?? nowMs);
  return `https://calendar.google.com/calendar/r/day/${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};
const scheduled = (e) => e?.status !== "cancelled";

// --- the read: one run over every selected calendar ---
let got = null;
if (win) {
  try { got = await watch(cn.via.account, { calendars: Object.keys(calendars), from: iso(win.from), to: iso(win.to) }, opts); }
  catch (e) { await stopped(e); }
  usage.runs = 1;
  addRun(got.usage);
  usage.tools = got.calls;
  await sameAccount(got.me);
  // Every event from a selected calendar, or the whole page is rejected (the position stays).
  if (got.events.some((e) => !Object.hasOwn(calendars, e.calendar)) || Object.keys(got.calendars).some((c) => !Object.hasOwn(calendars, c)))
    fail(9, "the read's answer held a calendar that wasn't selected: the whole page was rejected");
  if (Object.values(got.calendars).some((c) => c.error === "rate")) {
    await holdReads({ kind: "rate", ws: cn.ws, connection: conn.id }).catch(() => {});
    fail(8, `Google is rate limiting ${conn.name} just now: its reads wait`);
  }
  homeZone = Object.values(got.calendars).map((c) => c.timeZone).find(zoneOk) ?? null;
}

const items = [], gaps = [];
let more = false;
// One item: an event's change, a new revision of the same item each time. e: the event (null: not found again).
function emit(calId, h, e, { rev, at, what, t }) {
  // A deleted event comes back as its id and status only: "An event" (the finding keeps the title it had).
  const title = e?.title || (e?.start && scheduled(e)) ? `"${clean(e.title, TITLE_MAX) || "(no title)"}"` : "An event";
  const rep = e?.recurring ? " · one occurrence of a repeating event" : "";
  items.push({ id: itemId(calId, h), thread: itemId(calId, h), revision: Math.max(1, rev), at: iso(at),
    author: clean(e?.organizer, 80) || clean(calendars[calId], 80) || "calendar",
    text: `${title} on ${clean(calendars[calId], 40)}: ${what}${rep}`, url: linkOf(e, t) });
}

const ids = readEventIds(cn.ws, cn.agent, cn.source);   // "<c4><h5>" -> Google's event id
const next = {};   // c4 -> { hw, tracked: Map(h5 -> start minutes) } as it'll be saved
const goneAll = []; // [{ calId, k, h, s, zone }] followed meetings that left the range, asked for after the list
const keepAs = (k, blk) => { next[k] = { hw: blk.hw, tracked: new Map(blk.tracked) }; };
cals: for (const [calId, name] of Object.entries(calendars)) {
  const k = c4(calId), before = saved?.[k] ?? null;
  if (items.length >= limit) { more = true; break; }
  const gap = (why) => { gaps.push({ ref: `k${k}`, name: clean(name, 80) || "calendar", why }); if (before) keepAs(k, before); };
  if (!win) { next[k] = { hw: before?.hw ?? 0, tracked: new Map() }; continue; } // the range of dates is over: nothing to follow
  const c = got.calendars[calId] ?? null;
  if (!c) { gap("unreadable"); continue; }
  if (c.error) { gap(c.error); continue; }
  if (c.accessRole === "freeBusyReader") { gap("free_busy_only"); continue; }
  if (c.truncated) { gap("too_many_events"); continue; }
  if (c.partial) { gap("incomplete_answer"); continue; } // the run left out an event: its position stays, read again next check
  const present = new Map();
  for (const e of got.events.filter((x) => x.calendar === calId)) {
    const t = timesOf(e, c.timeZone);
    if (!t) continue;
    const h = h5(calId, e.id);
    present.set(h, { e, t, u: e.updated ?? 0 });
    ids[`${k}${h}`] = e.id;
  }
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
  // Followed events gone from the range: passed (quietly), or cancelled, moved out or deleted (asked for below).
  for (const [h, s] of [...tracked]) {
    if (present.has(h)) continue;
    if (s * 60e3 < win.from) { tracked.delete(h); continue; }
    goneAll.push({ calId, k, h, s, zone: [c.timeZone, homeZone, LOCAL].find(zoneOk) ?? "UTC" });
  }
  next[k] = { hw, tracked };
}

// The followed meetings that left the range: asked for by their ids in a second run (Google's list leaves cancelled and
// deleted events out). One whose id isn't known (followed before its id was kept) resolves in plainer words.
if (goneAll.length && items.length < limit) {
  const asks = goneAll.filter((g) => ids[`${g.k}${g.h}`]).slice(0, 20).map((g) => ({ calendar: g.calId, id: ids[`${g.k}${g.h}`] }));
  let found = [];
  if (asks.length) {
    let r;
    try { r = await lookup(cn.via.account, { events: asks }, opts); }
    catch (e) { await stopped(e); }
    usage.runs += 1;
    addRun(r.usage);
    usage.tools += r.calls;
    await sameAccount(r.me);
    found = r.events;
  }
  for (const g of goneAll) {
    if (items.length >= limit) { more = true; break; }
    const id = ids[`${g.k}${g.h}`];
    const ans = id ? found.find((x) => x.calendar === g.calId && x.id === id) ?? null : null;
    if (id && (!ans || ans.error)) continue; // not answered: still followed, asked again next check (never taken as cancelled)
    const e = ans?.found ? ans : null, t = e ? timesOf(e, null) : null;
    const was = whenShort(g.s * 60e3, t?.zone ?? g.zone);
    if (e && t && scheduled(e) && t.end > win.from && t.start < win.to) continue; // back in range meanwhile: the next check sees it
    const u = e?.updated ?? null;
    const rev = Math.max(nowS, u ? Math.floor(u / 1000) : 0);
    const what = !id ? `no longer in range: cancelled, deleted or moved outside the dates (it was ${was})`
      : !e ? `deleted, or no longer shared with this account (it was ${was})`
        : !scheduled(e) ? `cancelled (it was ${was})` : t ? `moved outside the range, to ${when(t)} (it was ${was})` : `no longer in range (it was ${was})`;
    emit(g.calId, g.h, e, { rev, at: u ?? nowMs, what, t: t ?? { start: g.s * 60e3 } });
    next[g.k].tracked.delete(g.h);
  }
} else if (goneAll.length) more = true;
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

// The ids kept: only those the saved position (or a calendar kept as it was) still follows.
const followedKeys = new Set([...Object.entries(next), ...Object.entries(saved ?? {})].flatMap(([k, v]) => [...v.tracked.keys()].map((h) => `${k}${h}`)));
try { writeEventIds(cn.ws, cn.agent, cn.source, Object.fromEntries(Object.entries(ids).filter(([key]) => followedKeys.has(key)))); } catch { /* the words get plainer, the position is the same */ }

items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
if (more && cursor === String(input.cursor ?? "")) more = false;
// A good read: the account is answering (its attention, plan and rate holds lifted).
if (got) {
  await markConnected(cn.ws, conn.id, conn.via).catch(() => {});
  await liftHold({ via: conn.via, ws: cn.ws, connection: conn.id }).catch(() => {});
}
usage.handed = items.length;
process.stdout.write(JSON.stringify({ version: 1, items, next: cursor, more, ...(gaps.length ? { gaps: [...new Map(gaps.map((g) => [g.ref, g])).values()] } : {}) }));
