#!/usr/bin/env node
// An always-on agent's GitHub source on a connected account (Workspace settings > Connectors), version 1. Read-only:
// it runs Composio's named GitHub reads on that one account (GITHUB_GET_THE_AUTHENTICATED_USER,
// GITHUB_LIST_PULL_REQUESTS, GITHUB_GET_A_PULL_REQUEST, GITHUB_LIST_REVIEWS_FOR_A_PULL_REQUEST), never one that
// writes, and never by user id alone.
//
//   node connector-github-read.mjs ./src-<id>.json     (stdin: the version 1 input)
//
// The config (Herdr writes it beside the agent's report, 0600; approval pins it). No key, token or Composio account id:
//   { "version": 1, "connector": { "ws": "<workspace>", "agent": "<agent id>", "source": "<source id>",
//     "connection": "c-…", "user": "<numeric GitHub user id>", "access": "<auth config>:<scopes>" },
//     "login": "<login>", "repos": { "<repository id>": "owner/name" } }
//
// Before anything is read, as the connected Slack reader checks: this exact config is the one approved for that source
// in the workspace's agents.json; the connection is still in that workspace, connected, GitHub, the same verified user
// id and the same access it was approved with; no hold is on it; the project key is ready; Composio says the account is
// active under that workspace's user and this project's auth config; and GitHub names the same user id. Anything else
// stops with nothing read.
//
// What it reports: a pull request in a selected repository that waits for this account's review (its id among the
// requested reviewers; a team's request isn't counted), once, and later how that request ended (removed, reviewed,
// closed, merged), as a new revision of the same item, so the report updates the same finding. Items:
//   { id: "gh-<repository id>-<number>", thread: the same, revision: the event's time in seconds (later events are
//     higher), at, author: the pull request's author, text: "owner/name#n "title" by author: …", url: its github.com link }
// The cursor is "gh1:" and the requests still waiting, "<repository id>.<number>.<revision>" in base 36, comma-separated
// (the first check has none: what waits then is reported). A repository that can't be read (gone, no permission,
// more than 5 pages of open pull requests) is a coverage gap: its waiting requests stay as they were (nothing is
// taken as ended for lack of an answer) and the page lists it in `gaps`; the others are read. Only the selected
// repositories are ever asked about, and a pull request outside them is never reported.
//
// Exit codes are connector-slack-read.mjs's (alwaysrun.js says them in Activity): 2 usage, 3 a config that doesn't
// read, 4 not the approved config, 5 not the connected account any more, 6 Composio unreachable, 7 a redirect, 8 rate
// limited, 9 GitHub or Composio refused a read, 11 the project isn't ready, 12 the allowance is used up, 13 the sign-in
// is no longer active, 14 the access changed since approval, 15 its reads wait on a hold.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { client, ComposioError, listIn } from "../connectors/composio.js";
import { readConnections, readProject, projectKey, ConnectorError, holdReads, liftHold, markExpired, readHolds, appendUsage } from "../connectors/store.js";
import { checkAccount, githubIdentity } from "../connectors/cli.js";
import { identityMatches, holdFor } from "../connfacts.js";
import { parseAgentsFile, agentsPath, sourceIdentity } from "../alwaysfacts.js";

const LIST_PAGES = 5;
const REVIEW_PAGES = 3;
const TRACK_MAX = 25;
const TITLE_MAX = 200;
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const GH_ID = /^[1-9][0-9]{0,14}$/, LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/, REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;

