#!/usr/bin/env node
// The message a task comes from, read once more when Start opens, to say whether it was edited or deleted since. Read-only.
//
//   node again.mjs <workspace> <agent> <task>     -> one JSON line: { "key": "<source>/<id>", "state", "text" }
//
// state: same | edited | gone | unknown (it couldn't be read, or not well enough to say). text: the message as it's written now,
// up to 4,000 characters in the words its source's reader uses ("" when gone or unknown). It's private: the caller keeps it with
// the task (assistant.js), never in shared state.
//
// Which message: the first one of that task, as the assistant's own tasks.json names it. Nothing else can be asked for.
//   Slack through a connected account   that conversation, one second either side of the message (a reply: that thread), by
//                                       connectors/slack.js watch, as the source's own reader reads. A small run on Haiku.
//   GitHub                              that one pull request, by `gh api`. No model.
//   Markdown                            the source's own approved command, from the start of the file. No model.
// The others (Slack by token, Gmail, Calendar, a command) have no way to read one message: assistfacts.js canReadAgain.
//
// Before anything is read, what the readers check (always/connector-slack-read.mjs): the source is approved exactly as it is now,
// its config is the approved one, its connection is still there, connected, the same account and the same person, the read list
// is still Herdr's, and no hold is on it. Anything else is `unknown`. The readers themselves aren't changed or imported: an
// approval covers their bytes. It's the person's: run under an agent, it's refused.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { watch } from "../connectors/slack.js";
import { RunError } from "../connectors/claude.js";
import { session, GhError } from "../connectors/github.js";
import { readConnections, readHolds, holdReads, appendUsage } from "../connectors/store.js";
import { knownAgent } from "../vault/caller.js";
import { identityMatches, holdFor, accessOf } from "../connfacts.js";
import { parseAgentsFile, agentsPath, statePath, plainId, pinSource, isApproved, talkWords, configName } from "../alwaysfacts.js";
import { MESSAGE_MAX, long, assistantPath, parseAssistant, isAssistant, tasksPath, parseTasks, bodyPath, parseBody, refKey, canReadAgain, sameMessage } from "../assistfacts.js";

const RUN_MS = 120e3;
const UNKNOWN = { state: "unknown", text: "" }, GONE = { state: "gone", text: "" };
const read = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };
const told = (was, now) => ({ state: sameMessage(was, now) ? "same" : "edited", text: long(now, MESSAGE_MAX) });

// A program run with `input` on stdin, as Herdr's exec answers.
function exec(cmd, args, { cwd, timeout = 60e3, input = "" } = {}) {
  return new Promise((resolve) => {
    let out = "", done = false;
    const p = spawn(cmd, args, { cwd, stdio: ["pipe", "pipe", "ignore"] }), end = (code) => { if (!done) { done = true; clearTimeout(t); resolve({ code, stdout: out }); } };
    const t = setTimeout(() => { try { p.kill("SIGKILL"); } catch { /* gone */ } end(124); }, timeout);
    p.stdout.on("data", (b) => { if (out.length < 4e6) out += b; });
    p.stdin.on("error", () => {});
    p.on("error", () => end(127));
    p.on("close", (code) => end(code ?? 1));
    p.stdin.end(input);
  });
}

// The config of a connected account's source, its connection and what stops a read: null when it mustn't be read.
function connected(a, src, dir) {
  // The file its command names: a source edited after it was added has a new one (src-<id>.<version>.json).
  const file = configName(src), bytes = file ? read(`${dir}/${file}`) : null, sha = crypto.createHash("sha256").update(bytes ?? "").digest("hex");
  // The approval covers this file by its sum; one written since that was checked isn't it.
  if (!bytes || !JSON.parse(src.approval.identity).script.split(";").some((x) => x.endsWith(`/${file}=${sha}`))) return null;
  const cfg = JSON.parse(bytes), cn = cfg.connector, service = src.meta.kind;
  if (!cn || cn.ws !== a.ws || cn.agent !== a.id || cn.source !== src.id || cn.connection !== src.meta.connection) return null;
  const conn = readConnections(a.ws).connections.find((c) => c.id === cn.connection);
  if (!conn || conn.service !== service || conn.status !== "connected" || JSON.stringify(conn.via) !== JSON.stringify(cn.via)) return null;
  if (conn.identity.user !== cn.user || (service === "slack" && conn.identity.team !== cn.team)) return null;
  if (cn.access !== accessOf(service) || holdFor(readHolds(), a.ws, conn.id, Date.now(), cn.via)) return null;
  return { cfg, cn, conn };
}
// Each read leaves a line in Connectors > Usage, as a check does: never what it read.
function used(a, src, conn, at, { runs = 0, run = null, calls = 0, r = null }) {
  try { appendUsage(a.ws, { kind: "scheduled", again: true, at, ws: a.ws, agent: a.id, source: src.id, connection: conn.id, service: conn.service, calls, runs, ...(run ? { run } : {}),
    results: r && r.state !== "unknown" ? 1 : 0, outcome: r && r.state !== "unknown" ? "ok" : "stopped" }); } catch { /* the answer stands */ }
}

