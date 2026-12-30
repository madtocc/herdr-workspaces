// Workspace connectors' operations, for Herdr's own screens (the switcher's connectors.js runs them): one JSON line
// on stdout, never a token, a raw run output, a tool's answer or a prompt. They're the person's: run under an agent
// (vault caller.js knownAgent), every one is refused, as herdr-ws-secret copy is. Agents get connector data only
// through an approved always-on source, or a lookup the person allows once (herdr-ws-connector request, lookup.js).
//
// Reads go through a Claude account's own claude.ai connector (claude.js readRun: Haiku, that operation's read tools by
// exact name, nothing else), or gh for GitHub (github.js: GET calls on the paths connfacts GH_READS names, as one login,
// with that login's token for that process only; gh's active account never changes). Herdr keeps no provider credential.
//
//   node cli.js status [--refresh]                       this Mac's Claude accounts, each connector's state on each, and
//                                                        gh's logins (--refresh looks again: no model turn; else the last look)
//   node cli.js identify --ws W --service slack|googlecalendar|gmail --account <Claude account id> --pending p-…
//   node cli.js identify --ws W --service github --login <gh login> --pending p-…
//                                                        an identity read on that account: who it is in the service, kept as
//                                                        pending in W (not a connection) until add or cancel
//   node cli.js add     --ws W --pending p-… --name N [--address A]   the pending identity saved as W's connection under that
//                                                        name (A: a Gmail account's own address, when its mail shows several)
//   node cli.js cancel  --ws W --pending p-…             the pending identity dropped; W's connections untouched
//   node cli.js rename  --ws W --connection c-… --name N
//   --agent <id> on browse and talks: an always-on agent's setup searched, so its usage.jsonl gets a "setup" line (ids and
//   what Claude used, nothing searched for or found) that counts as that agent's Reading.
//   node cli.js browse  --ws W --connection c-… --query Q [--after N]   Slack: conversations and people matching Q (names
//                                                        and ids, never a message), after checking it's still the verified
//                                                        account. An answer that stops short names where to go on (next).
//                                                        GitHub: no query; the repositories the login can see, 100 a page.
//                                                        Google Calendar: no query; the account's calendars (never an event).
//                                                        Gmail: no query; the account's labels, 250 a run (never a message).
//                                                        Each --after is one more read run (gh: one more gh api call),
//                                                        asked only when the person presses Search further.
//                                                        A list the service refused: outcome no_permission.
//   node cli.js talks   --ws W --connection c-… --ids U…,C… [--handles U…] [--own]   Slack: what each id opens on that account, 10 at most: your
//                                                        DM with a person (its own id), a group DM, or a channel and its name.
//                                                        Asked over a time that hasn't come: never a message. One that opens
//                                                        nothing is in missing. --handles: people whose handles it reads
//                                                        too, to tell two of one name apart (10 at most, --ids or not).
//                                                        --own: the workspace's own address read again as well.
//   node cli.js check   --ws W --connection c-… [--confirm S]   the identity read again: connected when it's the same, else
//                                                        what needs attention (signed out, not authorized, another identity).
//                                                        S: the Gmail senders the person confirmed as the same mailbox's
//   node cli.js disconnect --ws W --connection c-…       removed from W at once (the connector itself stays authorized)
//   node cli.js sweep   --ws W --boot B [--elsewhere rq-…=W2,…] [--roots rq-…=<pid>,…]   one-time lookups (lookup.js): new requests shown
//                                                        by this window, or by the part for phones while none is open,
//   node cli.js preview --ws W --request rq-… --connection c-… [--resource <id>] [--root <pid>]   the account the person picked, checked; the answer
//   node cli.js answer  --ws W --request rq-… --decision allow|deny|dismiss|narrow [--limit N] [--shown S] [--by <phone>-<act> --until <ms>] [--root <pid>]
//
// Exit 0 with { ok: true, … } or { ok: false, outcome, error }; 2 a usage mistake; 5 refused (run by an agent).
import { realpathSync, readdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  SERVICES, serviceOf, PENDING_MS, connectionNameProblem, savePending, prunePending, suggestedName, identityMatches, connId, pendingId, plainWs, label,
  claudeAccountId, CONNECTOR_SERVER, viaLabel, connectionTrouble, ghLogin, GITHUB_ORIGIN, mismatchWords, seenKey,
} from "../connfacts.js";
import { ConnectorError, withLock, readConnections, writeConnections, newId, readAccounts, writeAccounts, markAttention, markConnected, liftHold, holdReads, root, appendUsage } from "./store.js";
import { claudeBin, claudeAccounts, authStatus, probe, connectorState, addUse, RunError } from "./claude.js";
import { ghStatus, GhError } from "./github.js";
import * as github from "./github.js";
import * as slack from "./slack.js";
import * as calendar from "./calendar.js";
import * as gmail from "./gmail.js";
import { knownAgent } from "../vault/caller.js";

