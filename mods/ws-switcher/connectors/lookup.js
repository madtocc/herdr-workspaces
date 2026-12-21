// One-time lookups for ordinary workspace agents (connfacts "one-time lookups"): the steps Herdr runs for a request an
// agent made with herdr-ws-connector request (connectors/request.js). Node only; run by the switcher through cli.js
// (sweep, preview, answer), never by the requester: cli.js refuses to run under an agent.
//
//   sweep   --ws W --boot B [--elsewhere rq-…=W2,…]   stamps new requests with the Herdr window that shows them, and
//                                           ends those whose requester went away (closed), whose time ran out, whose
//                                           window is gone (Herdr restarted: expired), or that aren't tied to their terminal
//                                           (refused: its pane is in another workspace than W or in no space, as the window
//                                           names them from its panes, or the requester doesn't run inside it, by its
//                                           processes: preview and answer check that again). Nothing is read, and a result
//                                           nobody can collect is dropped.
//   preview --ws W --request rq-… --connection c-…   the account the person picked: checked (this workspace's, active,
//                                           the same verified identity) and the asked resource found by name in its
//                                           lists (names and ids only: what Setup lists too). No content is read.
//   answer  --ws W --request rq-… --decision allow|deny|dismiss|narrow [--limit N] [--shown S]   the person's answer. Allow (S: what
//                                           the prompt rendered, sent back by the prompt; it reads only if the file says the same) claims
//                                           the request once (two windows can't both run it), records it, reads once
//                                           within the bounds and hands the result to the waiting requester only.
//
// Usage (<ws>/usage.jsonl) gets a line before anything is asked of the provider; a lookup whose line can't be written is
// refused there, and a result whose last line can't be written is withheld (its record stays visibly incomplete).
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import {
  LOOKUPS, LOOKUP_MAX, LOOKUP_BYTES, ENDED, END_WORDS, plainWs, connId, requestId, label, identityMatches, identityLabel, gmailLabelOk, pruneRequests, dayStart, shownOf,
} from "../connfacts.js";
import { client, ComposioError, listIn } from "./composio.js";
import { ConnectorError, withLock, readConnections, readProject, projectKey, markExpired, readRequests, writeRequests, writeResult, dropResult, resultIds, appendUsage } from "./store.js";
import { checkAccount, identityFor, githubRepos, calendarList, gmailLabels, CALENDAR_ID } from "./cli.js";

// --- processes: the requester, and the Herdr window that showed the prompt ---