const fail = (code, why) => { process.stderr.write(`connector-github-read: ${why}\n`); process.exit(code); };
let api = null, account = null, cn = null;
const hold = async (kind, retryAfterS = null) => { try { await holdReads({ kind, ws: cn?.ws, connection: cn?.connection, retryAfterS }); } catch { /* the exit says it anyway */ } };
async function out(e) {
  if (e instanceof ConnectorError) {
    if (["missing", "ambiguous", "expired", "invalid", "other-project", "unverified"].includes(e.kind)) fail(11, e.message);
    fail(5, e.message);
  }
  if (e instanceof ComposioError) {
    // GitHub's own rate limit, through a tool that didn't run (the identity check included).
    if (e.kind === "tool" && refusal(e.message) === "rate") { await hold("rate"); fail(8, "GitHub is rate limiting this account: its reads wait"); }
    if (e.kind === "payment") await hold("allowance");
    if (e.kind === "rate") await hold("rate", e.retryAfter);
    const code = { unreachable: 6, redirect: 7, rate: 8, payment: 12, unauthorized: 11, not_found: 11, forbidden: 9 }[e.kind] ?? 9;
    fail(code, e.message);
  }
  fail(9, "the read stopped on an error");
}
// What GitHub's refusal (through a tool that didn't run) means for one repository: a gap's word, or a rate limit.
const refusal = (msg) => (/rate limit|secondary rate|\b429\b/i.test(msg) ? "rate" : /not found|\b404\b/i.test(msg) ? "not_found"
  : /forbidden|\b403\b|permission|not accessible|saml|access/i.test(msg) ? "no_permission" : "unreadable");
// One named GitHub read. Its data, or { refused: why } for a repository's own refusal; a rate limit holds and exits.
let calls = 0;
async function gh(slug, args) {
  calls++;
  try { return await api.tool(slug, account, args); }
  catch (e) {
    if (e instanceof ComposioError && e.kind === "tool") {
      const why = refusal(e.message);
      if (why === "rate") { await hold("rate"); fail(8, "GitHub is rate limiting this account: its reads wait"); }
      return { refused: why };
    }
    return out(e);
  }
}

// --- the config, and that it's the approved one ---
let input;
try { input = JSON.parse(fs.readFileSync(0, "utf8")); } catch { input = null; }
const file = process.argv[2];
if (!input || input.version !== 1 || !file) fail(2, "usage: connector-github-read.mjs <config.json> (version 1 input on stdin)");
const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
const here = real(process.cwd()), target = real(path.resolve(file));
if (!here || !target || !target.startsWith(here + path.sep)) fail(2, "the config must be inside the source's folder");
let bytes, cfg;
try { bytes = fs.readFileSync(target); cfg = JSON.parse(bytes.toString("utf8")); } catch { fail(3, "the config isn't JSON"); }
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
if (!isObj(cfg) || cfg.version !== 1 || !isObj(cfg.connector)) fail(3, "the config isn't a version 1 connector config");
cn = cfg.connector;
if (![cn.ws, cn.agent, cn.source].every((x) => PLAIN.test(String(x ?? ""))) || !/^c-[a-z0-9]{6,20}$/.test(String(cn.connection ?? ""))) fail(3, "the config doesn't name its workspace, agent, source and connection");
if (!GH_ID.test(String(cn.user ?? "")) || !LOGIN.test(String(cfg.login ?? ""))) fail(3, "the config's account isn't a GitHub user id and login");
const repos = isObj(cfg.repos) ? cfg.repos : {};
if (!Object.keys(repos).length || Object.keys(repos).length > 30 || !Object.entries(repos).every(([k, v]) => GH_ID.test(k) && REPO.test(String(v)))) fail(3, "the config needs 1 to 30 repositories (id: owner/name)");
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
  try { appendUsage(cn.ws, { kind: "scheduled", at: usage.started, ws: cn.ws, agent: cn.agent, source: cn.source, connection: cn.connection, service: "github", calls: usage.tools,
    results: usage.handed ?? 0, outcome: code === 0 ? (usage.handed ? "ok" : "quiet") : "stopped", code }); } catch { /* the check's own result stands */ }
});