// The identity read through a Claude account's connector, for the service: { identity, usage }. expect: the identity a
// Gmail account was confirmed with (Gmail's is told by its sent mail, where a send-as alias can show too).
const claudeIdentity = (service, account, runOpts, expect = null) => (service === "googlecalendar" ? calendar.identity(account, runOpts)
  : service === "gmail" ? gmail.identity(account, { expect }, runOpts) : slack.identity(account, runOpts));
import { sweep, preview, answer } from "./lookup.js";

export function parse(argv) {
  const o = { op: argv[0] ?? null };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i], v = argv[i + 1];
    if (a === "--refresh" || a === "--own") { o[a.slice(2)] = true; continue; }
    if (!/^--(ws|service|account|login|pending|connection|name|query|after|request|decision|limit|boot|who|elsewhere|roots|root|by|until|resource|shown|address|confirm|ids|handles|agent)$/.test(a) || v === undefined) throw new ConnectorError("usage", `doesn't know ${a}`);
    o[a.slice(2)] = v; i++;
  }
  return o;
}

// --- this Mac's accounts ---

// Every Claude account: signed in or not (claude auth status), and if so each connector's state (probe, stopped before
// any model turn); gh's logins. Written to accounts.json for the screens. Three accounts are looked at at a time.
export async function status({ refresh = false, now = Date.now() } = {}) {
  const kept = readAccounts();
  if (!refresh && kept) return { ok: true, accounts: kept };
  const bin = claudeBin();
  const list = claudeAccounts();
  const claude = [];
  const look = async (a) => {
    const row = { id: a.id, label: a.label, signedIn: null, servers: {}, checkedAt: now };
    if (!bin) return row;
    try {
      const st = await authStatus(a.id, { bin });
      row.signedIn = st.signedIn;
      if (st.signedIn === false) return row;
      const p = await probe(a.id, { bin });
      for (const s of Object.keys(CONNECTOR_SERVER)) row.servers[s] = connectorState(p, s);
      row.signedIn = true;
    } catch (e) {
      if (e instanceof RunError && e.kind === "signed-out") row.signedIn = false;
      else row.error = e instanceof RunError ? e.message : "Claude couldn't be started on this account";
    }
    return row;
  };
  for (let i = 0; i < list.length; i += 3) claude.push(...(await Promise.all(list.slice(i, i + 3).map(look))));
  const gh = await ghStatus().catch(() => ({ installed: false, logins: [] }));
  const accounts = { v: 1, at: now, installed: Boolean(bin), claude, gh: { ...gh, checkedAt: now } };
  await withLock(() => writeAccounts(accounts));
  const seen = readAccounts();
  await noteAccountTrouble(seen, now);
  return { ok: true, accounts: seen };
}

// After a look at this Mac's accounts: each workspace's connection whose way in is certainly broken now (its Claude account
// signed out or gone from Settings > Accounts, its connector not authorized, gh no longer signed in as it) is marked for
// attention with what to fix, so Connectors and the checks say what stopped before a read is tried. One that works again is
// left to Check again, which reads the identity before anything reads through it.
async function noteAccountTrouble(accounts, now) {
  let names = [];
  try { names = readdirSync(root()); } catch { return; }
  for (const ws of names.filter(plainWs)) {
    let f;
    try { f = readConnections(ws); } catch { continue; }
    for (const c of f.connections) {
      if (c.status !== "connected") continue;
      const t = connectionTrouble(c, accounts);
      if (t) await markAttention(ws, c.id, c.via, t.words, { now }).catch(() => {});
    }
  }
}

