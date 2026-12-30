// One-time lookups for ordinary workspace agents (connfacts "one-time lookups"): the steps Herdr runs for a request an
// agent made with herdr-ws-connector request (connectors/request.js). Node only; run by the switcher through cli.js
// (sweep, preview, answer), never by the requester: cli.js refuses to run under an agent.
//
//   sweep   --ws W --boot B [--elsewhere rq-…=W2,…] [--roots rq-…=<pid>,…]   stamps new requests with whoever shows them (B: a
//                                           Herdr window, or with none open the part for phones), takes over those whose window
//                                           or part for phones is gone (their time never begins anew), and ends those whose
//                                           requester went away (closed), whose time ran out, or that aren't tied to their terminal
//                                           (refused: its pane is in another workspace than W or in no space, as the window
//                                           names them from its panes, or the requester doesn't run inside it, by its
//                                           processes: preview and answer check that again). Nothing is read, and a result
//                                           nobody can collect is dropped. --roots: each terminal's own process, from who has
//                                           Herdr's list of them; one that isn't in it is left for the next sweep. Else hc says it.
//   preview --ws W --request rq-… --connection c-…   the account the person picked: checked (this workspace's, connected,
//                                           not held by a plan or rate limit) and the asked resource found by name in its
//                                           lists, as Setup lists them: one read run of the service's browse tools (names
//                                           and ids, the identity first: the same verified one), or for GitHub GET user and
//                                           GET repos/<owner>/<name> through gh. No content is read. [--root <pid>] as --roots.
//                                           [--resource <id>]: one of the several that the last look on this account found by
//                                           that name (found). Nothing is asked of the provider for it.
//   answer  --ws W --request rq-… --decision allow|deny|dismiss|narrow [--limit N] [--shown S] [--by <phone>-<act> --until <ms>] [--root <pid>]   the person's answer,
//                                           given on the Mac, or by that press on that phone. Allow (S: what
//                                           the prompt rendered, sent back by the prompt; it reads only if the file says the same) claims
//                                           the request once (two windows can't both run it), records it, reads once
//                                           within the bounds and hands the result to the waiting requester only.
//
// The read itself (Allow once): Slack, Google Calendar and Gmail through the picked Claude account's own claude.ai
// connector, in read runs on Haiku allowed only the service's lookup tools (connfacts READ_TOOLS[service].lookup:
// claude.js readRun); GitHub through gh as the picked login (GET calls on GH_READS.lookup, no model). Every run and every
// gh session starts by reading who the account is: another identity stops it (the connection is marked for attention),
// and nothing is ever read through another account. An answer holding anything outside the approved resource is
// withheld whole.
//
// Usage (<ws>/usage.jsonl) gets a line before anything is asked of the provider; a lookup whose line can't be written is
// refused there, and a result whose last line can't be written is withheld (its record stays visibly incomplete). Lines
// count read runs (and the model and what they used) and tool calls, or GitHub's gh calls, never a payload.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import {
  ENDED, END_WORDS, LOOKUPS, LOOKUP_MAX, LOOKUP_BYTES, LOOKUP_GH_PAGES, READ_MODEL, plainWs, connId, requestId, label, pruneRequests, shownOf,
  identityMatches, mismatchWords, slackId, SLACK_ID_WHY, holdFor, holdWords, viaLabel, dayStart, runUseOf,
} from "../connfacts.js";
import { ConnectorError, withLock, readConnections, readRequests, writeRequests, writeResult, dropResult, resultIds, appendUsage, readHolds, holdReads, markAttention } from "./store.js";
import { RunError } from "./claude.js";
import * as slack from "./slack.js";
import * as calendar from "./calendar.js";
import * as gmail from "./gmail.js";
import * as github from "./github.js";

const { GhError } = github;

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
// known: the terminal's own process, when whoever runs this has it from Herdr's own list; null: that list has no such terminal.
export function bound(r, known = undefined) {
  const root = known === undefined ? hooks.rootOf(r.terminal) : known;
  if (!root) return { ok: false, why: `Terminal ${label(r.terminal, 40)} couldn't be found, so Herdr can't tell where this request comes from` };
  if (!descendsFrom(r.pid, root)) return { ok: false, why: `This request doesn't come from terminal ${label(r.terminal, 40)}: the process that asked isn't running inside it, so the result can't be tied to that terminal` };
  return { ok: true };
}
// "<pid>@<start>": a Herdr window (the process that runs its mods), alive while that very process runs.
const bootAlive = (boot) => { const m = /^(\d+)@(.+)$/.exec(String(boot ?? "")); return Boolean(m) && alive(Number(m[1]), m[2]); };

