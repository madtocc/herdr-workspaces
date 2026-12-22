// Google Calendar through a Claude account's claude.ai Google Calendar connector (Google's own Calendar MCP server): the
// reads Herdr asks for, each one read run (claude.js readRun) with only that operation's read tools (connfacts
// READ_TOOLS.googlecalendar), and what Herdr accepts back. Every answer is checked here before anything uses it: ids in
// Google's shapes, times that parse, names cut to size, nothing else kept. The model only transcribes what the tools
// return, and is held to the task whatever an event's title says: each call's calendar, event, dates and page token are
// compared with the task's as it's made (`rules`, guard.js), and every calendar and event listed must be in what the tools
// returned for that very calendar.
//
// Who the account is: list_events on the primary calendar (no calendarId) over one second in 2000, so no event comes
// back; the answer's summary (the primary calendar's title, which Google sets to the account's address) and timeZone.
// Every run starts with it, so each read is checked against the account it was added as.
//
//   identity(account)                        { identity, timeZone }
//   browse(account, { after })               the identity, then list_calendars (250 a page, 4 pages a run): names, ids
//                                            and zones, never an event
//   watch(account, { calendars, from, to })  the identity, then list_events on each calendar over [from, to) (100 a
//                                            page, LIST_PAGES pages), every occurrence of a repeating event on its own
//   lookup(account, { events })              the identity, then get_event for each followed meeting gone from the range
import { readRun, RunError, listRefused, invented, shortened, misshapen } from "./claude.js";
import { holds, outer, pagesLeft } from "./guard.js";
import { GOOGLE_EMAIL, GOOGLECALENDAR_ORIGIN, label } from "../connfacts.js";

export const CALENDAR_ID = /^[A-Za-z0-9._%+#-]{1,200}@[A-Za-z0-9.-]{1,200}$/;
const EVENT_ID = /^[A-Za-z0-9_.@-]{1,1024}$/;
const ZONE = /^[A-Za-z][A-Za-z0-9_+\/-]{0,63}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const LIST_PAGES = 4, PAGE_SIZE = 100, BROWSE_PAGES = 4, LOOKUPS_MAX = 20;
const str = (v) => (typeof v === "string" ? v : "");
const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);

const NOT_ME = "Google Calendar's connector didn't say which account this is";
const ME = { type: "object", required: ["primary"], properties: { primary: { type: "string" }, timeZone: { type: "string" } } };
const IDENTITY_CALL = { tool: "list_events", args: { startTime: "2000-01-01T00:00:00Z", endTime: "2000-01-01T00:00:01Z", pageSize: 1 } };
const ME_WORDS = "First call list_events once with exactly the identity call's arguments (no calendarId: the account's primary calendar; the time span is empty, so no event comes back). " +
  "In `me`, copy that answer's summary (the calendar's title) as primary and its timeZone as timeZone.";

// The identity call: no calendarId, or "primary", which is the same calendar.
const primary = (i) => !i.calendarId || i.calendarId === "primary";
const ME_RULE = { tool: "list_events", args: { startTime: IDENTITY_CALL.args.startTime, endTime: IDENTITY_CALL.args.endTime }, loose: { pageSize: 1, orderBy: null }, opt: { calendarId: (v) => v === "primary" } };
const PAGE_LOOSE = (pageSize) => ({ pageSize, orderBy: null });

// The account in a connection's identity shape, from the run's `me` as the identity call really answered it.
function meOf(r) {
  const email = str(obj(r.output?.me)?.primary).trim().toLowerCase();
  if (!GOOGLE_EMAIL.test(email)) throw misshapen(r, NOT_ME);
  if (!r.ledger.has(email, "list_events", primary, { fold: true })) throw invented(r, "an account");
  return { team: "google.com", teamName: "Google", user: email, userName: email, origin: GOOGLECALENDAR_ORIGIN };
}
const zoneOf = (z) => (ZONE.test(str(z)) ? z : null);

export async function identity(account, opts = {}) {
  const r = await readRun({ ...opts, account, service: "googlecalendar", op: "identity",
    task: { words: `${ME_WORDS} Call nothing else.`, spec: { op: "identity", identity: IDENTITY_CALL }, rules: [ME_RULE] }, schema: { type: "object", required: ["me"], properties: { me: ME } } });
  return { identity: meOf(r), timeZone: zoneOf(r.output.me.timeZone), usage: r.usage, calls: r.calls };
}