// gh signed out of a login, in the words Connectors shows (connfacts connectionTrouble finds "gh auth login" in them).
export const ghSignedOut = (login) => `gh isn't signed in as ${login} any more: run gh auth login in a terminal (as ${login}), then Check again`;
// A GhError as the screens say it: { outcome, error }.
export function ghRefusal(e, name = "This account", login = "that login") {
  switch (e.kind) {
    case "missing": return { outcome: "missing", error: "The gh command isn't installed: install GitHub's CLI, sign in with gh auth login, then Check again" };
    case "signed-out": return { outcome: "attention", error: ghSignedOut(login) };
    case "rate": return { outcome: "rate", error: `GitHub is rate limiting ${name} just now: try again later` };
    case "not_found": return { outcome: "not_found", error: `GitHub doesn't show that to ${name}` };
    case "no_permission": return { outcome: "no_permission", error: `${name} has no permission to read that on GitHub` };
    case "path": return { outcome: "tool", error: `${e.message}. Nothing was read` };
    case "timeout": return { outcome: "failed", error: "GitHub took too long to answer. Nothing was saved" };
    default: return { outcome: "failed", error: `${e.message}. Nothing was saved` };
  }
}
// A RunError as the screens say it: { outcome, error }. attention: the account needs fixing where it lives.
export function runRefusal(e, name = "This account") {
  if (e instanceof GhError) return ghRefusal(e, name);
  if (!(e instanceof RunError)) return { outcome: "failed", error: "The read stopped on an error in Herdr" };
  switch (e.kind) {
    case "missing": return { outcome: "missing", error: e.message };
    case "signed-out": return { outcome: "attention", error: `${name}'s Claude account is signed out: sign in again in Settings > Accounts` };
    case "not-authorized": return { outcome: "attention", error: `${name}'s claude.ai connector isn't ${e.state === "needs-auth" ? "authorized" : e.state === "absent" ? "set up" : "answering"} for its Claude account: check it in claude.ai (Settings > Connectors)` };
    case "plan": return { outcome: "plan", error: `${name}'s Claude account reached its plan's usage limit: try again later` };
    case "rate": return { outcome: "rate", error: `${name} is being asked too often just now: try again in a few minutes` };
    case "tool": return { outcome: "tool", error: `${e.message}. Nothing was read` };
    case "stray": return { outcome: "stray", error: `${name}: ${e.message}` };
    case "no_permission": return { outcome: "no_permission", error: `${name}: ${e.message}` };
    case "usage": return { outcome: "usage", error: e.message };
    default: return { outcome: "failed", error: `${e.message}. Nothing was saved` };
  }
}

// --- adding an account: an identity read, then the person's name for it ---

// A GitHub identity in a connection's shape (connfacts identityOf): the numeric user id is who it is.
const ghIdentity = (who) => ({ team: "github.com", teamName: "GitHub", user: who.user, userName: who.userName, origin: GITHUB_ORIGIN });
// The identity read for one service: { identity, via, usage? }, or { refused: { outcome, error } }. GitHub: the login
// must be one gh is signed in as now (never another), and GitHub's GET user names who it is.
async function readIdentity(s, { account, login }, runOpts) {
  if (s.via === "gh") {
    const gh = await ghStatus().catch(() => ({ installed: false, logins: [] }));
    if (!gh.installed) return { refused: ghRefusal(new GhError("missing", "")) };
    if (!gh.logins.includes(login)) return { refused: { outcome: "gone", error: `gh isn't signed in as ${login}: run gh auth login in a terminal (as ${login}), then Check again in Connectors` } };
    try { const who = await github.identity(login, runOpts); return { identity: ghIdentity(who.identity), via: { kind: "gh", login } }; }
    catch (e) { return { refused: e instanceof GhError ? ghRefusal(e, `gh: ${login}`, login) : runRefusal(e) }; }
  }
  if (!claudeAccounts().some((a) => a.id === account)) return { refused: { outcome: "gone", error: "That Claude account isn't in Settings > Accounts any more" } };
  try { const who = await claudeIdentity(s.id, account, runOpts); return { identity: who.identity, via: { kind: "claude", account }, usage: who.usage }; }
  catch (e) { return { refused: runRefusal(e, viaLabel({ kind: "claude", account })) }; }
}