const usageBase = (r) => ({ kind: "lookup", id: r.id, at: r.at, ws: r.ws, agent: label(r.agent, 40), ...(r.who ? { agentName: label(r.who, 60) } : {}), terminal: label(r.terminal, 40), service: r.service, op: r.op,
  asked: label(r.in, 80), limit: r.limit, ...(r.connection ? { connection: r.connection, account: r.account } : {}), ...(r.resource ? { resource: { id: label(r.resource.id, 200), name: label(r.resource.name, 80) } } : {}),
  ...(r.answeredBy?.act ? { by: r.answeredBy.by, act: r.answeredBy.act } : {}) });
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
const pidOf = (v) => (/^[1-9]\d{0,9}$/.test(String(v ?? "")) && Number(v) > 1 ? Number(v) : null);
export async function sweep({ ws, boot, elsewhere = "", roots = null, now = Date.now() }) {
  if (!plainWs(ws) || !/^\d+@.{4,80}$/.test(String(boot ?? ""))) throw new ConnectorError("usage", "sweep needs --ws and --boot");
  // request id -> the workspace its terminal is really in when that isn't this one, or "?" when no space holds the terminal
  // (the window knows its panes, spaces and assignments).
  const away = new Map(String(elsewhere ?? "").split(",").map((p) => p.split("=")).filter(([id, w]) => requestId(id) && (w === "?" || (plainWs(w) && w !== ws))));
  const known = roots === null ? null : new Map(String(roots).split(",").map((p) => p.split("=")).filter(([id]) => requestId(id)).map(([id, pid]) => [id, pidOf(pid)]));
  const whys = new Map();
  const gone = new Map(); // request id -> who showed it and isn't there any more
  // Who's alive is asked outside the lock (ps); the lock then only writes what was decided.
  const f0 = readRequests(ws);
  const verdict = new Map();
  const waited = new Map(); // reading and done: is its requester still there (a result is kept only for one that is)
  for (const r of f0.requests) if (r.state === "reading" || r.state === "done") waited.set(r.id, alive(r.pid, r.pidStart));
  for (const r of f0.requests) {
    if (r.state !== "pending") continue;
    if (now >= r.expiresAt) verdict.set(r.id, "expired");
    else if (!alive(r.pid, r.pidStart)) verdict.set(r.id, "closed");
    else if (away.has(r.id)) {
      const w = away.get(r.id);
      whys.set(r.id, w === "?" ? `Terminal ${label(r.terminal, 40)} isn't in any workspace's space, so Herdr can't tell which workspace this request is for: ask from a terminal in one of ${ws}'s spaces`
        // A request is for the workspace its terminal is in: one made from another workspace's folder is never shown or read.
        : `This terminal (${label(r.terminal, 40)}) is in workspace ${w}, not ${ws}: a request is for the workspace its terminal is in, so ask from one of ${ws}'s own terminals`);
      verdict.set(r.id, "refuse");
    } else if (!known || known.has(r.id)) {
      const b = bound(r, known?.get(r.id));
      if (!b.ok) { whys.set(r.id, b.why); verdict.set(r.id, "refuse"); }
      else if (!r.shownBy) verdict.set(r.id, "show");
      else if (r.shownBy !== boot && !bootAlive(r.shownBy)) { gone.set(r.id, r.shownBy); verdict.set(r.id, "show"); }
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
      if (v === "show") { if ((r.shownBy ?? null) !== (gone.get(r.id) ?? null)) return r; fresh.push(r.id); return { ...r, shownBy: boot }; }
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

// The connection the person picked, as it is now: this workspace's, of the request's service, connected.
function connectionFor(r, connection) {
  const c = readConnections(r.ws).connections.find((x) => x.id === connection) ?? null;
  if (!c || c.service !== r.service) return { error: "gone", why: "That account isn't connected in this workspace" };
  if (c.status !== "connected") return { error: "attention", why: `${c.name} needs attention in Workspace settings > Connectors${c.why ? `: ${c.why}` : ""}` };
  return { c };
}
// What a connection is at a moment: changed (another account, identity or access) means a read through it is dropped.
const printOf = (c) => crypto.createHash("sha256").update(JSON.stringify([c.id, c.via, c.identity?.team, c.identity?.user, c.status])).digest("hex").slice(0, 24);
// A result waits for its requester at most this long: it polls every 300 ms and gives a read up after 5 minutes.
const RESULT_KEEP_MS = 6 * 60e3;
// Read runs (or Setup list pages) finding a resource by name may take, at most.
export const FIND_RUNS = 2;

// --- what a step used: read runs (with what they used, as Claude reported it) and tool calls, or gh calls ---
const tally = () => ({ runs: 0, calls: 0, run: null });
const USE_KEYS = ["inputTokens", "outputTokens", "cacheReadTokens", "cacheCreationTokens", "costUSD", "turns", "ms"];
// One reader's answer, or the RunError it ended with (a run that started counts, whatever became of its answer): a read
// run, counted with its tool calls.
function took(t, x) {
  const u = runUseOf(x?.usage);
  if (x?.usage || x?.ran) t.runs++;
  if (u) { if (!t.run) t.run = { ...u }; else for (const k of USE_KEYS) if (u[k] != null) t.run[k] = (t.run[k] ?? 0) + u[k]; t.run.model ??= u.model; }
  t.calls += Number(x?.calls) || 0;
}
// A tally as a usage line's fields: { runs: { names, content }, calls: { names, content }, model?, run? }.
const useOf = (names, t = tally()) => ({ runs: { names: names?.runs ?? 0, content: t.runs }, calls: { names: names?.calls ?? 0, content: t.calls },
  ...(t.runs ? { model: label(t.run?.model ?? READ_MODEL, 40) } : {}), ...(t.run ? { run: t.run } : {}) });
const plusNames = (a, t) => ({ runs: (a?.runs ?? 0) + t.runs, calls: (a?.calls ?? 0) + t.calls });

// --- the account, the same one; refusals in words ---

// The account a connection reads through, for the readers: a Claude account's id, or a gh login.
const acct = (c) => (c.via?.kind === "gh" ? c.via.login : c.via?.account);
// The identity a run (or gh's GET user) reported must be the one the connection was added as: else it's marked for attention
// (Connectors says which identity it reads as now) and nothing is read or delivered.
async function same(c, me) {
  if (me && identityMatches(me, c.identity)) return;
  const words = me ? mismatchWords(c, me) : `${c.name} didn't say which account it is`;
  await markAttention(c.ws, c.id, c.via, words, { me }).catch(() => {});
  throw new ConnectorError("identity", `${words}: nothing was read. Check it in Workspace settings > Connectors`);
}
const ghWho = (u) => (u && /^[1-9][0-9]{0,14}$/.test(String(u.id ?? "")) ? { team: "github.com", user: String(u.id), userName: String(u.login ?? "") } : null);
// A stop the account itself should show (signed out, connector not authorized, plan or rate limit), noted where the
// scheduled reads note it, so Connectors and the watches say it too.
async function noteTrouble(c, e) {
  try {
    if (e instanceof GhError && (e.kind === "signed-out" || e.kind === "missing")) await markAttention(c.ws, c.id, c.via, refusalOf(e, c));
    else if (e instanceof GhError && e.kind === "rate") await holdReads({ kind: "rate", ws: c.ws, connection: c.id });
    else if (e instanceof RunError && (e.kind === "signed-out" || e.kind === "not-authorized")) await markAttention(c.ws, c.id, c.via, refusalOf(e, c));
    else if (e instanceof RunError && e.kind === "plan") await holdReads({ kind: "plan", via: c.via, until: e.until ?? null });
    else if (e instanceof RunError && e.kind === "rate") await holdReads({ kind: "rate", ws: c.ws, connection: c.id });
  } catch { /* the refusal itself still stands */ }
}
// Why a step stopped, in the words the prompt, Usage and the requester see: never a provider's text.
function refusalOf(e, c) {
  if (e instanceof ConnectorError) return e.message;
  if (e instanceof GhError) {
    return { missing: "The gh command isn't installed on this Mac", "signed-out": `gh isn't signed in as ${c.via?.login} any more: run gh auth login in a terminal (as ${c.via?.login}), then Check again`,
      rate: `GitHub is rate limiting ${c.name} just now: ask again later`, not_found: `GitHub doesn't show that repository to ${c.name}`, no_permission: `${c.name} has no permission to read that repository on GitHub`,
      path: "A GitHub read outside Herdr's read list was refused", timeout: "GitHub took too long to answer" }[e.kind] ?? "GitHub refused the read";
  }
  if (e instanceof RunError) {
    return { missing: e.message, "signed-out": `${c.name}'s Claude account is signed out: sign in again in Settings > Accounts`,
      "not-authorized": `${c.name}'s claude.ai connector isn't ${e.state === "needs-auth" ? "authorized" : e.state === "absent" ? "set up" : "answering"} for its Claude account: check it in claude.ai (Settings > Connectors)`,
      plan: `${c.name}'s Claude account reached its plan's usage limit: ask again later`, rate: `${c.name} is being asked too often just now: ask again in a few minutes`,
      tool: e.message, output: "The read run's answer wasn't in the expected shape", timeout: "The read run took too long and was stopped",
      // Steered by something it read, or listing what its tools never returned for the approved resource.
      stray: ["denied", "short", "words"].includes(e.why) ? e.message : "The read run went outside the approved resource, so the whole result was withheld",
      no_permission: `${c.name}: ${e.message}`, usage: e.message }[e.kind] ?? e.message;
  }
  return "The read stopped on an error in Herdr";
}
// A service's own refusal of the resource, in one word (Slack's error code, Google's error), as a ConnectorError.
function resourceRefused(word, c, res) {
  const w = String(word ?? "").toLowerCase();
  if (/rate|quota|too.?many|429/.test(w)) return new ConnectorError("rate", `${c.name} is rate limited just now: ask again later`);
  if (/not.?found|404|410|gone|deleted|archived|invalid/.test(w)) return new ConnectorError("not_found", `${res.name} can't be found in ${c.name} any more`);
  if (/permission|forbidden|403|denied|access|not_in_channel|missing_scope|insufficient/.test(w)) return new ConnectorError("no_permission", `${c.name} may not read ${res.name}`);
  return new ConnectorError("failed", `${c.name}'s ${LOOKUPS[c.service]?.what ?? "resource"} couldn't be read`);
}
const outOfScope = () => new ConnectorError("scope", "The answer held something outside the approved resource, so the whole result was withheld");

// --- the resource, found by name in the account's own lists (names and ids only) ---

const norm = (s) => String(s ?? "").trim().toLowerCase();
const FOUND_MAX = 20; // of several with one name, how many can be picked from
const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
function oneOf(c, hits, asked) {
  const L = LOOKUPS[c.service];
  return hits.length === 1 ? { resource: hits[0] }
    : hits.length ? { error: "ambiguous", found: hits.slice(0, FOUND_MAX), why: `${hits.length} ${L.what}s in ${c.name} match "${label(asked, 60)}": ask for a narrower request (${c.service === "slack" ? "a conversation with a name of its own" : "its id"})` }
      : { error: "not_found", why: `${c.name} has no ${L.what} "${label(asked, 60)}" it can read` };
}
// { resource: { id, name } } or { error: not_found | ambiguous, why }; throws RunError, GhError or ConnectorError.
export async function findResource(c, asked, t) {
  const raw = String(asked ?? "").trim();
  if (c.service === "github") {
    const name = raw.replace(/^https:\/\/github\.com\//, "").replace(/\/+$/, "");
    if (!REPO.test(name)) return { error: "not_found", why: `Name the repository as owner/name (for example acme/store): "${label(asked, 60)}" isn't one` };
    const s = await github.session(c.via.login, "lookup");
    try {
      await same(c, ghWho(await s.api("user")));
      let d;
      try { d = await s.api(`repos/${name}`); }
      catch (e) { if (e instanceof GhError && (e.kind === "not_found" || e.kind === "no_permission")) return oneOf(c, [], name); throw e; }
      if (!/^[1-9][0-9]{0,14}$/.test(String(d?.id ?? "")) || !REPO.test(String(d?.full_name ?? ""))) throw new ConnectorError("failed", "GitHub's answer about the repository wasn't in the expected shape");
      return { resource: { id: String(d.id), name: d.full_name } };
    } finally { t.calls += s.calls(); }
  }
  const a = acct(c);
  if (c.service === "slack") {
    // Refused when the agent asks too (checkAsk): a request file written by hand gets no further. Nothing is asked of Slack.
    if (slackId(raw)) return { error: "usage", why: SLACK_ID_WHY };
    const want = norm(raw).replace(/^#/, "");
    if (!want) return oneOf(c, [], raw);
    let after = null, hits = [];
    for (let i = 0; i < FIND_RUNS; i++) {
      const b = await slack.browse(a, { query: want, after });
      took(t, b);
      await same(c, b.me);
      if (b.missed?.what === "channels") throw new ConnectorError(b.missed.why, b.missed.why === "no_permission" ? "Slack refused the search (missing permission)" : "Slack couldn't search its channels just now: ask again in a few minutes");
      // The workspace's address (for the messages' links) comes from the channels' own links, when the search gave them.
      hits = b.channels.filter((x) => norm(x.name) === want && !x.archived).map((x) => ({ id: x.id, name: `#${x.name}`, ...(b.origin ? { origin: b.origin } : {}) }));
      if (hits.length || !b.cursors.ch) break;
      after = { ch: b.cursors.ch };
    }
    return oneOf(c, hits, raw);
  }
  const want = norm(raw);
  let hits = [];
  if (c.service === "googlecalendar") {
    let after = null;
    for (let i = 0; i < FIND_RUNS; i++) {
      const b = await calendar.browse(a, { after });
      took(t, b);
      await same(c, b.me);
      hits = b.calendars.filter((x) => (want === "primary" ? x.primary : norm(x.id) === want || norm(x.name) === want)).map((x) => ({ id: x.id, name: x.name }));
      if (hits.length || !b.next) break;
      after = b.next;
    }
    return oneOf(c, hits, raw);
  }
  let from = 0;
  for (let i = 0; i < FIND_RUNS; i++) {
    const b = await gmail.browse(a, { expect: c.identity, from });
    took(t, b);
    await same(c, b.me);
    hits = b.labels.filter((x) => norm(x.id) === want || norm(x.name) === want).map((x) => ({ id: x.id, name: x.name }));
    if (hits.length || b.next == null) break;
    from = b.next;
  }
  return oneOf(c, hits, raw);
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
  if (service === "gmail") {
    // t: Gmail's page token the page started from (null: the first page); k: how many of its labelled messages were returned.
    const tOk = o.t == null || (typeof o.t === "string" && o.t.length > 0 && o.t.length <= 400 && /^[\x21-\x7e]+$/.test(o.t));
    const k = o.k ?? 0;
    return tOk && Number.isInteger(k) && k >= 0 && k <= 1000 && (o.t != null || k > 0) ? { t: o.t ?? null, k } : null;
  }
  return Number.isInteger(o.skip) && o.skip > 0 && o.skip <= 400 ? { skip: o.skip } : null;
}
const clean = (s, max) => { const v = String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim(); return v.length > max ? `${v.slice(0, max - 1)}…` : v; };
function iso(ms) {
  const d = new Date(ms), m = -d.getTimezoneOffset(), sg = m >= 0 ? "+" : "-", a = Math.abs(m), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${sg}${p(Math.floor(a / 60))}:${p(a % 60)}`;
}

// Slack: one page of slack_read_channel (the conversation's newest messages before `latest`), people's messages only.
async function readSlack(c, res, n, page, t) {
  const got = await slack.recent(acct(c), { channel: res.id, limit: Math.min(100, n * 2 + 5), latest: page?.latest ?? null });
  took(t, got);
  await same(c, got.me);
  if (got.error) throw resourceRefused(got.error, c, res);
  if (got.messages.some((m) => m.channel !== res.id)) throw outOfScope();
  const keep = got.messages.filter((m) => m.user && !m.bot && !m.thread).sort((a, b) => Number(b.ts) - Number(a.ts));
  const origin = [c.identity?.origin, res.origin].find((o) => /^https:\/\/[a-z0-9-]+\.slack\.com$/.test(String(o ?? ""))) ?? null;
  const items = keep.slice(0, n).map((m) => ({ author: label(m.author ?? m.user, 80), at: iso(Number(m.ts) * 1000), excerpt: clean(m.text, 500),
    ...(origin ? { url: `${origin}/archives/${res.id}/p${m.ts.replace(".", "")}` } : {}), _ts: m.ts }));
  return { items, more: keep.length > n || got.more, nextOf: (kept) => (kept.length ? { latest: kept[kept.length - 1]._ts } : null) };
}

// GitHub: GET user (the same login), then the repository's open pull requests, newest first, LOOKUP_GH_PAGES pages at most.
async function readGithub(c, res, n, page, t) {
  const s = await github.session(c.via.login, "lookup");
  const list = [];
  let truncated = false;
  try {
    await same(c, ghWho(await s.api("user")));
    for (let p = 1; p <= LOOKUP_GH_PAGES; p++) {
      const d = await s.api(`repos/${res.name}/pulls?state=open&sort=created&direction=desc&per_page=100&page=${p}`);
      if (!Array.isArray(d)) throw new ConnectorError("failed", "GitHub's answer wasn't a list of pull requests");
      list.push(...d);
      if (d.length < 100) break;
      if (p === LOOKUP_GH_PAGES) truncated = true;
    }
  } finally { t.calls += s.calls(); }
  // Every pull request must be the approved repository's, by its id (a name can be reused).
  if (list.some((p) => String(p?.base?.repo?.id ?? "") !== res.id)) throw outOfScope();
  const me = c.identity.user;
  const opened = (p) => { const x = Date.parse(p?.created_at ?? ""); return Number.isNaN(x) ? 0 : x; };
  const waiting = list.filter((p) => Number.isInteger(p?.number) && p.state === "open" && Array.isArray(p.requested_reviewers) && p.requested_reviewers.some((u) => String(u?.id ?? "") === me))
    .sort((a, b) => opened(b) - opened(a) || b.number - a.number);
  const skip = page?.skip ?? 0;
  const items = waiting.slice(skip, skip + n).map((p) => ({ repository: res.name, number: p.number, title: clean(p.title, 200), author: clean(p.user?.login, 40), state: "open, waiting for your review",
    url: `https://github.com/${res.name}/pull/${p.number}` }));
  return { items, more: waiting.length > skip + n || truncated, nextOf: (kept) => ({ skip: skip + kept.length }) };
}

// Google Calendar: one read run of list_events over the range, most recently changed first.
const zoneOk = (z) => { if (typeof z !== "string" || !z || z.length > 64) return false; try { new Intl.DateTimeFormat("en-GB", { timeZone: z }); return true; } catch { return false; } };
function whenText(e, zone) {
  if (e.allDay) return `${e.start}, all day`;
  const s = Date.parse(e.start ?? ""), u = Date.parse(e.end ?? "");
  if (Number.isNaN(s)) return "";
  const fmt = (ms) => Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "longOffset" })
    .formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const p = fmt(s), q = Number.isNaN(u) ? null : fmt(u);
  return `${p.weekday} ${p.day} ${p.month} ${p.year} ${p.hour}:${p.minute}${q ? `–${q.hour}:${q.minute}` : ""} ${zone} (UTC${p.timeZoneName === "GMT" ? "+00:00" : p.timeZoneName.replace(/^GMT/, "")})`;
}
async function readCalendar(c, res, n, page, t, r) {
  const from = dayStart(r.from), to = dayStart(r.to);
  if (from == null || to == null) throw new ConnectorError("usage", "The request's dates don't read");
  const got = await calendar.watch(acct(c), { calendars: [res.id], from: iso(from), to: iso(to + 864e5) }, { op: "lookup" });
  took(t, got);
  await same(c, got.me);
  if (Object.keys(got.calendars).some((k) => k !== res.id) || got.events.some((e) => e.calendar !== res.id)) throw outOfScope();
  const info = got.calendars[res.id] ?? {};
  if (info.error) throw resourceRefused(info.error, c, res);
  const sorted = [...got.events].sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0) || a.id.localeCompare(b.id));
  const skip = page?.skip ?? 0;
  const items = sorted.slice(skip, skip + n).map((e) => {
    const z = [e.timeZone, info.timeZone].find(zoneOk) ?? "UTC";
    return { title: clean(e.title, 120) || "(no title)", status: e.status === "tentative" ? "tentative" : "confirmed", when: whenText(e, z), timeZone: z, calendar: clean(res.name, 80),
      changed: e.updated ? iso(e.updated) : null, ...(e.link ? { url: e.link } : {}) };
  });
  return { items, more: sorted.length > skip + n || info.truncated === true, nextOf: (kept) => ({ skip: skip + kept.length }) };
}

// Gmail: run 1 lists one page of the label's latest threads (ids, dates and labels); Herdr picks the newest messages that
// carry the label itself (a thread's other messages stay out); run 2 opens only those (sender, subject, snippet).
async function readGmail(c, res, n, page, t) {
  const query = gmail.gmailQuery(res.id, res.name);
  if (!query) throw new ConnectorError("not_found", `Gmail's search can't name the label ${res.name}`);
  const k = page?.k ?? 0, expect = c.identity;
  const list = await gmail.recent(acct(c), { label: { id: res.id, name: res.name, query }, pageSize: Math.min(50, k + n), pageToken: page?.t ?? null, expect });
  took(t, list);
  await same(c, list.me);
  if (list.error) throw resourceRefused(list.error, c, res);
  const labelled = list.messages.filter((m) => m.labelIds.includes(res.id)).sort((a, b) => (b.minute ?? 0) - (a.minute ?? 0) || a.id.localeCompare(b.id));
  const pick = labelled.slice(k, k + n);
  const items = [];
  if (pick.length) {
    const got = await gmail.open(acct(c), { ids: pick.map((m) => m.id), expect }, { op: "lookup" });
    took(t, got);
    await same(c, got.me);
    pick.forEach((m, i) => {
      const o = got.messages.find((x) => x.id === m.id);
      if (!o || !o.found || o.error) return; // gone meanwhile, or not opened: left out
      // Judged again on its own labels as get_message gave them: a message without the label withholds the whole result.
      if (o.labelIds.length && !o.labelIds.includes(res.id)) throw outOfScope();
      const ms = o.ms ?? (m.minute != null ? m.minute * 60e3 : null);
      items.push({ from: clean(o.senderName && o.sender ? `${o.senderName} <${o.sender}>` : o.sender ?? o.senderName, 120) || "unknown sender", subject: clean(o.subject, 160) || "(no subject)",
        at: ms ? iso(ms) : null, excerpt: clean(o.snippet, 160), url: `https://mail.google.com/mail/u/${encodeURIComponent(c.identity.user)}/#all/${m.id}`, _i: k + i });
    });
    if (got.messages.some((x) => !pick.some((m) => m.id === x.id))) throw outOfScope();
  }
  const more = labelled.length > k + n || Boolean(list.next);
  return { items, more, nextOf: (kept) => {
    const upTo = kept.length ? kept[kept.length - 1]._i + 1 : k + pick.length;
    return labelled.length > upTo ? { t: page?.t ?? null, k: upTo } : list.next ? { t: list.next, k: 0 } : null;
  } };
}

// The read, within its bounds: at most `limit` items and LOOKUP_BYTES of JSON; a page that stops short says more exists.
export async function readOnce(c, r, res, limit, t) {
  const page = r.page ? unpackPage(r.page, r.service, res.id) : null;
  if (r.page && !page) throw new ConnectorError("usage", "--page belongs to another resource or service: nothing was read");
  const n = Math.max(1, Math.min(LOOKUP_MAX, limit));
  const got = r.service === "slack" ? await readSlack(c, res, n, page, t) : r.service === "github" ? await readGithub(c, res, n, page, t)
    : r.service === "googlecalendar" ? await readCalendar(c, res, n, page, t, r) : await readGmail(c, res, n, page, t);
  let items = got.items.slice(0, n), more = got.more || got.items.length > n;
  const shape = (list, m) => ({ status: "ok", account: c.name, service: LOOKUPS[r.service].arg, resource: res.name, more: m, items: list.map(({ _ts, _i, ...rest }) => rest) });
  while (items.length && Buffer.byteLength(JSON.stringify(shape(items, true))) > LOOKUP_BYTES - 1024) { items = items.slice(0, -1); more = true; }
  const nx = more ? got.nextOf(items) : null;
  return { ...shape(items, more), ...(nx ? { next: packPage({ s: r.service, r: res.id, ...nx }) } : {}) };
}

// --- preview: the account the person picked, and the resource it holds by that name ---
export async function preview({ ws, request, connection, resource = null, root = undefined, who = null, fetchFn, now = Date.now() }) {
  if (!plainWs(ws) || !requestId(request) || !connId(connection)) throw new ConnectorError("usage", "preview needs --ws, --request rq-… and --connection c-…");
  const r0 = readRequests(ws).requests.find((x) => x.id === request);
  if (!r0) return { ok: false, outcome: "gone", error: "That request isn't waiting any more" };
  const r = { ...r0, ...(who ? { who: label(who, 60) } : {}) };
  if (r.state !== "pending") return { ok: false, outcome: "answered", error: "That request was already answered" };
  if (now >= r.expiresAt) return { ok: false, outcome: "expired", error: "That request expired" };
  if (!alive(r.pid, r.pidStart)) { await change(ws, r.id, (x) => (x.state === "pending" ? ended(x, "closed", now) : null)); note(r, { decision: "closed", outcome: "none", results: 0 }); return { ok: false, outcome: "closed", error: "The agent that asked isn't waiting any more" }; }
  const tie = bound(r, root === undefined ? undefined : pidOf(root));
  if (!tie.ok) return refuseBound(ws, r, tie.why, now);
  const got = connectionFor(r, connection);
  // One of those already found, while the account and what's asked are as they were then. Anything else changes nothing.
  if (resource !== null) {
    const hit = r.connection === connection && !got.error && r.print === printOf(got.c) ? (Array.isArray(r.found) ? r.found : []).find((x) => x?.id === resource) : null;
    return hit ? pinResource(ws, r, connection, { ...got.c, ws }, { resource: hit, found: r.found }, tally()) : { ok: false, outcome: "changed", error: "That isn't one of those that were found" };
  }
  const pick = (x) => (x.state === "pending" ? { ...x, ...(r.who ? { who: r.who } : {}), connection, account: got.c?.name ?? null, resource: null, resolveError: null, resolveKind: null, found: null, finding: `${process.pid}@${startOf(process.pid)}` } : null);
  if (got.error) { await change(ws, r.id, (x) => (x.state === "pending" ? { ...x, connection: null, resource: null, resolveError: got.why, resolveKind: got.error, found: null } : null)); return { ok: false, outcome: got.error, error: got.why }; }
  const c = { ...got.c, ws };
  // The usage record first: names are asked of the provider only once it's written.
  if (!note({ ...r, connection, account: c.name }, { decision: "waiting", outcome: "none", ...useOf(r.nameUse), results: 0 })) {
    await change(ws, r.id, (x) => (x.state === "pending" ? ended(x, "refused", now, "Herdr couldn't write the usage record, so nothing was asked of the provider") : null));
    return { ok: false, outcome: "usage", error: "Herdr couldn't write the usage record (~/.herdr/connectors/<workspace>/usage.jsonl): the request was refused and nothing was read" };
  }
  await change(ws, r.id, pick);
  // An account held by its plan's usage limit or a rate limit isn't asked anything until the hold ends.
  const hold = holdFor(readHolds(), ws, c.id, now, c.via);
  if (hold) {
    const why = holdWords(hold, c.name, viaLabel(c.via));
    await change(ws, r.id, (x) => (x.state === "pending" && x.connection === connection ? { ...x, resolveError: why, resolveKind: hold.kind } : null));
    return { ok: false, outcome: hold.kind, error: why };
  }
  const t = tally();
  let res;
  try { res = await findResource(c, r.in, t); }
  catch (e) {
    if (e instanceof RunError) took(t, e);
    await noteTrouble(c, e);
    const why = refusalOf(e, c);
    const { after } = await change(ws, r.id, (x) => (x.state === "pending" && x.connection === connection ? { ...x, resolveError: why, resolveKind: "failed", nameUse: plusNames(x.nameUse, t) } : null));
    note({ ...r, connection, account: c.name }, { decision: "waiting", outcome: "none", ...useOf(after?.nameUse ?? plusNames(r.nameUse, t)) });
    return { ok: false, outcome: e.kind ?? "failed", error: why };
  }
  return pinResource(ws, r, connection, c, res, t);
}
// The resource found (or why not), the request pinned to it and to the connection as it is now (its print).
async function pinResource(ws, r, connection, c, res, t) {
  // The resource was found for this very ask, so the file must still say it when the result is written back.
  const want = res.resource ? JSON.stringify(shownOf({ ...r, connection, resource: res.resource })) : null;
  const { after } = await change(ws, r.id, (x) => (x.state === "pending" && x.connection === connection && (!want || JSON.stringify(shownOf({ ...x, resource: res.resource })) === want)
    ? { ...x, resource: res.resource ?? null, resolveError: res.error ? res.why : null, resolveKind: res.error ?? null, found: res.found ?? null, nameUse: plusNames(x.nameUse, t), print: printOf(c) } : null));
  note({ ...r, connection, account: c.name, ...(res.resource ? { resource: res.resource } : {}) }, { decision: "waiting", outcome: "none", ...useOf(after?.nameUse ?? plusNames(r.nameUse, t)) });
  if (after?.connection !== connection || (want && JSON.stringify(shownOf(after)) !== want)) return { ok: false, outcome: "answered", error: "That request changed meanwhile" };
  return res.error ? { ok: false, outcome: res.error, error: res.why } : { ok: true, resource: { name: res.resource.name } };
}

// --- answer ---
// Who gave it, as it's kept with the request: the Mac, or a press on a phone (its id, and the press's number).
function byOf(by) {
  if (by === null) return { by: "mac", act: null };
  const m = /^([A-Za-z0-9]{1,40})-([0-9a-f]{16})$/.exec(String(by));
  if (!m) throw new ConnectorError("usage", "--by names a phone and its press");
  return { by: m[1], act: m[2] };
}
export async function answer({ ws, request, decision, limit = null, shown = null, by = null, until = null, root = undefined, who = null, fetchFn, now = Date.now() }) {
  const answeredBy = byOf(by);
  // A press on a phone counts only for so long: whoever made it may have been told by then that it never did.
  const late = () => until !== null && !(Date.now() < Number(until));
  if (!plainWs(ws) || !requestId(request) || !["allow", "deny", "dismiss", "narrow"].includes(decision)) throw new ConnectorError("usage", "answer needs --ws, --request rq-… and --decision allow|deny|dismiss|narrow");
  if (decision !== "allow") {
    const state = decision === "deny" ? "denied" : decision === "dismiss" ? "dismissed" : "refused";
    // Slack's conversations are named, never asked for by id.
    const whyOf = (x) => (decision === "narrow" ? `The person asks for a narrower request: name the resource exactly${x.service === "slack" ? "" : " (its id)"}` : null);
    const { before, after } = await change(ws, request, (x) => (x.state === "pending" && !late() ? ended({ ...x, ...(who ? { who: label(who, 60) } : {}), answeredBy }, state, now, whyOf(x)) : null));
    const why = before ? whyOf(before) : null;
    if (!before) return { ok: false, outcome: "gone", error: "That request isn't waiting any more" };
    if (before.state !== "pending") return { ok: false, outcome: "answered", error: "That request was already answered" };
    if (after.state === "pending") return { ok: false, outcome: "late", error: "That answer came too late" };
    note(after, { decision: state, outcome: "none", ...useOf(after.nameUse), results: 0, ...(why ? { why } : {}) });
    return { ok: true, state };
  }
  const r0 = readRequests(ws).requests.find((x) => x.id === request);
  if (!r0) return { ok: false, outcome: "gone", error: "That request isn't waiting any more" };
  const n = limit == null ? r0.limit : Number(limit);
  if (!Number.isInteger(n) || n < 1 || n > r0.limit) return { ok: false, outcome: "usage", error: `The limit can only go down from ${r0.limit}` };
  const live = alive(r0.pid, r0.pidStart);
  if (r0.state === "pending" && live) { const tie = bound(r0, root === undefined ? undefined : pidOf(root)); if (!tie.ok) return refuseBound(ws, r0, tie.why, now); }
  // The one claim: pending -> reading, under the lock. A second answer (another window) finds it taken.
  const { before, after: r } = await change(ws, request, (x) => {
    if (x.state !== "pending" || late()) return null;
    if (now >= x.expiresAt) return ended(x, "expired", now);
    if (!live) return ended(x, "closed", now);
    if (!x.connection || !x.resource || x.resolveError) return null;
    // Whether it still waits, and where, was looked at before this: it has to be the same process that asks.
    if (x.pid !== r0.pid || x.pidStart !== r0.pidStart || x.terminal !== r0.terminal) return ended(x, "refused", now, "The request changed after it was shown to you: nothing was read");
    // Only what the prompt rendered is read, as it sent it back with this answer (the request file can't vouch for itself).
    if (typeof shown !== "string") return ended(x, "refused", now, "The prompt didn't say what it showed: nothing was read");
    if (shown !== JSON.stringify(shownOf(x))) return ended(x, "refused", now, "The request changed after it was shown to you: nothing was read");
    return { ...x, ...(who ? { who: label(who, 60) } : {}), state: "reading", approvedLimit: n, answeredAt: now, answeredBy };
  });
  if (!before || before.state !== "pending") return { ok: false, outcome: "answered", error: "That request was already answered" };
  if (ENDED.includes(r.state)) { note(r, { decision: r.state, outcome: "none", results: 0 }); return { ok: false, outcome: r.state, error: r.why ?? END_WORDS[r.state] }; }
  if (r.state !== "reading") return { ok: false, outcome: "usage", error: "Pick an account that has the resource first" };
  const t = tally();
  const fail = async (state, why, usage = true) => {
    await change(ws, request, (x) => (x.state === "reading" ? ended(x, state, Date.now(), why) : null));
    if (usage) note(r, { decision: "allowed", outcome: state === "closed" ? "none" : "failed", ...useOf(r.nameUse, t), results: 0, why: label(why, 160) });
    return { ok: false, outcome: state, error: why, runs: t.runs };
  };
  // Recorded before the provider is contacted; a record that can't be written stops it here.
  try { appendUsage(ws, { ...usageBase(r), decision: "allowed", outcome: "reading", limit: n, ...useOf(r.nameUse), results: 0 }); }
  catch { return fail("failed", "Herdr couldn't write the usage record, so nothing was read", false); }
  // The account as it was previewed, still: else nothing is read (another account never stands in).
  const got = connectionFor(r, r.connection);
  if (got.error || printOf(got.c) !== r.print) return fail("failed", got.why ?? "The account changed after it was picked: nothing was read");
  const c = { ...got.c, ws };
  const hold = holdFor(readHolds(), ws, c.id, Date.now(), c.via);
  if (hold) return fail("failed", `${holdWords(hold, c.name, viaLabel(c.via))} Nothing was read`);
  let out;
  try { out = await readOnce(c, r, r.resource, n, t); }
  catch (e) { if (e instanceof RunError) took(t, e); await noteTrouble(c, e); return fail("failed", refusalOf(e, c)); }
  // Dropped if the account changed during the read, or nobody waits for it any more (never another terminal).
  const now2 = readConnections(ws).connections.find((x) => x.id === r.connection);
  if (!now2 || printOf(now2) !== r.print) return fail("failed", "The account was disconnected, replaced or edited during the read: the result was dropped");
  if (!alive(r.pid, r.pidStart)) return fail("closed", "The agent that asked went away before the result was ready: nothing was delivered");
  writeResult(ws, request, { id: request, ...out });
  try { appendUsage(ws, { ...usageBase(r), decision: "allowed", outcome: out.more ? "partial" : "ok", limit: n, ...useOf(r.nameUse, t), results: out.items.length, more: out.more }); }
  catch { dropResult(ws, request); return fail("failed", "Herdr couldn't complete the usage record, so the result was withheld", false); }
  await change(ws, request, (x) => (x.state === "reading" ? { ...ended(x, "done", Date.now()), results: out.items.length, more: out.more } : null));
  // The requester may have gone between the check above and now: nobody would collect the result, so it isn't left on disk.
  if (!alive(r.pid, r.pidStart)) dropResult(ws, request);
  return { ok: true, state: "done", results: out.items.length, more: out.more, runs: t.runs, calls: t.calls };
}