// A process's start time as ps says it, or null when it isn't running.
export function startOf(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return null;
  try { return execFileSync("/bin/ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null; } catch { return null; }
}
export const alive = (pid, start) => Boolean(start) && startOf(pid) === start;
// A process's parent, or null.
function parentOf(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return null;
  try { const n = Number(execFileSync("/bin/ps", ["-o", "ppid=", "-p", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()); return Number.isInteger(n) && n > 0 ? n : null; } catch { return null; }
}
// The process Herdr started a terminal's shell as (`hc get <t> --json`: pid), while the terminal is live; else null. Every
// process that runs in that terminal descends from it. Only a terminal's own id is taken (not a name another one was given).
function terminalRoot(t) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(String(t ?? ""))) return null;
  for (const bin of ["hc", path.join(os.homedir(), ".local", "bin", "hc")]) {
    try {
      const j = JSON.parse(execFileSync(bin, ["get", t, "--json"], { encoding: "utf8", timeout: 8000, maxBuffer: 8 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }));
      return j && j.address === t && j.state === "live" && Number.isInteger(j.pid) && j.pid > 1 ? j.pid : null;
    } catch (e) { if (e?.code !== "ENOENT") return null; }
  }
  return null;
}
// Where those two answers come from; tests, which run in this process, stand in for the terminals and their processes here.
export const hooks = { rootOf: terminalRoot, parentOf };
// Does `pid` run inside the process `root` started: is root it or one of its ancestors (64 levels at most)?
export function descendsFrom(pid, root) {
  let p = pid;
  for (let i = 0; i < 64 && Number.isInteger(p) && p > 1; i++) { if (p === root) return true; p = hooks.parentOf(p); }
  return false;
}
// The result goes to the process that asked, and the prompt names the terminal it asked from: the request's own words (its
// terminal id comes from the requester's environment, which it can set to any terminal's) prove neither. The requester has to
// run inside that terminal, which Herdr found and started. { ok } or { ok: false, why }.
export function bound(r) {
  const root = hooks.rootOf(r.terminal);
  if (!root) return { ok: false, why: `Terminal ${label(r.terminal, 40)} couldn't be found, so Herdr can't tell where this request comes from` };
  if (!descendsFrom(r.pid, root)) return { ok: false, why: `This request doesn't come from terminal ${label(r.terminal, 40)}: the process that asked isn't running inside it, so the result can't be tied to that terminal` };
  return { ok: true };
}
// "<pid>@<start>": a Herdr window (the process that runs its mods), alive while that very process runs.
const bootAlive = (boot) => { const m = /^(\d+)@(.+)$/.exec(String(boot ?? "")); return Boolean(m) && alive(Number(m[1]), m[2]); };

const usageBase = (r) => ({ kind: "lookup", id: r.id, at: r.at, ws: r.ws, agent: label(r.agent, 40), ...(r.who ? { agentName: label(r.who, 60) } : {}), terminal: label(r.terminal, 40), service: r.service, op: r.op,
  asked: label(r.in, 80), limit: r.limit, ...(r.connection ? { connection: r.connection, account: r.account } : {}), ...(r.resource ? { resource: { id: label(r.resource.id, 200), name: label(r.resource.name, 80) } } : {}) });
// The usage line, best effort (an end with no read: the request's own state is what counts).
const note = (r, extra) => { try { appendUsage(r.ws, { ...usageBase(r), ...extra }); return true; } catch { return false; } };

// A request that isn't tied to its terminal ends refused (never read): { ok: false, outcome: "refused", error }.
async function refuseBound(ws, r, why, now) {
  const { before, after } = await change(ws, r.id, (x) => (x.state === "pending" ? ended(x, "refused", now, why) : null), now);
  if (before?.state === "pending") note(after, { decision: "refused", outcome: "none", results: 0, why: label(why, 160) });
  return { ok: false, outcome: "refused", error: why };
}

// One request changed under the lock: fn(request) returns the new request (or null: unchanged). { before, after }.
async function change(ws, id, fn, now = Date.now()) {
  return withLock(() => {
    const f = readRequests(ws);
    const r = f.requests.find((x) => x.id === id) ?? null;
    if (!r) return { before: null, after: null };
    const next = fn(r);
    if (next) writeRequests(ws, pruneRequests({ ...f, requests: f.requests.map((x) => (x.id === id ? next : x)) }, now));
    return { before: r, after: next ?? r };
  });
}
const ended = (r, state, now, why = null) => ({ ...r, state, endedAt: now, ...(why ? { why } : {}) });

// --- sweep ---
export async function sweep({ ws, boot, elsewhere = "", now = Date.now() }) {
  if (!plainWs(ws) || !/^\d+@.{4,80}$/.test(String(boot ?? ""))) throw new ConnectorError("usage", "sweep needs --ws and --boot");
  // request id -> the workspace its terminal is really in when that isn't this one, or "?" when no space holds the terminal
  // (the window knows its panes, spaces and assignments).
  const away = new Map(String(elsewhere ?? "").split(",").map((p) => p.split("=")).filter(([id, w]) => requestId(id) && (w === "?" || (plainWs(w) && w !== ws))));
  const whys = new Map();
  // Who's alive is asked outside the lock (ps); the lock then only writes what was decided.
  const f0 = readRequests(ws);
  const verdict = new Map();
  const waited = new Map(); // reading and done: is its requester still there (a result is kept only for one that is)
  for (const r of f0.requests) if (r.state === "reading" || r.state === "done") waited.set(r.id, alive(r.pid, r.pidStart));
  for (const r of f0.requests) {
    if (r.state !== "pending") continue;
    if (now >= r.expiresAt) verdict.set(r.id, "expired");
    else if (!alive(r.pid, r.pidStart)) verdict.set(r.id, "closed");
    else if (r.shownBy && r.shownBy !== boot && !bootAlive(r.shownBy)) verdict.set(r.id, "expired");
    else if (away.has(r.id)) {
      const w = away.get(r.id);
      whys.set(r.id, w === "?" ? `Terminal ${label(r.terminal, 40)} isn't in any workspace's space, so Herdr can't tell which workspace this request is for: ask from a terminal in one of ${ws}'s spaces`
        // A request is for the workspace its terminal is in: one made from another workspace's folder is never shown or read.
        : `This terminal (${label(r.terminal, 40)}) is in workspace ${w}, not ${ws}: a request is for the workspace its terminal is in, so ask from one of ${ws}'s own terminals`);
      verdict.set(r.id, "refuse");
    } else {
      const b = bound(r);
      if (!b.ok) { whys.set(r.id, b.why); verdict.set(r.id, "refuse"); }
      else if (!r.shownBy) verdict.set(r.id, "show");
    }
  }
  const fresh = [], endedNow = [];
  await withLock(() => {
    const f = readRequests(ws);
    let changed = false;
    const requests = f.requests.map((r) => {
      const v = verdict.get(r.id);
      if (!v || r.state !== "pending") return r;
      changed = true;
      if (v === "show") { if (r.shownBy) return r; fresh.push(r.id); return { ...r, shownBy: boot }; }
      const e = v === "refuse" ? ended(r, "refused", now, whys.get(r.id)) : ended(r, v, now);
      endedNow.push(e);
      return e;
    });
    const pruned = pruneRequests({ ...f, requests }, now);
    if (changed || pruned.requests.length !== f.requests.length) writeRequests(ws, pruned);
    // A result is written only for a request that was claimed (reading) and is taken away by its requester. One left for a
    // request that is gone or ended another way, whose requester has exited, or that nobody collected within a few
    // minutes would keep provider content on disk: dropped. (Under the lock, so a claim in flight is seen as reading.)
    for (const id of resultIds(ws)) {
      const x = pruned.requests.find((y) => y.id === id);
      const since = x?.state === "reading" ? x.answeredAt : x?.state === "done" ? x.endedAt : null;
      if (!(Number.isFinite(since) && now - since < RESULT_KEEP_MS && waited.get(id) !== false)) dropResult(ws, id);
    }
  });
  for (const r of endedNow) note(r, { decision: r.state, outcome: "none", results: 0, ...(r.why ? { why: label(r.why, 160) } : {}) });
  return { ok: true, fresh, ended: endedNow.map((r) => ({ id: r.id, state: r.state })) };
}

// --- the account, checked; the resource, found by name ---

// The tool calls a client makes are counted (Composio's account check isn't a tool).
function counted(key, fetchFn) {
  const n = { tools: 0 };
  return { api: client({ key, fetchFn, onCall: (what) => { if (what === "tool") n.tools++; } }), n };
}
// The connection the person picked, as it is now: this workspace's, of the request's service, connected.
function connectionFor(r, connection) {
  const c = readConnections(r.ws).connections.find((x) => x.id === connection) ?? null;
  if (!c || c.service !== r.service) return { error: "gone", why: "That account isn't connected in this workspace" };
  if (c.status !== "connected") return { error: "expired", why: `${c.name}'s sign-in expired: Reconnect it in Workspace settings > Connectors` };
  return { c };
}
// What a connection is at a moment: changed (another account, identity or access) means a read through it is dropped.
const printOf = (c) => crypto.createHash("sha256").update(JSON.stringify([c.id, c.account, c.identity?.team, c.identity?.user, c.access ?? null, c.status])).digest("hex").slice(0, 24);
// A result waits for its requester at most this long: it polls every 300 ms and gives a read up after 5 minutes.
const RESULT_KEEP_MS = 6 * 60e3;
// Composio and the provider agree it's the same verified account; else a ConnectorError (nothing read).
async function checkSame(api, c) {
  const acc = await checkAccount(api, readProject(), c.ws ?? null, c.service, c.account);
  if (acc.status !== "ACTIVE") { await markExpired(c.ws, c.id, c.account); throw new ConnectorError("expired", `${c.name}'s sign-in is no longer active: Reconnect it in Workspace settings > Connectors`); }
  const id = await identityFor(api, c.service, c.account);
  if (!identityMatches(id, c.identity)) throw new ConnectorError("identity", `${c.name} now signs in as ${identityLabel({ service: c.service, identity: id })}, not the account it was connected as: nothing was read`);
  return id;
}

const norm = (s) => String(s ?? "").trim().toLowerCase();
// The asked resource in the account's own lists: { resource: { id, name } } or { error: not_found | ambiguous, why }.
export async function resolveResource(api, c, asked, timeZone = null) {
  const L = LOOKUPS[c.service];
  const one = (hits, name) => (hits.length === 1 ? { resource: hits[0] }
    : hits.length ? { error: "ambiguous", why: `${hits.length} ${L.what}s in ${c.name} match "${label(asked, 60)}": ask for a narrower request (its id)` }
      : { error: "not_found", why: `${c.name} has no ${L.what} "${label(name ?? asked, 60)}" it can read` });
  if (c.service === "slack") {
    const want = norm(asked).replace(/^#/, ""), byId = /^[CG][A-Z0-9]{6,}$/.test(String(asked).trim()) ? String(asked).trim() : null;
    const list = [];
    let cursor = null;
    for (let i = 0; i < 10; i++) {
      const d = await api.tool("SLACK_LIST_ALL_CHANNELS", c.account, { types: "public_channel,private_channel", exclude_archived: true, limit: 200, ...(cursor ? { cursor } : {}) });
      if (d?.ok === false) throw new ConnectorError("no_permission", `${c.name} didn't allow listing its conversations`);
      for (const x of Array.isArray(d?.channels) ? d.channels : []) if (/^[CG][A-Z0-9]{6,}$/.test(String(x?.id))) list.push({ id: x.id, name: `#${label(x.name) || x.id}` });
      cursor = d?.response_metadata?.next_cursor || null;
      if (!cursor || list.some((x) => (byId ? x.id === byId : norm(x.name) === `#${want}`))) break;
    }
    return one(list.filter((x) => (byId ? x.id === byId : norm(x.name) === `#${want}`)));
  }
  if (c.service === "github") {
    const want = norm(asked), byId = /^[1-9][0-9]{0,14}$/.test(want) ? want : null;
    let from = null, hits = [];
    for (let i = 0; i < 5; i++) {
      const got = await githubRepos(api, c, from);
      hits = got.repos.filter((x) => (byId ? x.id === byId : norm(x.name) === want)).map((x) => ({ id: x.id, name: x.name }));
      if (hits.length || !got.next) break;
      from = { page: JSON.parse(Buffer.from(got.next.slice(3), "base64url").toString("utf8")).page };
    }
    return one(hits);
  }
  if (c.service === "googlecalendar") {
    const want = norm(asked);
    let from = null, hits = [];
    for (let i = 0; i < 3; i++) {
      const got = await calendarList(api, c, timeZone, from);
      hits = got.calendars.filter((x) => (want === "primary" ? x.primary : norm(x.id) === want || norm(x.name) === want)).map((x) => ({ id: x.id, name: x.name, timeZone: x.timeZone }));
      if (hits.length || !got.next) break;
      from = { t: JSON.parse(Buffer.from(got.next.slice(3), "base64url").toString("utf8")).t };
    }
    return one(hits);
  }
  const got = await gmailLabels(api, c);
  const want = norm(asked);
  return one(got.labels.filter((x) => norm(x.id) === want || norm(x.name) === want).map((x) => ({ id: x.id, name: x.name })));
}

// --- the four reads ---

// Where a result stopped, for the next request (--page): "p1." + base64url JSON { s, r: the resource's id, … }.
export const packPage = (o) => `p1.${Buffer.from(JSON.stringify(o)).toString("base64url")}`;
export function unpackPage(v, service, resourceId) {
  if (typeof v !== "string" || !/^p1\.[A-Za-z0-9_-]{4,600}$/.test(v)) return null;
  let o;
  try { o = JSON.parse(Buffer.from(v.slice(3), "base64url").toString("utf8")); } catch { return null; }
  if (!o || typeof o !== "object" || o.s !== service || o.r !== resourceId) return null;
  if (service === "slack") return /^\d{6,12}\.\d{1,8}$/.test(String(o.latest ?? "")) ? { latest: o.latest } : null;
  if (service === "gmail") return typeof o.t === "string" && o.t && o.t.length <= 400 ? { t: o.t } : null;
  return Number.isInteger(o.skip) && o.skip > 0 && o.skip <= 400 ? { skip: o.skip } : null;
}
const clean = (s, max) => { const v = String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim(); return v.length > max ? `${v.slice(0, max - 1)}…` : v; };
function iso(ms) {
  const d = new Date(ms), m = -d.getTimezoneOffset(), sg = m >= 0 ? "+" : "-", a = Math.abs(m), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${sg}${p(Math.floor(a / 60))}:${p(a % 60)}`;
}
const outOfScope = () => new ConnectorError("scope", "The provider's answer held something outside the approved resource: the whole result was withheld");
// A tool's own refusal (rate limit, missing permission, gone) as a ConnectorError that says it plainly.
function toolRefusal(e, c, what) {
  if (!(e instanceof ComposioError && e.kind === "tool")) return e;
  if (/rate.?limit|quota|\b429\b|too many requests|ratelimited/i.test(e.message)) return new ConnectorError("rate", `${c.name} is rate limited just now: ask again later`);
  if (/not found|\b404\b|channel_not_found|notFound/i.test(e.message)) return new ConnectorError("not_found", `${what} can't be found in ${c.name} any more`);
  if (/forbidden|\b403\b|permission|not_in_channel|missing_scope|access/i.test(e.message)) return new ConnectorError("no_permission", `${c.name} may not read ${what}`);
  return new ConnectorError("failed", `${c.name}'s provider refused the read`);
}

async function readSlack(api, c, res, n, page) {
  const d = await api.tool("SLACK_FETCH_CONVERSATION_HISTORY", c.account, { channel: res.id, limit: Math.min(100, n * 2 + 5), inclusive: false, ...(page ? { latest: page.latest } : {}) });
  if (d?.ok === false) {
    const err = String(d.error ?? "").replace(/[^a-z0-9_]/gi, "").slice(0, 40);
    if (err === "ratelimited") throw new ConnectorError("rate", `${c.name} is rate limited just now: ask again later`);
    throw new ConnectorError(["channel_not_found", "not_in_channel", "is_archived", "missing_scope", "access_denied"].includes(err) ? "no_permission" : "failed", `Slack refused reading ${res.name} (${err || "no reason"})`);
  }
  const msgs = Array.isArray(d?.messages) ? d.messages : [];
  if (msgs.some((m) => m?.channel && m.channel !== res.id)) throw outOfScope();
  const us = (ts) => (/^\d{6,12}\.\d{1,8}$/.test(String(ts ?? "")) ? ts : null);
  const keep = msgs.filter((m) => us(m?.ts) && m.user && !m.bot_id && (!m.subtype || ["thread_broadcast", "file_share", "me_message"].includes(m.subtype)))
    .sort((a, b) => Number(b.ts) - Number(a.ts));
  const page1 = keep.slice(0, n);
  const more = keep.length > n || Boolean(d?.has_more);
  const names = new Map();
  const nameOf = async (id) => {
    if (id === c.identity.user) return c.identity.userName;
    if (names.has(id)) return names.get(id);
    let nm = id;
    if (/^[UW][A-Z0-9]{6,}$/.test(id)) {
      const u = await api.tool("SLACK_RETRIEVE_DETAILED_USER_INFORMATION", c.account, { user: id }).catch(() => null);
      nm = clean(u?.user?.profile?.display_name || u?.user?.profile?.real_name || u?.user?.name || id, 80);
    }
    names.set(id, nm);
    return nm;
  };
  const text = (raw) => clean(String(raw ?? "").replace(/<@([UW][A-Z0-9]+)(?:\|([^>]*))?>/g, (_, id, nm) => `@${nm || (id === c.identity.user ? c.identity.userName : id)}`)
    .replace(/<#([CGD][A-Z0-9]+)\|([^>]*)>/g, "#$2").replace(/<!(here|channel|everyone)(?:\|[^>]*)?>/g, "@$1").replace(/<([^<>|]+)\|([^<>]+)>/g, "$2").replace(/<([^<>]+)>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"), 500);
  const items = [];
  for (const m of page1) {
    const tsNoDot = m.ts.replace(".", ""), th = m.thread_ts && m.thread_ts !== m.ts ? m.thread_ts : null;
    items.push({ author: await nameOf(m.user), at: iso(Number(m.ts) * 1000), excerpt: text(m.text),
      url: `${c.identity.origin}/archives/${res.id}/p${tsNoDot}${th ? `?thread_ts=${th}&cid=${res.id}` : ""}`, _ts: m.ts });
  }
  return { items, more, nextOf: (kept) => (kept.length ? { latest: kept[kept.length - 1]._ts } : null) };
}

async function readGithub(api, c, res, n, page) {
  const [owner, repo] = res.name.split("/");
  const list = [];
  let truncated = false;
  for (let p = 1; p <= 3; p++) {
    const d = await api.tool("GITHUB_LIST_PULL_REQUESTS", c.account, { owner, repo, state: "open", sort: "created", direction: "desc", per_page: 100, page: p });
    const got = listIn(d, ["pull_requests"]);
    if (!got) throw new ConnectorError("failed", "GitHub's answer didn't read");
    list.push(...got);
    if (got.length < 100) break;
    if (p === 3) truncated = true;
  }
  for (const p of list) { const full = p?.base?.repo?.full_name; if (full && norm(full) !== norm(res.name)) throw outOfScope(); }
  const me = c.identity.user;
  // Newest first, whatever order the list came in (by when it was opened, else its number).
  const opened = (p) => { const t = Date.parse(p?.created_at ?? ""); return Number.isNaN(t) ? 0 : t; };
  const waiting = list.filter((p) => Number.isInteger(p?.number) && p.state === "open" && Array.isArray(p.requested_reviewers) && p.requested_reviewers.some((u) => String(u?.id ?? "") === me))
    .sort((a, b) => opened(b) - opened(a) || b.number - a.number);
  const skip = page?.skip ?? 0;
  const slice = waiting.slice(skip, skip + n);
  const items = slice.map((p) => ({ repository: res.name, number: p.number, title: clean(p.title, 200), author: clean(p.user?.login, 40), state: "open, waiting for your review",
    url: `https://github.com/${res.name}/pull/${p.number}` }));
  return { items, more: waiting.length > skip + n || truncated, nextOf: (kept) => ({ skip: skip + kept.length }) };
}

const zoneOk = (z) => { if (typeof z !== "string" || !z || z.length > 64) return false; try { new Intl.DateTimeFormat("en-GB", { timeZone: z }); return true; } catch { return false; } };
function whenText(e, zone) {
  const allDay = !e?.start?.dateTime && Boolean(e?.start?.date);
  if (allDay) return `${e.start.date}, all day`;
  const t = Date.parse(e?.start?.dateTime ?? ""), u = Date.parse(e?.end?.dateTime ?? "");
  if (Number.isNaN(t)) return "";
  const fmt = (ms) => Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "longOffset" })
    .formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const p = fmt(t), q = Number.isNaN(u) ? null : fmt(u);
  return `${p.weekday} ${p.day} ${p.month} ${p.year} ${p.hour}:${p.minute}${q ? `–${q.hour}:${q.minute}` : ""} ${zone} (UTC${p.timeZoneName === "GMT" ? "+00:00" : p.timeZoneName.replace(/^GMT/, "")})`;
}
async function readCalendar(api, c, res, n, page, r) {
  const from = dayStart(r.from), to = dayStart(r.to) + 864e5;
  const list = [];
  let token = null, zone = null, truncated = false;
  for (let p = 1; p <= 4; p++) {
    const d = await api.tool("GOOGLECALENDAR_EVENTS_LIST", c.account, { calendarId: res.id, timeMin: iso(from), timeMax: iso(to), singleEvents: true, showDeleted: true, maxResults: 250, ...(token ? { pageToken: token } : {}) });
    const got = listIn(d, ["items", "events"]);
    if (!got) throw new ConnectorError("failed", "Google's answer didn't read");
    list.push(...got.filter((e) => typeof e?.id === "string" && e.id));
    zone ??= typeof d?.timeZone === "string" ? d.timeZone : null;
    token = d?.nextPageToken ?? d?.next_page_token ?? null;
    if (!token) break;
    if (p === 4) truncated = true;
  }
  for (const e of list) if (e?.calendarId && e.calendarId !== res.id) throw outOfScope();
  const upd = (e) => { const t = Date.parse(e?.updated ?? ""); return Number.isNaN(t) ? 0 : t; };
  const sorted = list.sort((a, b) => upd(b) - upd(a) || String(a.id).localeCompare(String(b.id)));
  const skip = page?.skip ?? 0;
  const items = sorted.slice(skip, skip + n).map((e) => {
    const z = [e?.start?.timeZone, zone, res.timeZone].find(zoneOk) ?? "UTC";
    const link = typeof e.htmlLink === "string" && /^https:\/\/(www\.google\.com|calendar\.google\.com)\//.test(e.htmlLink) ? e.htmlLink : null;
    return { title: clean(e.summary, 120) || "(no title)", status: e.status === "cancelled" ? "cancelled" : "confirmed", when: whenText(e, z), timeZone: z, calendar: clean(res.name, 80),
      changed: upd(e) ? iso(upd(e)) : null, ...(link ? { url: link } : {}) };
  });
  return { items, more: sorted.length > skip + n || truncated, nextOf: (kept) => ({ skip: skip + kept.length }) };
}

async function readGmail(api, c, res, n, page) {
  const d = await api.tool("GMAIL_FETCH_EMAILS", c.account, { user_id: "me", label_ids: [res.id], ids_only: false, verbose: false, include_payload: false, include_spam_trash: false,
    max_results: n, ...(page ? { page_token: page.t } : {}) });
  const list = listIn(d, ["messages"]);
  if (!list) throw new ConnectorError("failed", "Gmail's answer didn't read");
  const token = d?.nextPageToken ?? d?.next_page_token ?? null;
  const ID = /^[A-Za-z0-9_-]{6,64}$/;
  const items = [];
  for (const x of list.slice(0, n)) {
    const id = String(x?.messageId ?? x?.id ?? "");
    if (!ID.test(id)) continue;
    const m0 = await api.tool("GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID", c.account, { user_id: "me", message_id: id, format: "metadata" });
    const m = [m0, m0?.message, m0?.data].find((v) => v && typeof v === "object" && String(v.id ?? v.messageId ?? "") === id) ?? m0 ?? {};
    const labels = Array.isArray(m.labelIds) ? m.labelIds.map(String) : null;
    if (labels && !labels.includes(res.id)) throw outOfScope();
    const header = (name) => (Array.isArray(m?.payload?.headers) ? m.payload.headers.find((h) => String(h?.name ?? "").toLowerCase() === name)?.value : null);
    const t = Number(m.internalDate) || Date.parse(String(x.messageTimestamp ?? "")) || null;
    const un = (s) => String(s ?? "").replace(/&#(\d{1,6});/g, (_m, k) => String.fromCodePoint(Number(k))).replace(/&quot;/g, "\"").replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    items.push({ from: clean(m.sender ?? m.from ?? header("from") ?? x.sender, 120) || "unknown sender", subject: clean(m.subject ?? header("subject") ?? x.subject, 160) || "(no subject)",
      at: t ? iso(t) : null, excerpt: clean(un(m.snippet ?? ""), 160), url: `https://mail.google.com/mail/u/${encodeURIComponent(c.identity.user)}/#all/${id}` });
  }
  return { items, more: Boolean(token) || list.length > n, nextOf: (kept) => (kept.length === items.length && token ? { t: String(token) } : null) };
}

// The read, within its bounds: at most `limit` items and LOOKUP_BYTES of JSON; a page that stops short says more exists.
export async function readOnce(api, c, r, res, limit) {
  const page = r.page ? unpackPage(r.page, r.service, res.id) : null;
  if (r.page && !page) throw new ConnectorError("usage", "--page belongs to another resource or service: nothing was read");
  const n = Math.max(1, Math.min(LOOKUP_MAX, limit));
  let got;
  try {
    got = r.service === "slack" ? await readSlack(api, c, res, n, page) : r.service === "github" ? await readGithub(api, c, res, n, page)
      : r.service === "googlecalendar" ? await readCalendar(api, c, res, n, page, r) : await readGmail(api, c, res, n, page);
  } catch (e) { throw toolRefusal(e, c, res.name); }
  let items = got.items.slice(0, n), more = got.more || got.items.length > n;
  const shape = (list, m) => ({ status: "ok", account: c.name, service: LOOKUPS[r.service].arg, resource: res.name, more: m, items: list.map(({ _ts, ...rest }) => rest) });
  while (items.length && Buffer.byteLength(JSON.stringify(shape(items, true))) > LOOKUP_BYTES - 1024) { items = items.slice(0, -1); more = true; }
  const nx = more ? got.nextOf(items) : null;
  return { ...shape(items, more), ...(nx ? { next: packPage({ s: r.service, r: res.id, ...nx }) } : {}) };
}

// --- preview: the account the person picked, and the resource it holds by that name ---
export async function preview({ ws, request, connection, who = null, fetchFn, now = Date.now() }) {
  if (!plainWs(ws) || !requestId(request) || !connId(connection)) throw new ConnectorError("usage", "preview needs --ws, --request rq-… and --connection c-…");
  const r0 = readRequests(ws).requests.find((x) => x.id === request);
  if (!r0) return { ok: false, outcome: "gone", error: "That request isn't waiting any more" };
  const r = { ...r0, ...(who ? { who: label(who, 60) } : {}) };
  if (r.state !== "pending") return { ok: false, outcome: "answered", error: "That request was already answered" };
  if (now >= r.expiresAt) return { ok: false, outcome: "expired", error: "That request expired" };
  if (!alive(r.pid, r.pidStart)) { await change(ws, r.id, (x) => (x.state === "pending" ? ended(x, "closed", now) : null)); note(r, { decision: "closed", outcome: "none", results: 0 }); return { ok: false, outcome: "closed", error: "The agent that asked isn't waiting any more" }; }
  const tie = bound(r);
  if (!tie.ok) return refuseBound(ws, r, tie.why, now);
  const got = connectionFor(r, connection);
  const pick = (x) => (x.state === "pending" ? { ...x, ...(r.who ? { who: r.who } : {}), connection, account: got.c?.name ?? null, resource: null, resolveError: null } : null);
  if (got.error) { await change(ws, r.id, (x) => (x.state === "pending" ? { ...x, connection: null, resource: null, resolveError: got.why } : null)); return { ok: false, outcome: got.error, error: got.why }; }
  const c = { ...got.c, ws };
  // The usage record first: names are asked of the provider only once it's written.
  if (!note({ ...r, connection, account: c.name }, { decision: "waiting", outcome: "none", calls: { names: 0, content: 0 }, results: 0 })) {
    await change(ws, r.id, (x) => (x.state === "pending" ? ended(x, "refused", now, "Herdr couldn't write the usage record, so nothing was asked of the provider") : null));
    return { ok: false, outcome: "usage", error: "Herdr couldn't write the usage record (~/.herdr/connectors/<workspace>/usage.jsonl): the request was refused and nothing was read" };
  }
  await change(ws, r.id, pick);
  const k = projectKey();
  const { api, n } = counted(k.value, fetchFn);
  let res, tz = null;
  try {
    tz = (await checkSame(api, c)).timeZone ?? null;
    res = await resolveResource(api, c, r.in, tz);
  } catch (e) {
    const why = e instanceof ConnectorError || e instanceof ComposioError ? e.message : "The account couldn't be checked";
    await change(ws, r.id, (x) => (x.state === "pending" && x.connection === connection ? { ...x, resolveError: why, nameCalls: (x.nameCalls ?? 0) + n.tools } : null));
    note({ ...r, connection, account: c.name }, { decision: "waiting", outcome: "none", calls: { names: (r.nameCalls ?? 0) + n.tools, content: 0 } });
    return { ok: false, outcome: e.kind ?? "failed", error: why };
  }
  const nameCalls = (r.nameCalls ?? 0) + n.tools;
  // The resource was found for this very ask, so the file must still say it when the result is written back.
  const want = res.resource ? JSON.stringify(shownOf({ ...r, connection, resource: res.resource })) : null;
  const { after } = await change(ws, r.id, (x) => (x.state === "pending" && x.connection === connection && (!want || JSON.stringify(shownOf({ ...x, resource: res.resource })) === want)
    ? { ...x, resource: res.resource ?? null, resolveError: res.error ? res.why : null, nameCalls, print: printOf(got.c) } : null));
  note({ ...r, connection, account: c.name, ...(res.resource ? { resource: res.resource } : {}) }, { decision: "waiting", outcome: "none", calls: { names: nameCalls, content: 0 } });
  if (after?.connection !== connection || (want && JSON.stringify(shownOf(after)) !== want)) return { ok: false, outcome: "answered", error: "That request changed meanwhile" };
  return res.error ? { ok: false, outcome: res.error, error: res.why } : { ok: true, resource: { name: res.resource.name } };
}

// --- answer ---
export async function answer({ ws, request, decision, limit = null, shown = null, who = null, fetchFn, now = Date.now() }) {
  if (!plainWs(ws) || !requestId(request) || !["allow", "deny", "dismiss", "narrow"].includes(decision)) throw new ConnectorError("usage", "answer needs --ws, --request rq-… and --decision allow|deny|dismiss|narrow");
  if (decision !== "allow") {
    const state = decision === "deny" ? "denied" : decision === "dismiss" ? "dismissed" : "refused";
    const why = decision === "narrow" ? "The person asks for a narrower request: name the resource exactly (its id)" : null;
    const { before, after } = await change(ws, request, (x) => (x.state === "pending" ? ended({ ...x, ...(who ? { who: label(who, 60) } : {}) }, state, now, why) : null));
    if (!before) return { ok: false, outcome: "gone", error: "That request isn't waiting any more" };
    if (before.state !== "pending") return { ok: false, outcome: "answered", error: "That request was already answered" };
    note(after, { decision: state, outcome: "none", calls: { names: after.nameCalls ?? 0, content: 0 }, results: 0, ...(why ? { why } : {}) });
    return { ok: true, state };
  }
  const r0 = readRequests(ws).requests.find((x) => x.id === request);
  if (!r0) return { ok: false, outcome: "gone", error: "That request isn't waiting any more" };
  const n = limit == null ? r0.limit : Number(limit);
  if (!Number.isInteger(n) || n < 1 || n > r0.limit) return { ok: false, outcome: "usage", error: `The limit can only go down from ${r0.limit}` };
  const live = alive(r0.pid, r0.pidStart);
  if (r0.state === "pending" && live) { const tie = bound(r0); if (!tie.ok) return refuseBound(ws, r0, tie.why, now); }
  // The one claim: pending -> reading, under the lock. A second answer (another window) finds it taken.
  const { before, after: r } = await change(ws, request, (x) => {
    if (x.state !== "pending") return null;
    if (now >= x.expiresAt) return ended(x, "expired", now);
    if (!live) return ended(x, "closed", now);
    if (!x.connection || !x.resource || x.resolveError) return null;
    // Only what the prompt rendered is read, as it sent it back with this answer (the request file can't vouch for itself).
    if (typeof shown !== "string") return ended(x, "refused", now, "The prompt didn't say what it showed: nothing was read");
    if (shown !== JSON.stringify(shownOf(x))) return ended(x, "refused", now, "The request changed after it was shown to you: nothing was read");
    return { ...x, ...(who ? { who: label(who, 60) } : {}), state: "reading", approvedLimit: n, answeredAt: now };
  });
  if (!before || before.state !== "pending") return { ok: false, outcome: "answered", error: "That request was already answered" };
  if (ENDED.includes(r.state)) { note(r, { decision: r.state, outcome: "none", results: 0 }); return { ok: false, outcome: r.state, error: r.why ?? END_WORDS[r.state] }; }
  if (r.state !== "reading") return { ok: false, outcome: "usage", error: "Pick an account that has the resource first" };
  const fail = async (state, why, calls, usage = true) => {
    await change(ws, request, (x) => (x.state === "reading" ? ended(x, state, Date.now(), why) : null));
    if (usage) note(r, { decision: "allowed", outcome: state === "closed" ? "none" : "failed", calls: { names: r.nameCalls ?? 0, content: calls }, results: 0, why: label(why, 160) });
    return { ok: false, outcome: state, error: why };
  };
  // Recorded before the provider is contacted; a record that can't be written stops it here.
  try { appendUsage(ws, { ...usageBase(r), decision: "allowed", outcome: "reading", limit: n, calls: { names: r.nameCalls ?? 0, content: 0 }, results: 0 }); }
  catch { return fail("failed", "Herdr couldn't write the usage record, so nothing was read", 0, false); }
  // The account as it was previewed, still: else nothing is read (another account never stands in).
  const got = connectionFor(r, r.connection);
  if (got.error || printOf(got.c) !== r.print) return fail("failed", got.why ?? "The account changed after it was picked: nothing was read", 0);
  const c = { ...got.c, ws };
  let out, calls = 0;
  try {
    const k = projectKey();
    const cl = counted(k.value, fetchFn);
    try { await checkSame(cl.api, c); out = await readOnce(cl.api, c, r, r.resource, n); }
    finally { calls = cl.n.tools; }
  } catch (e) {
    const why = e instanceof ConnectorError || e instanceof ComposioError ? e.message : "The read stopped on an error";
    return fail("failed", why, calls);
  }
  // Dropped if the account changed during the read, or nobody waits for it any more (never another terminal).
  const now2 = readConnections(ws).connections.find((x) => x.id === r.connection);
  if (!now2 || printOf(now2) !== r.print) return fail("failed", "The account was disconnected, replaced or edited during the read: the result was dropped", calls);
  if (!alive(r.pid, r.pidStart)) return fail("closed", "The agent that asked went away before the result was ready: nothing was delivered", calls);
  writeResult(ws, request, { id: request, ...out });
  try { appendUsage(ws, { ...usageBase(r), decision: "allowed", outcome: out.more ? "partial" : "ok", limit: n, calls: { names: r.nameCalls ?? 0, content: calls }, results: out.items.length, more: out.more }); }
  catch { dropResult(ws, request); return fail("failed", "Herdr couldn't complete the usage record, so the result was withheld", calls, false); }
  await change(ws, request, (x) => (x.state === "reading" ? { ...ended(x, "done", Date.now()), results: out.items.length, more: out.more } : null));
  // The requester may have gone between the check above and now: nobody would collect the result, so it isn't left on disk.
  if (!alive(r.pid, r.pidStart)) dropResult(ws, request);
  return { ok: true, state: "done", results: out.items.length, more: out.more, calls };
}