export async function identify({ ws, service, account, login, pending, now = Date.now(), runOpts = {} }) {
  const s = serviceOf(service);
  if (!s && plainWs(ws)) throw new ConnectorError("usage", `no service ${service}`);
  if (!plainWs(ws) || !pendingId(pending) || !(s?.via === "gh" ? ghLogin(login) : claudeAccountId(account)))
    throw new ConnectorError("usage", "identify needs --ws, --service, --account (or GitHub's --login) and --pending p-…");
  if (!s.ready) return { ok: false, outcome: "later", error: `${s.name} accounts can't be added here` };
  const who = await readIdentity(s, { account, login }, runOpts);
  if (who.refused) return { ok: false, ...who.refused };
  const p = { id: pending, service, via: who.via, identity: who.identity, at: now, expiresAt: now + PENDING_MS };
  const file = await withLock(() => {
    const f = prunePending(readConnections(ws), now);
    const next = { ...f, pending: [...f.pending.filter((x) => x.id !== pending), p] };
    writeConnections(ws, next);
    return next;
  });
  const same = file.connections.find((c) => c.service === service && identityMatches(c.identity, who.identity));
  return { ok: true, pending: { id: pending, service, via: p.via, identity: who.identity, suggested: suggestedName(file, p), already: same ? same.name : null, expiresAt: p.expiresAt }, usage: who.usage };
}

export async function add({ ws, pending, name, address = null, now = Date.now() }) {
  if (!plainWs(ws) || !pendingId(pending)) throw new ConnectorError("usage", "add needs --ws, --pending p-… and --name");
  return withLock(() => {
    const r = savePending(readConnections(ws), { pending, name, address, now, newId: newId("c") });
    if (r.error) return { ok: false, outcome: r.outcome, error: r.error };
    writeConnections(ws, r.file);
    return { ok: true, connection: { id: r.connection.id, name: r.connection.name, service: r.connection.service, identity: r.connection.identity } };
  });
}

export async function cancel({ ws, pending, now = Date.now() }) {
  if (!plainWs(ws) || !pendingId(pending)) throw new ConnectorError("usage", "cancel needs --ws and --pending p-…");
  return withLock(() => {
    const f = readConnections(ws);
    if (!f.pending.some((x) => x.id === pending)) return { ok: true, cancelled: false };
    writeConnections(ws, prunePending({ ...f, pending: f.pending.filter((x) => x.id !== pending) }, now));
    return { ok: true, cancelled: true };
  });
}

export async function rename({ ws, connection, name }) {
  if (!plainWs(ws) || !connId(connection)) throw new ConnectorError("usage", "rename needs --ws, --connection c-… and --name");
  return withLock(() => {
    const f = readConnections(ws);
    const c = f.connections.find((x) => x.id === connection);
    if (!c) return { ok: false, outcome: "gone", error: "That account isn't in this workspace any more" };
    const why = connectionNameProblem(name, f.connections, connection);
    if (why) return { ok: false, outcome: "name", error: why };
    writeConnections(ws, { ...f, connections: f.connections.map((x) => (x.id === connection ? { ...x, name: label(name, 40) } : x)) });
    return { ok: true };
  });
}

// What a read through a connection found wrong, written on it (Connectors then says what stopped and how to fix it).
async function noteRefusal(ws, c, e) {
  if (e instanceof GhError && (e.kind === "signed-out" || e.kind === "missing")) await markAttention(ws, c.id, c.via, ghRefusal(e, c.name, c.via.login).error).catch(() => {});
  if (e instanceof GhError && e.kind === "rate") await holdReads({ kind: "rate", ws, connection: c.id }).catch(() => {});
  if (e instanceof RunError && (e.kind === "signed-out" || e.kind === "not-authorized")) await markAttention(ws, c.id, c.via, runRefusal(e, c.name).error).catch(() => {});
  if (e instanceof RunError && e.kind === "plan") await holdReads({ kind: "plan", via: c.via, until: e.until ?? null }).catch(() => {});
  if (e instanceof RunError && e.kind === "rate") await holdReads({ kind: "rate", ws, connection: c.id }).catch(() => {});
}
// Another identity than the one added (or one Herdr can't be sure of): the connection is marked for attention. Returns why.
async function notTheSame(ws, c, me) {
  const why = mismatchWords(c, me);
  await markAttention(ws, c.id, c.via, why, { me });
  return why;
}