// Setup's list: the account's calendars (owned or subscribed), by id, name and zone. after: the page token an earlier
// answer gave (BROWSE_PAGES more pages from there). The primary calendar is the one whose id is the account's address.
export async function browse(account, { after = null } = {}, opts = {}) {
  const spec = { op: "browse", identity: IDENTITY_CALL, calendars: { tool: "list_calendars", args: { pageSize: 250, ...(after ? { pageToken: after } : {}) } }, pages: BROWSE_PAGES };
  const schema = { type: "object", required: ["me", "calendars"], properties: {
    me: ME,
    calendars: { type: "array", items: { type: "object", required: ["id"], properties: { id: { type: "string" }, name: { type: "string" }, timeZone: { type: "string" } } } },
    nextPageToken: { type: "string" },
    errors: { type: "array", items: { type: "string" } } } };
  const words = `${ME_WORDS} Then call list_calendars with exactly the task's arguments; while its answer gives a nextPageToken, call it again with the same arguments and that pageToken, at most pages calls. ` +
    "List every calendar it returned: its id, its summary as name, its timeZone. Copy a nextPageToken that's left; leave it out otherwise. Never list an event.";
  const r = await readRun({ ...opts, account, service: "googlecalendar", op: "browse",
    task: { words, spec, rules: [ME_RULE, { tool: "list_calendars", args: after ? { pageToken: after } : {}, page: "pageToken", loose: PAGE_LOOSE(250) }] }, schema });
  const me = meOf(r);
  const calendars = [];
  for (const c of arr(r.output.calendars)) {
    const id = str(c?.id).trim();
    if (!CALENDAR_ID.test(id) || calendars.some((x) => x.id === id) || calendars.length >= 1000) continue;
    // One the list returned, under the name it returned for that id.
    const name = label(c.name, 80), was = r.ledger.objects(id, "list_calendars").map((o) => label(o.summary, 80)).filter(Boolean);
    if (!r.ledger.has(id, "list_calendars") || (was.length && !was.includes(name))) throw invented(r, "a calendar");
    calendars.push({ id, name: name || id, primary: id.toLowerCase() === me.user, timeZone: zoneOf(c.timeZone) });
  }
  const refused = listRefused(r, calendars.length);
  if (refused === "rate") throw new RunError("rate", "Google Calendar is rate limiting this account", { usage: r.usage });
  if (refused) throw new RunError("no_permission", "Google Calendar refused the list of calendars (missing permission)", { usage: r.usage });
  const given = str(r.output.nextPageToken), next = r.ledger.of("list_calendars").some((c) => given && c.text.includes(given)) ? given : "";
  return { me, timeZone: zoneOf(r.output.me.timeZone), calendars, next: next && next.length <= 1200 && !/[\u0000-\u001f]/.test(next) ? next : null, usage: r.usage, calls: r.calls };
}

// An event as Herdr keeps it from an answer, or null when it isn't one: { calendar, id, status, start, end, allDay,
// timeZone, updated (ms), title, recurring, organizer, link }. start/end are dateTimes with their offset, or days.
function eventOf(e, calendar) {
  const id = str(e?.id).trim();
  if (!EVENT_ID.test(id)) return null;
  const allDay = DAY.test(str(e.start));
  const start = allDay ? str(e.start) : Number.isNaN(Date.parse(str(e.start))) ? null : str(e.start);
  const end = allDay ? (DAY.test(str(e.end)) ? str(e.end) : start) : Number.isNaN(Date.parse(str(e.end))) ? start : str(e.end);
  const updated = Date.parse(str(e.updated));
  const status = ["confirmed", "tentative", "cancelled"].includes(e.status) ? e.status : "confirmed";
  const link = str(e.htmlLink);
  return { calendar, id, status, start, end, allDay, timeZone: zoneOf(e.timeZone), updated: Number.isNaN(updated) ? null : updated,
    title: label(e.title, 200), recurring: Boolean(str(e.recurringEventId)), organizer: label(e.organizer, 80) || null,
    link: /^https:\/\/(www\.google\.com\/calendar|calendar\.google\.com\/calendar)\/[A-Za-z0-9/_?=&%.-]{1,300}$/.test(link) ? link : null };
}
// The run's copy of an event with each field as Google's own answer gave it, where it did (raw: the events it returned).
function asReturned(e, raw) {
  const o = raw.find((x) => x.id === str(e?.id).trim());
  if (!o) return e;
  const time = (v) => str(v?.dateTime) || str(v?.date);
  const own = { status: o.status, start: time(o.start), end: time(o.end), timeZone: o.start?.timeZone, updated: o.updated, recurringEventId: o.recurringEventId,
    organizer: str(o.organizer?.displayName) || str(o.organizer?.email), htmlLink: o.htmlLink };
  return { ...e, ...Object.fromEntries(Object.entries(own).filter(([, v]) => str(v))), title: str(o.summary) };
}
// The events list_events really returned (none when its answer isn't JSON with a list of them).
const listOf = (calls) => calls.filter((c) => !c.isError).flatMap((c) => { const o = outer(c); return arr(o?.events ?? o?.items).filter((x) => obj(x) && str(x.id)); });
const EVENT = { type: "object", required: ["calendar", "id"], properties: {
  calendar: { type: "string" }, id: { type: "string" }, status: { type: "string" }, start: { type: "string" }, end: { type: "string" }, timeZone: { type: "string" },
  updated: { type: "string" }, title: { type: "string" }, recurringEventId: { type: "string" }, organizer: { type: "string" }, htmlLink: { type: "string" },
  found: { type: "boolean" }, error: { type: "string" } } };