// The connection, the project, the account and who it is.
let conn;
try { conn = readConnections(cn.ws).connections.find((c) => c.id === cn.connection) ?? null; } catch { conn = null; }
if (!conn || conn.service !== "github") fail(5, "the connected account isn't in this workspace any more: nothing was read");
if (conn.status !== "connected") fail(13, `${conn.name} needs attention in Workspace settings > Connectors: nothing was read`);
if (conn.identity.user !== me) fail(5, `${conn.name} is now @${conn.identity.userName}, not the account this source was approved for: nothing was read`);
if (!cn.access || conn.access !== cn.access) fail(14, `${conn.name}'s access changed since this source was approved: edit the source and approve it again. Nothing was read`);
if (holdFor(readHolds(), cn.ws, cn.connection, Date.now())) fail(15, "its reads are waiting (the project's allowance or a rate limit): nothing was read");
try {
  const k = projectKey();
  api = client({ key: k.value, onCall: (what) => { if (what === "tool") usage.tools++; } });
  account = conn.account;
  const acc = await checkAccount(api, readProject(), cn.ws, "github", account);
  if (acc.status !== "ACTIVE") { await markExpired(cn.ws, conn.id, account).catch(() => {}); fail(13, `${conn.name}'s sign-in is no longer active (${acc.status.toLowerCase() || "unknown"}): Reconnect it in Workspace settings > Connectors`); }
  calls++;
  const who = await githubIdentity(api, account);
  if (!identityMatches(who, conn.identity)) fail(5, `${conn.name} now signs in as @${who.userName} (id ${who.user}), not the account it was connected as: nothing was read`);
} catch (e) { await out(e); }

// --- the cursor: the requests still waiting ---
const b36 = (n) => Number(n).toString(36);
function parseCursor(c) {
  const m = /^gh1:(.*)$/.exec(String(c ?? ""));
  if (!m) return null;
  const map = new Map();
  for (const part of m[1].split(",").filter(Boolean)) {
    const x = /^([0-9a-z]{1,10})\.([0-9a-z]{1,8})\.([0-9a-z]{1,8})$/.exec(part);
    if (!x) continue;
    map.set(`${parseInt(x[1], 36)}/${parseInt(x[2], 36)}`, parseInt(x[3], 36));
  }
  return map;
}
// "<repo id>/<number>" -> revision, as it'll be saved; a repository no longer selected takes its requests with it.
const waiting = new Map([...(parseCursor(input.cursor) ?? [])].filter(([k]) => Object.hasOwn(repos, k.split("/")[0])));
const encode = (m) => `gh1:${[...m].map(([k, r]) => { const [rid, n] = k.split("/"); return `${b36(rid)}.${b36(n)}.${b36(r)}`; }).join(",")}`;
const limit = Math.max(1, Math.min(100, Number(input.limit) || 20));

const secs = (t) => { const ms = Date.parse(String(t ?? "")); return Number.isNaN(ms) ? null : Math.floor(ms / 1000); };
function iso(ms) {
  const d = new Date(ms), m = -d.getTimezoneOffset(), sg = m >= 0 ? "+" : "-", a = Math.abs(m), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${sg}${p(Math.floor(a / 60))}:${p(a % 60)}`;
}
const clean = (s, max) => { const v = String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim(); return v.length > max ? `${v.slice(0, max - 1)}…` : v; };
const loginOf = (u) => (LOGIN.test(String(u?.login ?? "")) ? u.login : "someone");

const items = [], gaps = [];
let more = false;
const nowS = Math.floor((Number.isNaN(Date.parse(input.now)) ? Date.now() : Date.parse(input.now)) / 1000);
// One item: the request seen (revision = when it was seen), or how it ended (revision past the request's).
function emit(repoId, full, pr, { rev, at, what, author }) {
  const n = Number(pr.number);
  items.push({ id: `gh-${repoId}-${n}`, thread: `gh-${repoId}-${n}`, revision: rev, at: iso(at * 1000), author: author ?? loginOf(pr.user),
    text: `${full}#${n} "${clean(pr.title, TITLE_MAX)}" by ${loginOf(pr.user)}: ${what}`, url: `https://github.com/${full}/pull/${n}` });
}
// A list's pages (GitHub's page/per_page), at most `max`: { list, truncated } or { refused }.
async function pages(slug, args, keys, max) {
  const list = [];
  for (let page = 1; page <= max; page++) {
    const d = await gh(slug, { ...args, per_page: 100, page });
    if (d?.refused) return { refused: d.refused };
    const got = listIn(d, keys);
    if (!got) return { refused: "unreadable" };
    list.push(...got);
    if (got.length < 100) return { list, truncated: false };
  }
  return { list, truncated: true };
}