// The identity read again on a connection: the same identity marks it connected (and lifts its holds); another one, or
// a connector that doesn't answer, marks it for attention with why. Nothing is ever moved to another identity.
// confirm: the person says a Gmail account that sends as other addresses now is still the same mailbox. It's what the
// screen showed them (connfacts seenKey), and it's read once more: only that very answer is kept as the account's.
export async function check({ ws, connection, confirm = null, runOpts = {} }) {
  if (!plainWs(ws) || !connId(connection)) throw new ConnectorError("usage", "check needs --ws and --connection c-…");
  const c = readConnections(ws).connections.find((x) => x.id === connection);
  if (!c) return { ok: false, outcome: "gone", error: "That account isn't in this workspace any more" };
  if (confirm != null && (!c.seen || seenKey(c.seen) !== confirm)) return { ok: false, outcome: "changed", error: `What ${c.name}'s sent mail shows changed since: look at it again` };
  const expect = confirm != null ? { ...c.identity, senders: [...new Set([c.identity.user, ...c.seen.senders, ...c.identity.senders])], top: c.seen.top } : c.identity;
  let who;
  if (c.via.kind === "gh") {
    // gh signed out of that login: attention with the fix (gh auth login); never another login. Else GitHub's GET user
    // as that login, compared by the numeric user id.
    const gh = await ghStatus().catch(() => ({ installed: false, logins: [] }));
    if (!gh.logins.includes(c.via.login)) {
      const why = gh.installed ? ghSignedOut(c.via.login) : ghRefusal(new GhError("missing", "")).error;
      await markAttention(ws, c.id, c.via, why);
      return { ok: false, outcome: "attention", error: why };
    }
    try { who = { identity: ghIdentity((await github.identity(c.via.login, runOpts)).identity) }; }
    catch (e) { await noteRefusal(ws, c, e); return { ok: false, ...(e instanceof GhError ? ghRefusal(e, c.name, c.via.login) : runRefusal(e, c.name)) }; }
  } else {
    try { who = await claudeIdentity(c.service, c.via.account, runOpts, expect); }
    catch (e) { await noteRefusal(ws, c, e); return { ok: false, ...runRefusal(e, c.name) }; }
  }
  if (!identityMatches(who.identity, c.identity)) {
    const why = await notTheSame(ws, c, who.identity);
    return { ok: false, outcome: "identity", error: `${why}: nothing reads through it. ${who.identity.unsure ? "Confirm it's the same mailbox, or remove it" : "Remove it, or add that account under its own name"}` };
  }
  await markConnected(ws, c.id, c.via, confirm != null ? { identity: { ...c.identity, senders: expect.senders, top: expect.top } } : {});
  await liftHold({ via: c.via, ws, connection: c.id });
  return { ok: true, identity: who.identity };
}

// For Setup: the account's conversations and people matching the words, by name and id (never a message), from a run
// that also reads who the account is: another identity than the one added stops it with nothing listed.
// A search made in an always-on agent's setup, noted for what it cost when Claude ran for it, also one that failed. A line
// that can't be written never fails the search.
async function counting(ws, agent, runOpts, search) {
  if (agent == null) return search(runOpts);
  if (!plainWs(agent)) throw new ConnectorError("usage", "--agent is an agent's id");
  const used = [];
  try { return await search({ ...runOpts, onRun: (u) => used.push(u) }); }
  finally {
    if (used.length && plainWs(ws)) {
      try { appendUsage(ws, { kind: "setup", id: `s-${randomBytes(6).toString("hex")}`, ws, agent, source: null, runs: used.length, run: used.reduce(addUse, null) }); } catch { /* the search stands */ }
    }
  }
}