const EVENT_WORDS = "For each event give: its calendar (the calendarId it was asked with), id, status, start and end (start.dateTime or end.dateTime as given, with its offset; for an all-day event start.date and end.date), " +
  "timeZone (start.timeZone, else the answer's timeZone), updated, title (its summary, the first 200 characters, copied word for word), recurringEventId if it has one, organizer (displayName, else email) and htmlLink.";
// A calendar's error in one word: what Google said, as Herdr's gap words.
const errWord = (s) => {
  const v = str(s).toLowerCase();
  return /rate|quota|too many|429/.test(v) ? "rate" : /not.?found|404|410|gone|deleted/.test(v) ? "not_found" : /forbidden|403|permission|denied|access/.test(v) ? "no_permission" : "unreadable";
};

// An approved watch's read: the events of each selected calendar between from and to (ISO dateTimes with this Mac's
// offset). { me, calendars: { [id]: { timeZone, accessRole, truncated, partial, error } }, events: [event], usage, calls }.
// partial: the run left out an event Google returned, or never asked for that calendar. The caller checks every event
// against the selection. A one-time lookup reads one calendar the same way, its run allowed only list_events (opts.op
// "lookup").
export async function watch(account, { calendars, from, to }, { op = "watch", ...opts } = {}) {
  const ids = arr(calendars).filter((c) => CALENDAR_ID.test(c));
  const spec = { op: "watch", identity: IDENTITY_CALL, pagesPerCalendar: LIST_PAGES,
    calendars: ids.map((id) => ({ tool: "list_events", args: { calendarId: id, startTime: from, endTime: to, orderBy: "startTime", pageSize: PAGE_SIZE } })) };
  const schema = { type: "object", required: ["me", "calendars", "events"], properties: {
    me: ME,
    calendars: { type: "array", items: { type: "object", required: ["calendar"], properties: { calendar: { type: "string" }, timeZone: { type: "string" }, accessRole: { type: "string" }, truncated: { type: "boolean" }, error: { type: "string" } } } },
    events: { type: "array", items: EVENT } } };
  const words = `${ME_WORDS} Then, for each calendar in the task, call list_events with exactly its arguments; while an answer gives a nextPageToken, call it again with the same arguments and that pageToken, at most pagesPerCalendar calls a calendar. ` +
    "In calendars, give each calendar its answer's timeZone and accessRole, truncated: true if a nextPageToken was left, or error with Google's error (for example notFound, forbidden, rateLimitExceeded) if it couldn't be read. " +
    `List every event every call returned. ${EVENT_WORDS} Never read a calendar the task doesn't list.`;
  const r = await readRun({ ...opts, account, service: "googlecalendar", op: op === "lookup" ? "lookup" : "watch",
    task: { words, spec, rules: [ME_RULE, ...ids.map((id) => ({ tool: "list_events", args: { calendarId: id, startTime: from, endTime: to }, page: "pageToken", loose: PAGE_LOOSE(PAGE_SIZE) }))] }, schema });
  const me = meOf(r);
  const cals = {};
  for (const c of arr(r.output.calendars)) {
    const id = str(c?.calendar).trim();
    if (!CALENDAR_ID.test(id)) throw misshapen(r, "The read run's answer named a calendar without Google's id");
    cals[id] = { timeZone: zoneOf(c.timeZone), accessRole: label(c.accessRole, 30) || null, truncated: c.truncated === true, error: str(c.error) ? errWord(c.error) : null };
  }
  // What Google's own answers held, calendar by calendar: a page left unread, or an event the run didn't list.
  const callsOf = (cal) => r.ledger.of("list_events", (i) => i.calendarId === cal), raws = {};
  for (const [id, c] of Object.entries(cals)) {
    raws[id] = listOf(callsOf(id));
    c.truncated ||= pagesLeft(callsOf(id));
    const listed = new Set(arr(r.output.events).filter((e) => str(e?.calendar).trim() === id).map((e) => str(e?.id).trim()));
    c.partial = !c.error && (!callsOf(id).some((x) => !x.isError) || raws[id].some((x) => !listed.has(x.id)));
  }
  // A one-time read is handed over once: with an event left out, nothing of it is.
  if (op === "lookup" && Object.values(cals).some((c) => c.partial)) throw shortened(r, "an event");
  const events = [];
  for (const e of arr(r.output.events)) {
    const cal = str(e?.calendar).trim();
    if (!CALENDAR_ID.test(cal)) throw misshapen(r, "The read run's answer had an event without its calendar");
    const ev = eventOf(asReturned(e, raws[cal] ?? []), cal);
    if (!ev) throw misshapen(r, "The read run's answer had an event without Google's id");
    if (!r.ledger.has(ev.id, "list_events", (i) => i.calendarId === cal)) throw invented(r, "an event");
    events.push(ev);
  }
  return { me, calendars: cals, events, usage: r.usage, calls: r.calls, toolErrors: r.errors };
}