repos: for (const [repoId, full] of Object.entries(repos)) {
  const [owner, repo] = full.split("/");
  const gap = (why) => gaps.push({ ref: `r${repoId}`, name: full.slice(0, 80), why });
  const open = await pages("GITHUB_LIST_PULL_REQUESTS", { owner, repo, state: "open", sort: "created", direction: "asc" }, ["pull_requests"], LIST_PAGES);
  if (open.refused) { gap(open.refused); continue; }
  if (open.truncated) { gap("too_many_open"); continue; }
  const byNum = new Map(open.list.filter((p) => Number.isInteger(p?.number) && p.number > 0).map((p) => [p.number, p]));
  const asksMe = (p) => Array.isArray(p?.requested_reviewers) && p.requested_reviewers.some((u) => String(u?.id ?? "") === me);
  // New requests: waiting for this account now, not yet known.
  for (const p of byNum.values()) {
    const key = `${repoId}/${p.number}`;
    if (!asksMe(p) || waiting.has(key)) continue;
    if (waiting.size >= TRACK_MAX || encode(waiting).length > 480) { gap("too_many_requests"); break; }
    if (items.length >= limit) { more = true; break repos; }
    const rev = Math.max(1, secs(p.updated_at) ?? nowS);
    emit(repoId, full, p, { rev, at: rev, what: "waits for your review (open)" });
    waiting.set(key, rev);
  }
  // Known requests that no longer wait: why (removed, reviewed, closed, merged), each a new revision of its item.
  for (const [key, rev] of [...waiting]) {
    const [rid, num] = key.split("/");
    if (rid !== repoId) continue;
    const n = Number(num), p = byNum.get(n);
    if (p && asksMe(p)) continue;
    if (items.length >= limit) { more = true; break repos; }
    if (p) {
      // Still open: reviewed by this account since the request, or the request was taken back.
      const rv = await pages("GITHUB_LIST_REVIEWS_FOR_A_PULL_REQUEST", { owner, repo, pull_number: n }, ["reviews"], REVIEW_PAGES);
      if (rv.refused) { gap(rv.refused); continue; }
      const mine = rv.list.filter((r) => String(r?.user?.id ?? "") === me && secs(r.submitted_at) != null).sort((a, b) => secs(a.submitted_at) - secs(b.submitted_at)).pop();
      if (mine && secs(mine.submitted_at) >= rev) {
        const word = { APPROVED: "approved", CHANGES_REQUESTED: "changes requested", COMMENTED: "commented", DISMISSED: "review dismissed" }[String(mine.state)] ?? "reviewed";
        emit(repoId, full, p, { rev: Math.max(rev + 1, secs(mine.submitted_at)), at: secs(mine.submitted_at), what: `you reviewed it (${word}); it no longer waits for your review`, author: "me" });
      } else {
        const t = secs(p.updated_at) ?? nowS;
        emit(repoId, full, p, { rev: Math.max(rev + 1, t), at: t, what: "your review is no longer requested (the request was removed); the pull request is still open" });
      }
      waiting.delete(key);
      continue;
    }
    // Not open any more: closed or merged (asked once, for that pull request alone).
    const d = await gh("GITHUB_GET_A_PULL_REQUEST", { owner, repo, pull_number: n });
    const pr = d?.refused ? null : d?.number ? d : d?.pull_request ?? null;
    if (!pr || Number(pr.number) !== n) { gap(d?.refused ?? "pull_missing"); continue; }
    if (String(pr.state) !== "closed") continue; // reopened meanwhile: the next check sees it in the open list
    const merged = Boolean(pr.merged || pr.merged_at);
    const t = secs(merged ? pr.merged_at : pr.closed_at) ?? secs(pr.updated_at) ?? nowS;
    emit(repoId, full, pr, { rev: Math.max(rev + 1, t), at: t, what: merged ? "merged; it no longer waits for your review" : "closed without merging; it no longer waits for your review" });
    waiting.delete(key);
  }
}

// The page: oldest first. The next cursor: the requests still waiting (a gap's as they were).
items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
const next = encode(waiting);
if (more && next === String(input.cursor ?? "")) more = false;
// A good read: the project's allowance is back (its hold lifted).
await liftHold({ project: true }).catch(() => {});
usage.handed = items.length;
process.stdout.write(JSON.stringify({ version: 1, items, next, more, ...(gaps.length ? { gaps: [...new Map(gaps.map((g) => [g.ref, g])).values()] } : {}) }));