export const browse = ({ agent = null, runOpts = {}, ...o }) => counting(o.ws, agent, runOpts, (r) => listed({ ...o, runOpts: r }));
async function listed({ ws, connection, query = "", after = null, runOpts = {} }) {
  if (!plainWs(ws) || !connId(connection)) throw new ConnectorError("usage", "browse needs --ws and --connection c-…");
  const c = readConnections(ws).connections.find((x) => x.id === connection);
  if (!c) return { ok: false, outcome: "gone", error: "That account isn't in this workspace" };
  if (c.status !== "connected") return { ok: false, outcome: "attention", error: `${c.name} needs attention in Workspace settings > Connectors${c.why ? `: ${c.why}` : ""}` };
  if (!["slack", "github", "googlecalendar", "gmail"].includes(c.service)) return { ok: false, outcome: "later", error: `${serviceOf(c.service)?.name ?? "This service"} has no list here` };
  const from = after == null ? null : unpackNext(after, c.service);
  if (after != null && !from) throw new ConnectorError("usage", "browse --after takes the next an earlier browse of this account gave");
  if (c.service === "gmail") return browseGmail(ws, c, from, runOpts);
  if (c.service === "github") return browseGithub(ws, c, from, runOpts);
  if (c.service === "googlecalendar") return browseCalendar(ws, c, from, runOpts);
  if (!label(query, 80) && !from?.q) return { ok: false, outcome: "usage", error: "Type part of a channel's or a person's name, then Search" };
  let got;
  try { got = await slack.browse(c.via.account, { query: from?.q ?? query, after: from }, runOpts); }
  catch (e) { await noteRefusal(ws, c, e); const r = runRefusal(e, c.name); return { ok: false, outcome: r.outcome === "attention" ? "attention" : r.outcome, error: r.error }; }
  if (!identityMatches(got.me, c.identity)) {
    const why = await notTheSame(ws, c, got.me);
    return { ok: false, outcome: "identity", error: `${why}: nothing was listed` };
  }
  const q = label(from?.q ?? query, 80);
  const next = got.cursors.ch || got.cursors.us ? packNext({ s: "slack", q, ch: got.cursors.ch, us: got.cursors.us }) : null;
  // The workspace's address, from the account's own entry or the channels' links: kept on the connection, where every link of
  // what it reads is built from it. One that's known is only replaced by the account's own entry.
  const origin = await keepOrigin(ws, c, got.origin, got.own);
  return { ok: true, query: q, team: c.identity.team, teamName: c.identity.teamName, origin, me: { id: c.identity.user, name: c.identity.userName },
    channels: got.channels, users: got.users, missed: got.missed, next, more: Boolean(next), moreOf: { channels: Boolean(got.cursors.ch), users: Boolean(got.cursors.us) }, usage: got.usage };
}

// The address of a Slack account's workspace: the one it has, else the one found now, kept. own: found in the account's own
// entry, so it's surely its own, and replaces another one (a workspace can change its address).
async function keepOrigin(ws, c, found, own = false) {
  const had = c.identity.origin ?? null;
  if (!found || found === had || (had && !own)) return had;
  await withLock(() => {
    const f = readConnections(ws);
    writeConnections(ws, { ...f, connections: f.connections.map((x) => (x.id === c.id && identityMatches(x.identity, c.identity) && (own || !x.identity.origin) ? { ...x, identity: { ...x.identity, origin: found } } : x)) });
  });
  return found;
}

