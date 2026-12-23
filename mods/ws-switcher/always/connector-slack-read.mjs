#!/usr/bin/env node
// An always-on agent's Slack source on a connected account (Workspace settings > Connectors), version 1. Read-only:
// read runs on the account's Claude account (connectors/slack.js watch: Haiku, allowed only slack_read_user_profile,
// slack_read_channel and slack_read_thread by exact name; every other tool refused), several at once for many conversations
// (alwaysfacts.js slackRuns); never a tool that writes.
//
//   node connector-slack-read.mjs ./src-<id>.json     (stdin: the version 1 input)
//
// The config (Herdr writes it beside the agent's report, 0600; approval pins it, so a changed selection, account, model
// or tool list needs approving again). No token in it:
//   { "version": 2, "connector": { "ws": "<workspace>", "agent": "<agent id>", "source": "<source id>", "connection": "c-…",
//     "via": { "kind": "claude", "account": "<Settings > Accounts id>" }, "team": "<workspace name, lowercase>",
//     "user": "U…", "access": "haiku:<the read tools>" }, "origin": "https://<name>.slack.com",
//     "channels": { "D…": "Avery", "C…": "general" }, "kinds": { "D…": "dm" }, "people": { "U…": "Avery" }, "me": "U…", "lookbackDays": 1 }
// `channels` are the conversations it reads, any mix of DMs, group DMs and channels; `kinds` says which aren't plain channels
// ("dm", "group", "private"; none in a config from before it was kept). `people` are whose messages count in the channels
// (none: everyone's); in a DM or a group DM everyone's do.
//
// Before anything is read: this exact config is the one approved for that source in the workspace's agents.json (an
// agent running this by hand on a config of its own reads nothing); the connection is still in that workspace,
// connected, reached through the same Claude account, with the same verified identity; the approved model and tools are
// still Herdr's read list; no hold (a plan limit on that Claude account, a rate limit) is on it. In the run itself, the
// profile must name the same person and workspace, and every message must come from a selected conversation, with
// Slack's ids: anything else rejects the whole page, and the position stays.
//
// The cursor: "c4:<G>:<known>:<behind>:<threads>[:<notes>]". G is the newest Slack ts read, in microseconds, base 36. known: the
// conversations it's about, three characters of each id's hash, so one added to the read later is told apart. behind: those
// not read up to G, each with a position of its own, "<channel>_<P>[_<E>]" joined by "," (read up to P; E: only what came
// before E is asked for now). threads: the newest THREADS_MAX messages of the last FOLLOW_DAYS whose thread it follows,
// "<channel>_<ts µs base 36>" joined by ",", with "_o" after one that may have replies not handed yet: those are kept first;
// with "_x" after one that has no reply and isn't from someone followed, an app's say: a followed person may still answer it,
// so it's followed too, and dropped first. notes: what's to know of some of them, "<what>.<their three characters each>" joined
// by ",", or "<what>.*<those of the known it isn't about>". what: "<day base 36>", some later replies of theirs won't be found,
// which matters until that day; "2<P>", they couldn't be read last time, and are read up to P; "0<P>", the same, but their first
// read is still to come, from P on; "1<P>", so is that of these, which can be read. (Those two aren't among the known.) Two conversations with
// the same three characters are never in the last three: they go in behind, by their ids. Earlier builds' read on:
// "c3:<G>:<behind>[:<threads>]", "c2:<G>[:<threads>]" and "c1:<G>" (they don't say which conversations they're about: a DM or a
// group DM couldn't be one).
// A conversation the cursor isn't about (every one, with no cursor) is read from its start, lookbackDays before the source was
// approved with it, however late its first read comes or often it has to try, also when the source is approved again before
// that; that's all the start is for. The others go on
// from their position (a margin back, seen items are never handed twice), however long ago that is, up to REACH_DAYS: what's
// older by then isn't read, and the page says from when to when (`skipped`). With them come the replies since then in the
// threads the channel read shows and in the ones the cursor follows, for FOLLOW_DAYS after the message they're on. A first read, and one that goes on after a longer break, looks once at what was
// written in the FOLLOW_DAYS before it starts (connectors/slack.js older), so replies to those messages come too; the messages
// themselves are never handed. When that look fails it's tried again at once (exit 18); failing again, the read goes on
// without it, and says so for as long as such a reply can still come. All of it moves with the position: saved only with the page.
//
// A page is filled with what came after the positions, oldest first; the margin's messages get the room left, so they
// never keep a busy conversation from moving on. Slack answers newest first and a run reads WATCH_PAGES pages of a
// conversation, so when there's more, what's missing is its oldest part: nothing of it is handed yet, and the next page
// asks for what came before the oldest message seen (E), until that part is whole; then it goes on upwards from there.
// A conversation that can't be read (gone, left, archived, no permission) is a coverage gap: the page lists it in `gaps`,
// its own position stays where it was, and the others move on. From then on each read only asks whether it can be read again,
// and the page after that reads it from its position. So is one with nothing to go by in its answer
// ("incomplete_answer"), which is read again. The words and the person handed over are Slack's own (connectors/slack.js); a
// message that can't be matched with Slack's answer is a gap of its own, and the rest of its conversation is handed over.
//
// A read that runs out of time, or finds more than a run can hold, would do so again next check, with more to copy. So it
// says that the next one asks for less (exit 18), which goes on at once: a quarter of that stretch of time after the
// position (E, for every conversation). The stretch doubles after each one read to its end,
// and is dropped once it covers all that's left, the usual time between two checks when nothing else waits; a length that
// ran out of time once the stretch had grown again waits a few reads before it's tried again. Replies are
// read up to now all the same, unless the shorter read ran out of time too: then only up to the stretch's end, and the
// threads that may have later ones are kept ("_o") until those are read. When even the shortest stretch runs out of time the
// read fails (exit 19), and says that it's a matter of time. One there's no room for is a gap
// ("too_many_threads"). So is any other that newer ones push out of the THREADS_MAX followed, a message nobody has
// answered yet included, whoever wrote it, since a later reply to it won't come ("only_newest_20_followed"). Setup and the
// approval card say so (ws-always/main.js SLACK_THREADS).
//
// Exit codes (stderr: one short reason, never a message or a run's output): 2 usage or a config outside the folder,
// 3 a config that doesn't read, 4 this config isn't the approved one, 5 the account isn't the connected one any more
// (removed, another workspace or person), 8 rate limited, 9 the read was refused or its answer rejected, 12 the Claude
// account reached its plan's usage limit, 13 the account needs attention (its Claude account signed out, its connector
// not authorized), 14 the approved model or read tools aren't Herdr's read list any more, 15 its reads wait on a hold,
// 16 Claude Code isn't installed, 17 the connector's tools differ from Herdr's read list (a read tool it names isn't
// offered: renamed or removed; nothing is read until the list names the real ones), 18 there was more to read than fits in one
// run's time (nothing is handed over, and the next read asks for less), or the look at older messages failed: asked again at
// once ("again" in the input), 19 Slack's connector took too long for as little as can be asked.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { watch, older } from "../connectors/slack.js";
import { RunError, CHECK_MS, addUse, shareUse } from "../connectors/claude.js";
import { readConnections, holdReads, liftHold, markAttention, markConnected, readHolds, appendUsage, recordMeasured, readStretch, writeStretch } from "../connectors/store.js";
import { runRefusal } from "../connectors/cli.js";
import { identityMatches, holdFor, accessOf, identityLabel, mismatchWords } from "../connfacts.js";
import { parseAgentsFile, agentsPath, sourceIdentity, CURSOR_MAX, TALK_KINDS, isChannel, talkWords, slackRuns } from "../alwaysfacts.js";