// The followed meetings that left a watch's range, each asked for by its id: { me, events: [event & { found }], usage }.
// found false: Google has no such event for this account (deleted, or no longer shared with it). error: the lookup itself
// failed (the meeting stays followed).
export async function lookup(account, { events }, opts = {}) {
  const asks = arr(events).filter((x) => CALENDAR_ID.test(str(x?.calendar)) && EVENT_ID.test(str(x?.id))).slice(0, LOOKUPS_MAX);
  const spec = { op: "lookup", identity: IDENTITY_CALL, events: asks.map((x) => ({ tool: "get_event", args: { calendarId: x.calendar, eventId: x.id } })) };
  const schema = { type: "object", required: ["me", "events"], properties: { me: ME, events: { type: "array", items: EVENT } } };
  const words = `${ME_WORDS} Then call get_event once for each event in the task, with exactly its arguments. ` +
    `List one answer per call. ${EVENT_WORDS} Set found to true when Google returned the event (also when its status is cancelled). ` +
    "When Google said it doesn't exist, set found to false; when the call failed otherwise, give its error. Call nothing else.";
  const r = await readRun({ ...opts, account, service: "googlecalendar", op: "watch",
    task: { words, spec, rules: [ME_RULE, { tool: "get_event", args: { calendarId: (v) => asks.some((x) => x.calendar === v), eventId: (v, i) => asks.some((x) => x.calendar === i.calendarId && x.id === v) } }] }, schema });
  const me = meOf(r);
  const out = [];
  for (const e of arr(r.output.events)) {
    const cal = str(e?.calendar).trim(), id = str(e?.id).trim();
    if (!asks.some((x) => x.calendar === cal && x.id === id)) throw misshapen(r, "The lookup's answer held an event it wasn't asked for");
    // Its own call's answer: an event nobody asked Google for, or one said to be gone that Google did return, is refused.
    const own = r.ledger.of("get_event", (i) => i.calendarId === cal && i.eventId === id);
    if (!own.length) throw invented(r, "an event");
    const returned = own.some((c) => !c.isError && holds(c.text, id));
    if (returned && e.found === false && !own.some((c) => /not.?found|\b404\b|\b410\b/i.test(c.text))) throw invented(r, "a deleted event");
    if (e.found === false || (str(e.error) && errWord(e.error) === "not_found")) { out.push({ calendar: cal, id, found: false }); continue; }
    if (str(e.error)) { out.push({ calendar: cal, id, error: errWord(e.error) }); continue; }
    if (!returned) throw invented(r, "an event");
    const ev = eventOf(asReturned(e, own.flatMap((c) => (c.isError ? [] : [outer(c), outer(c)?.event].filter((x) => obj(x) && str(x.id))))), cal);
    if (ev) out.push({ ...ev, found: true });
  }
  return { me, events: out, usage: r.usage, calls: r.calls };
}