// What picked people and pasted links open on a Slack account, for Setup: { ok, talks: [{ ask, id, kind, name? }], missing:
// [{ ask, why }], handles { "<person id>": "avery" }, origin, own }, after checking it's still the verified account. While the
// workspace's address isn't known (just added, no search yet), or it's asked for again (own), the same run looks the account's
// own name up for it: a DM's links and a pasted one are judged by it (own in the answer: it was found there).
export const talks = ({ agent = null, runOpts = {}, ...o }) => counting(o.ws, agent, runOpts, (r) => opened({ ...o, runOpts: r }));
async function opened({ ws, connection, ids = "", handles = "", own = false, runOpts = {} }) {
  if (!plainWs(ws) || !connId(connection)) throw new ConnectorError("usage", "talks needs --ws and --connection c-…");
  const c = readConnections(ws).connections.find((x) => x.id === connection && x.service === "slack");
  if (!c) return { ok: false, outcome: "gone", error: "That account isn't in this workspace" };
  if (c.status !== "connected") return { ok: false, outcome: "attention", error: `${c.name} needs attention in Workspace settings > Connectors${c.why ? `: ${c.why}` : ""}` };
  const split = (v) => String(v).split(",").map((x) => x.trim()).filter(Boolean);
  let got;
  try { got = await slack.talks(c.via.account, { ids: split(ids), handles: split(handles), find: c.identity.origin && !own ? null : c.identity.userName }, runOpts); }
  catch (e) { await noteRefusal(ws, c, e); const r = runRefusal(e, c.name); return { ok: false, outcome: r.outcome, error: r.error }; }
  if (!identityMatches(got.me, c.identity)) {
    const why = await notTheSame(ws, c, got.me);
    return { ok: false, outcome: "identity", error: `${why}: nothing was looked up` };
  }
  return { ok: true, talks: got.talks, missing: got.missing, handles: got.handles, origin: await keepOrigin(ws, c, got.origin, true), own: Boolean(got.origin), usage: got.usage };
}

// GitHub's list for Setup: who the login is (the same user id as added, else nothing is listed), then one page of the
// repositories it can see, by name and id (never a pull request). gh's active account isn't touched.
async function browseGithub(ws, c, from, runOpts) {
  let got;
  try { got = await github.repos(c.via.login, { page: from?.p ?? 1, expect: c.identity.user }, runOpts); }
  catch (e) {
    await noteRefusal(ws, c, e);
    if (e instanceof GhError && e.kind === "no_permission") return { ok: false, outcome: "no_permission", error: `GitHub refused ${c.name}'s list of repositories (missing permission)` };
    return { ok: false, ...(e instanceof GhError ? ghRefusal(e, c.name, c.via.login) : runRefusal(e, c.name)) };
  }
  const me = ghIdentity(got.me);
  if (!identityMatches(me, c.identity)) {
    const why = await notTheSame(ws, c, me);
    return { ok: false, outcome: "identity", error: `${why}: nothing was listed` };
  }
  const next = got.more ? packNext({ s: "github", p: got.page + 1 }) : null;
  return { ok: true, service: "github", me: { id: me.user, name: me.userName }, repos: got.repos, next, more: Boolean(next), complete: !next };
}

// Google Calendar's list for Setup: one read run that reads who the account is (the same address as added, else nothing
// is listed), then its calendars by name, id and zone (never an event). The primary calendar is the account's address.
async function browseCalendar(ws, c, from, runOpts) {
  let got;
  try { got = await calendar.browse(c.via.account, { after: from?.t ?? null }, runOpts); }
  catch (e) { await noteRefusal(ws, c, e); return { ok: false, ...runRefusal(e, c.name) }; }
  if (!identityMatches(got.me, c.identity)) {
    const why = await notTheSame(ws, c, got.me);
    return { ok: false, outcome: "identity", error: `${why}: nothing was listed` };
  }
  const next = got.next ? packNext({ s: "googlecalendar", t: got.next }) : null;
  return { ok: true, service: "googlecalendar", me: { id: c.identity.user, name: c.identity.userName }, timeZone: got.timeZone, calendars: got.calendars, freeBusy: 0,
    next, more: Boolean(next), complete: !next, usage: got.usage };
}

// Gmail's list for Setup: one read run that reads who the account is (the same address as added, else nothing is
// listed), then its labels by name and id (list_labels answers them all at once; a run carries gmail.LABELS_PAGE of
// them, and next goes on from there; never a message). Labels a watch can't select (Drafts, Spam, Trash, Unread, Chat,
// or a name no search can name) are left out.
async function browseGmail(ws, c, from, runOpts) {
  let got;
  try { got = await gmail.browse(c.via.account, { expect: c.identity, from: from?.o ?? 0 }, runOpts); }
  catch (e) { await noteRefusal(ws, c, e); return { ok: false, ...runRefusal(e, c.name) }; }
  if (!identityMatches(got.me, c.identity)) {
    const why = await notTheSame(ws, c, got.me);
    return { ok: false, outcome: "identity", error: `${why}: nothing was listed` };
  }
  const next = got.next != null ? packNext({ s: "gmail", o: got.next }) : null;
  return { ok: true, service: "gmail", me: { id: c.identity.user, name: c.identity.userName }, labels: got.labels, next, more: Boolean(next), complete: !next, usage: got.usage };
}