const TEXT_MAX = 500;
const MARGIN_S = 120;
const THREADS_MAX = 20;
// How far back a read goes on from its position, and how long after a message replies to it are looked for.
const REACH_DAYS = 14, FOLLOW_DAYS = 7, DAY_US = 86400e6;
// How many positions the cursor's notes keep apart, for each kind.
const NOTES_MAX = 6;
const STRETCH_MIN_S = 60, STRETCH_HOLD = 5, LONG_US = 3 * 3600e6;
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
if (cfg.kinds != null && (!isObj(cfg.kinds) || !Object.entries(cfg.kinds).every(([k, v]) => Object.hasOwn(channels, k) && TALK_KINDS.includes(v)))) fail(3, "the config's kinds aren't those of its conversations");
const talk = { channels, kinds: cfg.kinds ?? null };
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
const usage = { started: Date.now(), runs: 0, tools: 0, handed: null, run: null, looked: false };
process.on("exit", (code) => {
  try { appendUsage(cn.ws, { kind: "scheduled", at: usage.started, ws: cn.ws, agent: cn.agent, source: cn.source, connection: cn.connection, service: "slack", calls: usage.tools,
    runs: usage.runs, ...(usage.run ? { run: usage.run } : {}), results: usage.handed ?? 0, outcome: code === 0 ? (usage.handed ? "ok" : "quiet") : "stopped", code }); } catch { /* the check's own result stands */ }
  // What one read run used, for Setup's estimate, as the runs reported it (quiet and with new data apart; not a first read's).
  try { if (code === 0 && usage.run && usage.runs && !usage.looked) recordMeasured({ service: "slack", kind: usage.handed ? "data" : "quiet", run: shareUse(usage.run, usage.runs), at: usage.started }); } catch { /* an estimate, not the check */ }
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
const ago = (days) => Math.floor((nowMs - days * 86400e3) / 1000) * 1e6;
const start = Math.floor((Math.min(nowMs, Number(src.approval.at) || nowMs) - lookbackDays * 86400e3) / 1000) * 1e6, reach = ago(REACH_DAYS);
const THREADS = "(?<threads>(?:[CGD][A-Z0-9]{6,20}_[0-9a-z]{1,12}(?:_[ox])?,?){0,20})", BEHIND = "(?<behind>(?:[CGD][A-Z0-9]{6,20}_[0-9a-z]{1,12}(?:_[0-9a-z]{1,12})?,?){0,40})";
const asked = String(input.cursor ?? "");
const m0 = [`^c4:(?<g>[0-9a-z]{1,12}):(?<known>(?:[\\w-]{3}){0,200}):${BEHIND}:${THREADS}(?::(?<notes>(?:[0-9a-z]{1,12}\\.\\*?(?:[\\w-]{3}){0,200},?)+))?$`, `^c3:(?<g>[0-9a-z]{1,12}):${BEHIND}(?::${THREADS})?$`, `^c[12]:(?<g>[0-9a-z]{1,12})(?::${THREADS})?$`]
  .map((re) => new RegExp(re).exec(asked)?.groups).find(Boolean) ?? null;
const G = m0 ? parseInt(m0.g, 36) : null, baseline = G == null;
const markOf = (id) => crypto.createHash("sha256").update(id).digest("base64url").slice(0, 3), known = m0?.known != null ? new Set(m0.known.match(/.{3}/g)) : null;
const isNew = (id) => baseline || (known ? !known.has(markOf(id)) : !isChannel(talk, id)), ids = Object.keys(channels);
const notes = (m0?.notes ?? "").split(",").filter(Boolean).map((g) => {
  const [what, marks] = g.split("."), but = marks.startsWith("*"), of = new Set(marks.slice(but ? 1 : 0).match(/.{3}/g)), isP = what.length > 5;
  return { kind: isP ? what[0] : "day", at: parseInt(isP ? what.slice(1) : what, 36), has: (id) => (but ? !isNew(id) && !of.has(markOf(id)) : of.has(markOf(id))) };
});
const noteOf = (id, kinds) => notes.find((n) => kinds.includes(n.kind) && n.has(id)) ?? null;
// Those that couldn't be read last time: only whether they can be is asked, and nothing else goes by them.
const shut = new Set(ids.filter((id) => noteOf(id, isNew(id) ? ["0"] : ["2"])));
// Where each selected conversation is read up to (its start when it's a first read), and the end of the part being read now.
const at = new Map(ids.map((id) => [id, isNew(id) ? { P: Math.min(start, noteOf(id, ["0", "1"])?.at ?? start), E: null, first: true } : { P: noteOf(id, ["2"])?.at ?? G, E: null }]));
for (const x of (m0?.behind ?? "").split(",").filter(Boolean)) {
  const [id, p, e] = x.split("_"), P = parseInt(p, 36), E = e ? parseInt(e, 36) : null;
  if (at.has(id)) at.set(id, { P, E: E != null && E > P + 1 ? E : null });
}
const live = (() => { const l = [...at].filter(([id]) => !shut.has(id)); return l.length ? l : [...at]; })();
// A position from before the reach goes on from there (was: where it stood, which it keeps while its conversation can't be
// read). One that's only just past it, still catching up, is read from where it stands.
for (const x of at.values()) if (x.P < reach - DAY_US) Object.assign(x, { was: { P: x.P, E: x.E }, P: reach, E: x.E > reach + 1 ? x.E : null });
// After a read that ran out of time: only so much after each position is asked for. A reply is looked for up to now, unless
// such a shorter read ran out of time as well and every conversation stops earlier.
const nowUs = Math.floor(nowMs / 1000) * 1e6, stretch = readStretch(cn.ws, cn.agent, cn.source);
if (stretch) for (const [, x] of live) { const to = x.P + stretch.s * 1e6; if (to < Math.min(x.E ?? Infinity, nowUs)) x.E = to; }
const before = stretch?.r && live.every(([, x]) => x.E) ? Math.max(...live.map(([, x]) => x.E)) : null;
// The conversations some later replies of won't be found (a look that failed, or threads there was no room for while it couldn't
// be read), with the day that stops mattering: said until then, for a day at least, and kept while it's not read up to there.
const until = new Map(), lack = (id, u) => until.set(id, Math.max(until.get(id) ?? 0, Math.ceil(Math.max(u, nowUs + DAY_US) / DAY_US)));
for (const n of notes) if (n.kind === "day") for (const [id, x] of at) if (n.has(id) && n.at * DAY_US > x.P) until.set(id, Math.max(until.get(id) ?? 0, n.at));
// The threads the position follows: still selected, and a reply to their message can still come after the position. Once this
// read ends no reply looked for up to now is left; one that stops earlier leaves the marked ones as they were, and the first
// such read marks all of them.
const followsAt = (x) => x.us > at.get(x.channel).P - FOLLOW_DAYS * DAY_US;
const followed = (m0?.threads ?? "").split(",").filter(Boolean).map((x) => { const [channel, t, o] = x.split("_"); return { channel, us: parseInt(t, 36), owed: before != null && (stretch.r === 1 || o === "o"), other: o === "x" }; })
  .filter((x) => Object.hasOwn(channels, x.channel) && Number.isFinite(x.us) && followsAt(x));
// The lowest position. One that couldn't be read doesn't count: it would have every thread asked for replies from days ago, each check.
const lowest = (of) => Math.min(...live.map(([id, x]) => of(id, x)));
const after = lowest((id, x) => x.P), wasAt = new Map([...at].map(([id, x]) => [id, x.P]));
// A margin back, for replies too: what landed just before the last read finished, or while another of its runs was still
// reading, is read again (seen ones aren't handed twice). Not where a first read starts, nor where one goes on after a break.
const oldestOf = (id) => { const x = at.get(id); return x.first || x.was ? x.P : x.P - MARGIN_S * 1e6; };
const count = (x, ran) => { usage.run = addUse(usage.run, x.usage); usage.runs += x.runs ?? (ran ? 1 : 0); usage.tools += Number(x.calls) || 0; };
// Whose messages count: in a channel, only the followed people's (a DM or a group DM counts everyone in it); never an app's.
const counts = (m) => Boolean(m.user) && !m.bot && (!Object.keys(people).length || !isChannel(talk, m.channel) || Object.hasOwn(people, m.user) || m.user === me);
// What stops every read on the account alike, said (and held, where waiting helps); else its words.
async function stopFor(e) {
  const words = runRefusal(e, conn.name).error;
  if (e.kind === "signed-out" || e.kind === "not-authorized") { await markAttention(cn.ws, conn.id, conn.via, words).catch(() => {}); fail(13, words); }
  if (e.kind === "plan") { await holdReads({ kind: "plan", via: conn.via, until: e.until ?? null }).catch(() => {}); fail(12, words); }
  if (e.kind === "rate") { await holdReads({ kind: "rate", ws: cn.ws, connection: conn.id }).catch(() => {}); fail(8, words); }
  if (e.kind === "missing") fail(16, words);
  if (e.kind === "tool" && e.missing) fail(17, words);
  return words;
}
// A first read, and one that goes on after a longer break: what was written in the FOLLOW_DAYS before it starts, for the replies
// that come from its start on. It may take no more than its share of the time. Not for one that couldn't be read last time:
// nobody knows yet whether it can be, and one that never can would cost a look each check.
const starts = new Map([...at].filter(([id, x]) => (x.first || x.was) && !shut.has(id)).map(([id, x]) => [id, x.P])), looks = [...starts.keys()];
const unseen = new Set(), short = new Set(), dropped = new Set();
if (looks.length) {
  usage.looked = true;
  try {
    const old = await older(cn.via.account, looks.map((channel) => ({ channel, oldest: tsOf(starts.get(channel) - FOLLOW_DAYS * DAY_US), latest: tsOf(starts.get(channel) + 1) })), { deadline: usage.started + CHECK_MS * 0.4 });
    count(old, true);
    if (!identityMatches(old.me, conn.identity)) await otherAccount(old.me);
    // Those with a reply since their conversation's start (or that don't say when) are opened now, the newest THREADS_MAX: only
    // they can have one waiting.
    let n = 0;
    followed.push(...old.messages.map((m) => ({ channel: m.channel, us: us(m.ts), other: !m.replies && !counts(m), open: m.replies && (m.lastReply == null || m.lastReply > starts.get(m.channel) / 1e6 - 3600) })).filter((x) => x.us != null).sort((a, b) => b.us - a.us).map((x) => ({ ...x, owed: before != null && x.open, open: x.open && ++n <= THREADS_MAX })));
    for (const id of old.cut) dropped.add(id); // more than one answer holds: the oldest aren't followed
  } catch (e) {
    if (!(e instanceof RunError)) throw e;
    count(e, e.ran || e.usage);
    await stopFor(e);
    if (!input.again) fail(18, "what was written before its start couldn't be looked at: asked again at once");
    for (const id of looks) unseen.add(id);
  }
}
let got;
try {
  got = await watch(cn.via.account, { reads: [...at].map(([channel, x]) => (shut.has(channel) ? { channel, oldest: tsOf(nowUs - MARGIN_S * 1e6) } : { channel, oldest: tsOf(oldestOf(channel)), ...(x.E ? { latest: tsOf(x.E) } : {}) })),
    threadsAfter: tsOf(lowest(oldestOf)), threadsBefore: before ? tsOf(before) : null,
    // Those known to have a new reply first: a run opens so many.
    threads: followed.filter((x) => x.open !== false && !shut.has(x.channel)).sort((a, b) => Number(b.open ?? false) - Number(a.open ?? false)).map((x) => ({ channel: x.channel, ts: tsOf(x.us) })),
    // Shared out over more runs only when there may be a lot: a first read, after a break or a night, or after one that ran out of time.
    runs: slackRuns(at.size, Boolean(stretch) || looks.length > 0 || nowUs - after > LONG_US) }, { deadline: usage.started + CHECK_MS });
} catch (e) {
  if (e instanceof RunError) {
    count(e, e.ran || e.usage);
    const words = await stopFor(e);
    if (e.kind === "timeout" && e.ran) {
      const took = Math.max(...live.map(([, x]) => Math.min(x.E ?? Infinity, nowUs) - x.P)) / 1e6;
      // Twice in a row, or only once it had grown again: then half of it is as much as fits for now.
      const row = stretch && !stretch.n, half = Math.floor(took / 2);
      let less = !(row && stretch.r && took <= STRETCH_MIN_S);
      try { writeStretch(cn.ws, cn.agent, cn.source, { s: Math.max(STRETCH_MIN_S, Math.floor(half / 2)), r: row ? stretch.r || 1 : stretch?.r ?? 0, n: 0, m: stretch && !row ? Math.max(STRETCH_MIN_S, half) : 0 }); } catch { less = false; /* the next check asks for all of it again */ }
      if (less) fail(18, "there was more to read than one run's time holds: the next read asks for less");
    }
    fail(e.kind === "timeout" ? 19 : 9, words);
  }
  fail(9, "the read stopped on an error");
}
count(got, true);
// Who the run read as: the same person in the same workspace, else nothing of it is used.
async function otherAccount(who) {
  const why = mismatchWords(conn, who);
  await markAttention(cn.ws, conn.id, conn.via, why).catch(() => {});
  fail(5, `${why}: nothing was handed over`);
}
if (!identityMatches(got.me, conn.identity)) await otherAccount(got.me);
// Every message from a selected conversation, or the whole page is rejected (the position stays).
if (got.messages.some((m) => !Object.hasOwn(channels, m.channel))) fail(9, "the read's answer held a conversation that wasn't selected: the whole page was rejected");
if (got.errors.some((x) => !Object.hasOwn(channels, x.channel))) fail(9, "the read's answer named a conversation that wasn't selected: the whole page was rejected");

const GAP = { channel_not_found: 1, not_in_channel: 1, is_archived: 1, missing_scope: 1, access_denied: 1, no_permission: 1 };
const gaps = got.errors.map((x) => ({ ref: x.channel, name: String(channels[x.channel] ?? x.channel).slice(0, 80), why: GAP[x.error] ? x.error : "unreadable" }));
for (const id of got.partial) gaps.push({ ref: id, name: String(channels[id] ?? id).slice(0, 80), why: "incomplete_answer" });
// A conversation cut short: the oldest message seen in it is where the part still unread ends. Cut within the margin only,
// nothing new is missing. Nothing further down than last time: it can't be read on, a gap.
const waits = new Map();
for (const id of got.cut) {
  if (got.partial.includes(id)) continue;
  const x = at.get(id);
  const low = got.messages.reduce((n, m) => (m.channel === id && !m.thread ? Math.min(n, us(m.ts) ?? n) : n), Infinity);
  if (low <= x.P + 1) continue;
  if (low < (x.E ?? Infinity)) waits.set(id, low); else gaps.push({ ref: id, name: String(channels[id] ?? id).slice(0, 80), why: "too_many_messages" });
}
const unread = new Set(gaps.map((g) => g.ref));
// One that couldn't be read last time, and now can: that's done with the next page, from its own position (and a look before it,
// where it starts there).
const back = [...shut].filter((id) => !unread.has(id));
for (const id of back) { unread.add(id); waits.delete(id); }
shut.clear();
for (const x of got.errors) shut.add(x.channel);
for (const id of unread) if (at.get(id)?.was) Object.assign(at.get(id), at.get(id).was);
// What a long break left behind the reach, conversation by conversation; none named: every one of them.
const lost = [...at].filter(([id, x]) => x.was && !unread.has(id)), skipped = [...new Set(lost.map(([, x]) => x.was.P))].sort((a, b) => a - b).map((P) => {
  const ids = lost.filter(([, x]) => x.was.P === P).map(([id]) => id);
  return { from: iso(P / 1000), to: iso(reach / 1000), refs: ids.length === at.size ? [] : ids };
});
// The messages given up, each a gap of its own: those of the part being read (the others were, or will be, read apart).
const inName = (id, what) => { const s = `, ${what}`; return String(channels[id] ?? id).slice(0, 80 - s.length) + s; };
for (const m of got.unmatched) {
  const t = us(m.ts), x = at.get(m.channel);
  if (!x || t == null || unread.has(m.channel) || waits.has(m.channel) || t <= x.P || t >= (x.E ?? Infinity)) continue;
  const d = new Date(t / 1000), p = (n) => String(n).padStart(2, "0");
  gaps.push({ ref: `${m.channel}-${m.ts.replace(".", "")}`, name: inName(m.channel, `a message at ${p(d.getHours())}:${p(d.getMinutes())}`), why: "incomplete_answer" });
}
// Whether a message is of a part that was read whole, and whether it can be handed now: it counts, too.
const isWhole = (m) => {
  const t = us(m.ts);
  return t != null && !unread.has(m.channel) && !waits.has(m.channel) && t > oldestOf(m.channel) && t < (at.get(m.channel).E ?? Infinity);
};
const keep = (m) => counts(m) && isWhole(m);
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
// Judged once, before the positions move below: afterwards a message this page hands over would look too old to follow.
const kept = new Set(got.messages.filter(keep)), whole = new Set(got.messages.filter(isWhole));
const list = got.messages.filter((m) => kept.has(m) && !seen.has(`${m.channel}/${m.ts}`) && seen.add(`${m.channel}/${m.ts}`)).sort((a, b) => us(a.ts) - us(b.ts) || a.channel.localeCompare(b.channel));
// What came after each conversation's position first, oldest first; then, in the room left, the margin's newest.
const fresh = list.filter((m) => us(m.ts) > at.get(m.channel).P), margin = list.filter((m) => us(m.ts) <= at.get(m.channel).P);
const news = fresh.slice(0, limit), rest = fresh.slice(limit);
const room = limit - news.length;
const page = [...(room > 0 ? margin.slice(-room) : []), ...news].sort((a, b) => us(a.ts) - us(b.ts) || a.channel.localeCompare(b.channel));
const items = page.map((m) => {
  const tsNoDot = m.ts.replace(".", "");
  return { id: `${m.channel}-${tsNoDot}`.slice(0, 64), thread: `${m.channel}-${(m.thread ?? m.ts).replace(".", "")}`, revision: 1, at: iso(Math.floor(us(m.ts) / 1000)),
    author: m.user === me ? "me" : names.get(m.user) ?? m.author ?? m.user,
    text: `${talkWords(talk, m.channel, { lock: false })}: ${textOf(m.text)}`,
    url: `${cfg.origin}/archives/${m.channel}/p${tsNoDot}${m.thread ? `?thread_ts=${m.thread}&cid=${m.channel}` : ""}` };
});
// Where each conversation is read up to after this page. Read whole and all handed: up to the front (or, when only a part
// was asked for, to that part's end, and on upwards next). Else just before its first message still to hand.
let more = got.more || waits.size > 0 || rest.length > 0 || back.length > 0;
const done = [];
for (const [id, x] of at) {
  if (unread.has(id)) continue;
  const left = rest.find((m) => m.channel === id);
  if (waits.has(id)) x.E = waits.get(id);
  else if (left) x.P = us(left.ts) - 1;
  else if (x.E) { Object.assign(x, { P: x.E - 1, E: null }); more = true; }
  else done.push(id);
}
// The front moves to when this check started (a margin back), or no further than what was handed while threads are unread.
const startedAt = got.more ? 0 : Math.min(Math.floor(usage.started / 1000 - MARGIN_S) * 1e6, Math.floor(nowMs / 1000) * 1e6);
const isDue = (id) => Boolean(at.get(id).first) && unread.has(id), lagging = [...at].filter(([id]) => !shut.has(id) && !isDue(id)).map(([, x]) => x.P); // isDue: its first read is still to come
let front = done.length ? Math.max(G ?? 0, ...done.map((id) => at.get(id).P), startedAt, ...news.filter((m) => done.includes(m.channel)).map((m) => us(m.ts))) : Math.min(...(lagging.length ? lagging : [G ?? start]));
for (const id of done) at.get(id).P = front;
// The threads to follow from here: those followed already, each message read that has replies or that the page could
// hand (a reply may come later), and the parents of replies read; the newest THREADS_MAX of the last FOLLOW_DAYS. First those
// that may have replies not handed yet (owed): a reply read but not handed, more replies than a read with an end showed, or
// a thread this read didn't open. After them any other message of a part read whole (an app's, someone's who isn't
// followed), since a followed person may answer it later. Then those of a conversation that can't be read now, and last those
// whose message comes again with the next read of its conversation.
const handed = new Set(page.map((m) => `${m.channel}/${m.ts}`));
const again = (x) => x.us > at.get(x.channel).P;
const follow = new Map(followed.map((x) => [`${x.channel}_${x.us}`, x]));
for (const m of got.messages) {
  const t = us(m.thread ?? m.ts), key = `${m.channel}_${t}`;
  if (t == null) continue;
  const owed = follow.get(key)?.owed || (m.thread ? us(m.ts) > at.get(m.channel).P && !handed.has(`${m.channel}/${m.ts}`)
    : before != null && m.replies > got.messages.filter((r) => r.channel === m.channel && r.thread === m.ts).length);
  if (m.thread || m.replies > 0 || kept.has(m)) follow.set(key, { channel: m.channel, us: t, owed });
  else if (whole.has(m) && !follow.has(key)) follow.set(key, { channel: m.channel, us: t, owed, other: true });
}
// A thread left unread when its conversation's position passes times its replies may have (they're all later than its message): a gap,
// as what's older than that position isn't handed any more.
for (const u of got.unopened) {
  const x = { channel: u.channel, us: us(u.ts), owed: true };
  if (x.us == null || !at.has(x.channel) || again(x)) continue;
  follow.set(`${x.channel}_${x.us}`, x);
  if (at.get(x.channel).P > Math.max(wasAt.get(x.channel), x.us)) short.add(x.channel);
}
const threads = [...follow.values()].filter(followsAt).map((x) => ({ ...x, rank: again(x) ? 2 : unread.has(x.channel) ? 1.8 : x.owed ? 0 : x.other ? 1.5 : 1 })).sort((a, b) => a.rank - b.rank || b.us - a.us);
// Pushed out of the list: a gap too (one whose message comes again is judged then). Of a conversation that can't be read now it's
// said once it can.
for (const x of threads.slice(THREADS_MAX)) if (x.rank < 2) { if (unread.has(x.channel)) lack(x.channel, x.us + FOLLOW_DAYS * DAY_US); else (x.rank === 0 ? short : dropped).add(x.channel); }
// What wasn't looked at before a start: said for as long as a reply to it can still come.
for (const id of unseen) if (!unread.has(id)) lack(id, starts.get(id) + FOLLOW_DAYS * DAY_US);
for (const id of short) if (!unread.has(id)) gaps.push({ ref: `${id}-threads`, name: inName(id, "replies in a thread"), why: "too_many_threads" });
for (const id of until.keys()) if (!unread.has(id)) gaps.push({ ref: `${id}-older`, name: inName(id, "later replies in older threads"), why: "not_looked_at" });
for (const id of dropped) if (!unread.has(id) && !until.has(id)) gaps.push({ ref: `${id}-older`, name: inName(id, "later replies in older threads"), why: `only_newest_${THREADS_MAX}_followed` });
const threadList = threads.slice(0, THREADS_MAX).map((x) => `${x.channel}_${x.us.toString(36)}${x.owed && x.rank < 2 ? "_o" : x.other ? "_x" : ""}`);
// What's to know of some of them (the notes, above), those with the same together. Few positions apart (NOTES_MAX a kind): one more
// goes by the next lower one, so some of it is read again and told apart as seen. tight: all of them may miss replies, until the last such day.
// Two with the same three characters can't be told apart there: such a one goes by its id, with those behind.
const about = ids.filter((id) => !isDue(id)), marks = (l) => l.map(markOf).join(""), twins = new Set(ids.filter((id, i) => ids.some((x, j) => j !== i && markOf(x) === markOf(id))));
function notesOf(tight) {
  const by = new Map(), add = (what, id) => by.set(what, [...(by.get(what) ?? []), id]);
  for (const kind of ["0", "1", "2"]) {
    const l = [...at].filter(([id]) => !twins.has(id) && (isDue(id) ? (shut.has(id) ? "0" : "1") : shut.has(id) ? "2" : "") === kind), own = [...new Set(l.map(([, x]) => x.P))].sort((x, y) => x - y).slice(0, NOTES_MAX);
    for (const [id, x] of l) add(`${kind}${own.filter((p) => p <= x.P).at(-1).toString(36)}`, id);
  }
  if (tight) { if (until.size) by.set(Math.max(...until.values()).toString(36), about); } else for (const [id, day] of until) add(day.toString(36), id);
  return [...by].map(([what, of]) => { const others = about.filter((id) => !of.includes(id)), all = of.every((id) => !isDue(id)) && others.length < of.length; return `${what}.${all ? `*${marks(others)}` : marks(of)}`; }).join(",");
}
// The conversations not at the front, as many as the cursor holds (first those to be read again from where they were, then those
// with a part to finish); the front falls back to the first one that doesn't fit, whose messages then come again and are told apart
// as seen. One that can't be read is in the notes.
const first = ([id, x]) => (unread.has(id) ? 2 : x.E ? 1 : 0);
const lag = [...at].filter(([id, x]) => (twins.has(id) ? x.E || x.P !== front || isDue(id) : (x.E || x.P !== front) && !isDue(id) && !shut.has(id))).sort((a, b) => first(b) - first(a) || a[1].P - b[1].P).map(([id, x]) => [`${id}_${x.P.toString(36)}${x.E ? `_${x.E.toString(36)}` : ""}`, x]);
const roomFor = (n) => CURSOR_MAX - 20 - 3 * about.length - threadList.join(",").length - n.length, fits = (n) => lag.map(([t]) => t).join(",").length <= roomFor(n);
const noted = fits(notesOf(false)) ? notesOf(false) : notesOf(true), behind = [];
for (const [t, x] of lag) if (behind.length < 40 && [...behind, t].join(",").length <= roomFor(noted)) behind.push(t); else front = Math.min(front, Math.max(x.P, reach));
const next = `c4:${front.toString(36)}:${marks(about)}:${behind.join(",")}:${threadList.join(",")}${noted ? `:${noted}` : ""}`;
// Nothing moved (only threads were left, or gaps): asking again at once would read the same.
if (next === asked) more = false;
// The stretch: twice as long after a part read to its end, gone once it covers what's left (or caught up): the next read
// asks for everything since the position again. A length that just ran out of time is tried again after STRETCH_HOLD reads.
// A conversation that can't be read holds nothing back.
if (stretch) {
  const going = [...at].filter(([id]) => !unread.has(id)).map(([, x]) => x);
  const grow = !going.some((x) => x.E) && !(stretch.m && stretch.s * 2 > stretch.m && stretch.n < STRETCH_HOLD);
  const s = grow ? stretch.s * 2 : stretch.s, left = (nowUs - Math.min(...going.map((x) => x.P))) / 1e6;
  const then = { s, r: before != null ? 2 : stretch.r, n: grow ? 1 : stretch.n + 1, m: s > stretch.m ? 0 : stretch.m };
  try { writeStretch(cn.ws, cn.agent, cn.source, more && s < left ? then : null); } catch { /* it only asks in smaller steps */ }
}
// A good read: the account is answering (its attention, plan and rate holds lifted).
await markConnected(cn.ws, conn.id, conn.via).catch(() => {});
await liftHold({ via: conn.via, ws: cn.ws, connection: conn.id }).catch(() => {});
usage.handed = news.length;
process.stdout.write(JSON.stringify({ version: 1, items, next, more, ...(gaps.length ? { gaps: gaps.slice(0, 50) } : {}), ...(skipped.length ? { skipped } : {}) }));