// --- Slack ---

const US = (ts) => { const [s, f] = ts.split("."); return Number(s) * 1e6 + Number(f); }, tsOf = (u) => `${Math.floor(u / 1e6)}.${String(u % 1e6).padStart(6, "0")}`;
const tsIn = (id, channel) => { const m = /^([CGD][A-Z0-9]{6,})-(\d{7,12})(\d{6})$/.exec(String(id ?? "")); return m && (!channel || m[1] === channel) ? { channel: m[1], ts: `${m[2]}.${m[3]}` } : null; };
// A message's words as the source's reader hands them over (its textOf), without its cut and without the conversation's name.
function slackText(cfg, raw) {
  const name = (id, n) => (id === cfg.me ? "me" : cfg.people?.[id] != null ? String(cfg.people[id]).slice(0, 80) : n ?? id);
  const label = (id) => String(cfg.channels[id] ?? id).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 60);
  return String(raw ?? "").replace(/<@([UW][A-Z0-9]+)(?:\|([^>]*))?>/g, (_, id, n) => `@${name(id, n)}`)
    .replace(/<#([CGD][A-Z0-9]+)\|([^>]*)>/g, (_, id, n) => `#${n || label(id)}`).replace(/<#([CGD][A-Z0-9]+)>/g, (_, id) => `#${label(id)}`)
    .replace(/<!(here|channel|everyone)(?:\|[^>]*)?>/g, "@$1").replace(/<([^<>|]+)\|([^<>]+)>/g, "$2").replace(/<([^<>]+)>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}
async function slack(a, src, dir, ref, was) {
  const c = connected(a, src, dir), m = tsIn(ref.id), up = m ? tsIn(ref.thread, m.channel) : null, at = Date.now();
  if (!c || !m || !Object.hasOwn(c.cfg.channels ?? {}, m.channel)) return UNKNOWN;
  const { cfg, cn, conn } = c, near = { oldest: tsOf(US(m.ts) - 1e6), latest: tsOf(US(m.ts) + 1e6) }, reply = up && up.ts !== m.ts;
  let got;
  try {
    got = await watch(cn.via.account, { reads: [{ channel: m.channel, ...near }], ...(reply ? { threadsAfter: near.oldest, threadsBefore: near.latest, threads: [up] } : {}) }, { deadline: at + RUN_MS });
  } catch (e) {
    if (!(e instanceof RunError)) throw e;
    used(a, src, conn, at, { runs: e.runs ?? (e.ran || e.usage ? 1 : 0), run: e.usage, calls: e.calls });
    // What stops every read on that account alike holds the checks too, as one of theirs would.
    if (e.kind === "plan") await holdReads({ kind: "plan", via: conn.via, until: e.until ?? null }).catch(() => {});
    if (e.kind === "rate") await holdReads({ kind: "rate", ws: a.ws, connection: conn.id }).catch(() => {});
    return UNKNOWN;
  }
  const r = (() => {
    if (!identityMatches(got.me, conn.identity)) return UNKNOWN;
    const x = got.messages.find((y) => y.channel === m.channel && y.ts === m.ts);
    // Slack leaves this in the place of a deleted message that has replies.
    if (x && /^this message was deleted\.?$/i.test(x.text.trim())) return GONE;
    if (x?.bot) return UNKNOWN;
    // The conversation's name is before the words: one renamed since isn't a change of the message.
    const lead = `${talkWords({ channels: cfg.channels, kinds: cfg.kinds ?? null }, m.channel, { lock: false })}: `;
    if (x) return told(was.startsWith(lead) ? was : was.replace(/^[^:]*: /, lead), `${lead}${slackText(cfg, x.text)}`);
    // It isn't there only when everything asked for was read, and all of it could be told apart.
    const whole = !got.errors.length && !got.partial.length && !got.cut.length && !got.unmatched.length && !got.unopened.length && !got.more && !(got.toolErrors ?? []).length;
    return whole ? GONE : UNKNOWN;
  })();
  used(a, src, conn, at, { runs: got.runs, run: got.usage, calls: got.calls, r });
  return r;
}

// --- GitHub ---

const clean = (s, max) => { const v = String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim(); return v.length > max ? `${v.slice(0, max - 1)}…` : v; };
async function github(a, src, dir, ref, was) {
  const c = connected(a, src, dir), m = /^gh-(\d+)-(\d+)$/.exec(String(ref.id)), full = m && c ? c.cfg.repos?.[m[1]] : null, at = Date.now();
  if (!full) return UNKNOWN;
  const { cn, conn } = c;
  let gh = null, r = UNKNOWN;
  try {
    gh = await session(cn.via.login, "watch");
    if (String((await gh.api("user"))?.id ?? "") !== String(cn.user)) return UNKNOWN;
    const p = await gh.api(`repos/${full}/pulls/${m[2]}`);
    if (String(p?.base?.repo?.id ?? "") !== m[1] || Number(p.number) !== Number(m[2])) return UNKNOWN;
    const waits = p.state === "open" && (p.requested_reviewers ?? []).some((u) => String(u?.id ?? "") === String(cn.user));
    const what = waits ? "waits for your review (open)" : p.merged || p.merged_at ? "merged; it no longer waits for your review" : p.state !== "open" ? "closed without merging; it no longer waits for your review"
      // Still open, and it doesn't wait: how that came is in what was read, when that says so already.
      : /: ((?:you reviewed it|your review is no longer requested).*)$/.exec(was)?.[1] ?? "it no longer waits for your review; the pull request is still open";
    r = told(was, `${full}#${p.number} "${clean(p.title, 200)}" by ${/^[A-Za-z0-9-]{1,39}$/.test(String(p.user?.login ?? "")) ? p.user.login : "someone"}: ${what}`);
  } catch (e) {
    if (!(e instanceof GhError)) throw e;
    if (e.kind === "rate") await holdReads({ kind: "rate", ws: a.ws, connection: conn.id }).catch(() => {});
    // "Not found" is also what GitHub says of a repository this login can't see any more: that isn't a deletion.
    r = UNKNOWN;
  } finally { used(a, src, conn, at, { calls: gh?.calls() ?? 0, r }); }
  return r;
}

// --- a Markdown file ---

const bagOf = (s) => new Set(String(s).toLowerCase().replace(/^(open|closed) \(.*?\): /, "").match(/[\p{L}\p{N}]+/gu) ?? []);
// How much two items say the same, 0 to 1.
const alike = (x, y) => { const a = bagOf(x), b = bagOf(y), n = [...a].filter((w) => b.has(w)).length; return a.size && b.size ? n / Math.max(a.size, b.size) : 0; };
async function markdown(src, ref, was) {
  const items = [];
  for (let cursor = null, i = 0; i < 100; i++) {
    const r = await exec("sh", ["-c", src.command], { cwd: src.folder, timeout: 30e3, input: JSON.stringify({ version: 1, source: src.id, cursor, now: new Date().toISOString(), limit: 100 }) });
    if (r.code !== 0) return UNKNOWN;
    const page = JSON.parse(r.stdout);
    items.push(...page.items);
    if (!page.more) break;
    cursor = page.next;
  }
  const own = items.find((x) => x.id === ref.id);
  if (own) return told(was, own.text);
  // An item goes by its words, so one that was changed has another id: it's the one most like it, the nearest of two.
  const near = items.map((x) => ({ x, n: alike(was, x.text), far: Math.abs((x.line ?? 0) - (ref.line ?? 0)) })).filter((y) => y.n >= 0.5).sort((x, y) => y.n - x.n || x.far - y.far)[0];
  return near ? { state: "edited", text: long(near.x.text, MESSAGE_MAX) } : GONE;
}

export async function readAgain(ws, agent, task) {
  if (![ws, agent, task].every(plainId)) throw new Error("usage: again.mjs <workspace> <agent> <task>");
  const home = os.homedir(), a = parseAgentsFile(read(agentsPath(home, ws))).agents?.find((x) => x.id === agent);
  if (!a || !isAssistant(parseAssistant(read(assistantPath(home))), a)) throw new Error("That agent isn't the assistant");
  const file = parseTasks(read(tasksPath(home, a))), row = Object.hasOwn(file.tasks, task) ? file.tasks[task] : null, ref = row?.refs?.[0];
  const src = a.sources.find((s) => s.id === ref?.source), key = ref ? refKey(ref) : null;
  const was = row ? parseBody(read(bodyPath(home, a, row)))?.texts[key] : null;
  if (!src || !was || !canReadAgain(src)) return { key, ...UNKNOWN };
  if (!isApproved(src, await pinSource(exec, src))) return { key, ...UNKNOWN };
  const dir = path.dirname(statePath(home, a));
  const r = src.meta.kind === "slack" ? await slack(a, src, dir, ref, was) : src.meta.kind === "github" ? await github(a, src, dir, ref, was) : await markdown(src, ref, was);
  return { key, ...r };
}

const self = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
if (process.argv[1] && self(fileURLToPath(import.meta.url)) === self(process.argv[1])) {
  const by = knownAgent().agent;
  if (by) { process.stderr.write(`again: the person's to run, not an agent's (this runs under ${by})\n`); process.exit(5); }
  try { process.stdout.write(`${JSON.stringify(await readAgain(...process.argv.slice(2)))}\n`); }
  catch { process.stderr.write("again: it couldn't be read\n"); process.exit(1); }
}