// Where a list stopped, for browse --after: "n1." and base64url JSON { s: service, q: the words, ch, us: the searches'
// cursors } (GitHub: { s, p: the next page }; Google Calendar: { s, t: Google's page token }). Read back only for the same
// service; anything else is no position. Never what was listed: other programs can read a command line.
export const packNext = (o) => `n1.${Buffer.from(JSON.stringify(o)).toString("base64url")}`;
export function unpackNext(v, service) {
  if (typeof v !== "string" || !/^n1\.[A-Za-z0-9_-]{4,4000}$/.test(v)) return null;
  let o;
  try { o = JSON.parse(Buffer.from(v.slice(3), "base64url").toString("utf8")); } catch { return null; }
  if (!o || typeof o !== "object" || Array.isArray(o) || o.s !== service) return null;
  const cur = (x) => x == null || (typeof x === "string" && x.length > 0 && x.length <= 1200 && !/[\u0000-\u001f]/.test(x));
  if (service === "slack") return cur(o.us) && cur(o.ch) && (o.us || o.ch) && label(o.q, 80) ? { q: label(o.q, 80), us: o.us ?? null, ch: o.ch ?? null } : null;
  if (service === "github") return Number.isInteger(o.p) && o.p >= 2 && o.p <= 50 ? { p: o.p } : null;
  if (service === "googlecalendar") return cur(o.t) && o.t ? { t: o.t } : null;
  if (service === "gmail") return Number.isInteger(o.o) && o.o > 0 && o.o < 10000 ? { o: o.o } : null;
  return null;
}

// Remove from workspace: the connection leaves this workspace at once (under the lock, so no read starts from it and a
// read already running is dropped before it's saved: the runner looks at the connection again). Its connector stays
// authorized in claude.ai (removed there, by the person). Other connections aren't touched.
export async function disconnect({ ws, connection }) {
  if (!plainWs(ws) || !connId(connection)) throw new ConnectorError("usage", "disconnect needs --ws and --connection c-…");
  const c = await withLock(() => {
    const f = readConnections(ws);
    const hit = f.connections.find((x) => x.id === connection) ?? null;
    if (hit) writeConnections(ws, { ...f, connections: f.connections.filter((x) => x.id !== connection) });
    return hit;
  });
  if (!c) return { ok: false, outcome: "gone", error: "That account isn't in this workspace any more" };
  await liftHold({ ws, connection });
  return { ok: true, removed: true };
}

const OPS = { status, identify, add, cancel, rename, browse, talks, check, disconnect, sweep, preview, answer };

async function main() {
  let o;
  try { o = parse(process.argv.slice(2)); } catch (e) { process.stdout.write(JSON.stringify({ ok: false, outcome: "usage", error: e.message }) + "\n"); process.exit(2); }
  const agent = knownAgent().agent;
  if (agent) { process.stdout.write(JSON.stringify({ ok: false, outcome: "refused", error: `Connectors are set up by the person in Herdr, not by agents (this runs under ${agent})` }) + "\n"); process.exit(5); }
  const fn = OPS[o.op];
  if (!fn) { process.stdout.write(JSON.stringify({ ok: false, outcome: "usage", error: `no operation ${o.op ?? ""} (${Object.keys(OPS).join(", ")})` }) + "\n"); process.exit(2); }
  try {
    const r = await fn(o);
    process.stdout.write(JSON.stringify(r) + "\n");
  } catch (e) {
    const kind = e instanceof ConnectorError || e instanceof RunError ? e.kind : "failed";
    const msg = e instanceof ConnectorError || e instanceof RunError ? e.message : "The connector stopped on an error in Herdr";
    process.stdout.write(JSON.stringify({ ok: false, outcome: kind, error: msg }) + "\n");
    process.exit(kind === "usage" ? 2 : 0);
  }
}

export const services = () => SERVICES.map((s) => ({ id: s.id, name: s.name, ready: s.ready, via: s.via }));
const self = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && self(fileURLToPath(import.meta.url)) === self(process.argv[1])) main();
