// Workspace connectors' operations, for Herdr's own screens (the switcher's connectors.js runs them): one JSON line
// on stdout, never a key, a token, a sign-in link or a provider's raw answer. They're the person's: run under an agent
// (vault caller.js knownAgent), every one is refused, as herdr-ws-secret copy is. Agents get connector data only
// through an approved always-on source, or a lookup the person allows once (herdr-ws-connector request, lookup.js).
//
//   node cli.js status
//   node cli.js verify                                   the key in Secrets is a working key of the same project
//   node cli.js connect --ws W --service slack|github|googlecalendar|gmail --attempt a-… [--for c-…]   a sign-in for W: the link opened in the
//                                                        browser here (--for: Reconnect that account, same identity only)
//   node cli.js finish  --ws W --attempt a-… [--wait S]  waits (S seconds at most) for that sign-in, verifies it, saves it
//   node cli.js cancel  --ws W --attempt a-…             the sign-in taken back; W's connections untouched
//   node cli.js rename  --ws W --connection c-… --name N
//   node cli.js browse  --ws W --connection c-… [--after N]   Slack: channels and people; GitHub: repositories; Google
//                                                        Calendar: calendars; Gmail: labels (names and ids, never a
//                                                        message, a pull request or an event). An answer that stops
//                                                        short names where to go on (next); --after next lists on.
//   node cli.js disconnect --ws W --connection c-…       off here at once, then Composio asked to revoke the sign-in
//   node cli.js revoke  --ws W --connection c-…          that revocation tried again (access here stays off)
//   node cli.js sweep   --ws W --boot B [--elsewhere rq-…=W2,…]   one-time lookups (lookup.js): new requests shown by this window,
//   node cli.js preview --ws W --request rq-… --connection c-…        the account the person picked, checked, and the
//   node cli.js answer  --ws W --request rq-… --decision allow|deny|dismiss|narrow [--limit N] [--shown S]   resource found; the answer
//
// Exit 0 with { ok: true, … } or { ok: false, outcome, error }; 2 a usage mistake; 5 refused (run by an agent).
import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  SERVICES, serviceOf, scopesOf, ATTEMPT_MS, GITHUB_ORIGIN, GOOGLECALENDAR_ORIGIN, GMAIL_ORIGIN, GOOGLE_EMAIL, gmailLabelOk, composioUser, bindingOf, projectView, finishAttempt, connectionNameProblem,
  identityMatches, identityLabel, attemptId, connId, plainWs, label, accessOf,
} from "../connfacts.js";
import { client, ComposioError, listIn } from "./composio.js";
import {
  ConnectorError, withLock, readProject, writeProject, ensureProject, readConnections, writeConnections, newId, projectNow, projectKey,
  markExpired, liftHold,
} from "./store.js";
import { knownAgent } from "../vault/caller.js";
import { sweep, preview, answer } from "./lookup.js";

const TOOLKIT = { slack: "slack", github: "github", googlecalendar: "googlecalendar", gmail: "gmail" };
// Where an auth config takes its scopes: Slack's user token scopes, GitHub's and Google's OAuth scopes.
const SCOPE_FIELD = { slack: "user_scopes", github: "scopes", googlecalendar: "scopes", gmail: "scopes" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parse(argv) {
  const o = { op: argv[0] ?? null };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i], v = argv[i + 1];
    if (!/^--(ws|service|attempt|connection|name|wait|for|after|request|decision|limit|boot|who|elsewhere|shown)$/.test(a) || v === undefined) throw new ConnectorError("usage", `doesn't know ${a}`);
    o[a.slice(2)] = v; i++;
  }
  return o;
}

// The Slack identity an account signs in as (SLACK_TEST_AUTH): { team, teamName, user, userName, origin }.
export async function slackIdentity(api, account) {
  const d = await api.tool("SLACK_TEST_AUTH", account, {});
  if (!d || d.ok === false) throw new ConnectorError("identity", "Slack didn't say which account this is");
  const origin = String(d.url ?? "").replace(/\/+$/, "").toLowerCase();
  return { team: String(d.team_id ?? ""), teamName: label(d.team) || String(d.team_id ?? ""), user: String(d.user_id ?? ""), userName: label(d.user) || String(d.user_id ?? ""),
    origin: /^https:\/\/[a-z0-9-]+\.slack\.com$/.test(origin) ? origin : null };
}

// The GitHub identity an account signs in as (GITHUB_GET_THE_AUTHENTICATED_USER): its numeric id (stable through a
// login rename) and login, in the connections' identity shape.
export async function githubIdentity(api, account) {
  const d = await api.tool("GITHUB_GET_THE_AUTHENTICATED_USER", account, {});
  const u = d && typeof d === "object" && d.login ? d : d?.user ?? d?.details ?? null;
  const id = String(u?.id ?? ""), login = String(u?.login ?? "");
  if (!/^[1-9][0-9]{0,14}$/.test(id) || !/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(login)) throw new ConnectorError("identity", "GitHub didn't say which account this is");
  return { team: "github.com", teamName: "GitHub", user: id, userName: login, origin: GITHUB_ORIGIN };
}
// The Google account a Google Calendar sign-in is (GOOGLECALENDAR_GET_CALENDAR on "primary"): the primary calendar's
// id is the account's address. Also its time zone, for the screens (not part of the identity).
const objectWith = (d, k) => [d, d?.calendar, d?.details, d?.response_data, d?.data].find((x) => x && typeof x === "object" && !Array.isArray(x) && x[k] != null) ?? null;
export async function calendarIdentity(api, account) {
  const d = await api.tool("GOOGLECALENDAR_GET_CALENDAR", account, { calendar_id: "primary" });
  const c = objectWith(d, "id");
  const email = String(c?.id ?? "").toLowerCase();
  if (!GOOGLE_EMAIL.test(email)) throw new ConnectorError("identity", "Google didn't say which account this is");
  return { team: "google.com", teamName: "Google", user: email, userName: email, origin: GOOGLECALENDAR_ORIGIN, timeZone: typeof c.timeZone === "string" ? c.timeZone.slice(0, 64) : null };
}
// The Google account a Gmail sign-in is (GMAIL_GET_PROFILE for "me"): its address.
export async function gmailIdentity(api, account) {
  const d = await api.tool("GMAIL_GET_PROFILE", account, { user_id: "me" });
  const p = objectWith(d, "emailAddress");
  const email = String(p?.emailAddress ?? "").toLowerCase();
  if (!GOOGLE_EMAIL.test(email)) throw new ConnectorError("identity", "Google didn't say which account this is");
  return { team: "google.com", teamName: "Google", user: email, userName: email, origin: GMAIL_ORIGIN };
}
// Who an account of a service signs in as.
export const identityFor = (api, service, account) => (service === "github" ? githubIdentity(api, account)
  : service === "googlecalendar" ? calendarIdentity(api, account) : service === "gmail" ? gmailIdentity(api, account) : slackIdentity(api, account));

// The Composio account is this workspace's, in this project, active: else ConnectorError (nothing read).
export async function checkAccount(api, project, ws, service, account) {
  let a;
  try { a = await api.account(account); }
  catch (e) {
    if (e instanceof ComposioError && e.kind === "not_found") throw new ConnectorError("other-project", "Composio doesn't know this account in the project the key in Secrets belongs to: nothing was read");
    throw e;
  }
  if (a.user && a.user !== composioUser(project.install, ws)) throw new ConnectorError("identity", "This account belongs to another workspace's sign-in: nothing was read");
  if (a.authConfig && project.authConfigs[service] && a.authConfig !== project.authConfigs[service]) throw new ConnectorError("identity", "This account was made under another auth config: nothing was read");
  return a;
}

// --- the operations ---

export async function status() {
  return { ok: true, project: projectView(projectNow()), services: SERVICES.map((s) => ({ id: s.id, name: s.name, ready: s.ready })) };
}

// The key in Secrets is checked with Composio: a key it refuses is invalid; a project without the auth configs the
// connections were made with is another project. Either stops every read until a working key of the same project is back.
export async function verify({ fetchFn } = {}) {
  const k = projectKey({ allowUnverified: true });
  const api = client({ key: k.value, fetchFn });
  const project0 = readProject();
  const configs = Object.values(project0?.authConfigs ?? {});
  let state = null, why = "";
  try {
    if (configs.length) { for (const id of configs) await api.getAuthConfig(id); }
    else await api.listAuthConfigs();
  } catch (e) {
    if (!(e instanceof ComposioError)) throw e;
    if (e.kind === "unauthorized") { state = "invalid"; why = "it may have been revoked or mistyped"; }
    else if (e.kind === "not_found") state = "other-project";
    else return { ok: false, outcome: "unreachable", error: e.message };
  }
  await withLock(() => {
    const p = ensureProject();
    if (state) Object.assign(p, { state, why, stateKey: { createdAt: k.entry.createdAt ?? null, updatedAt: k.entry.updatedAt ?? null } });
    else { delete p.state; delete p.why; delete p.stateKey; p.secret = bindingOf(k.entry); p.verifiedAt = Date.now(); }
    writeProject(p);
  });
  // Check again also lifts a hold on the project's allowance: the next scheduled read tries once more.
  if (!state) await liftHold({ project: true });
  return { ok: !state, project: projectView(projectNow()), ...(state ? { outcome: state, error: projectNow().words } : {}) };
}

// A sign-in for ws: registered first (so it belongs to ws whatever is on screen later), then the link made and
// opened in the browser here. The same attempt id twice does nothing the second time.
export async function connect({ ws, service, attempt, for: target = null, fetchFn, open = openUrl, now = Date.now() }) {
  if (!plainWs(ws) || !attemptId(attempt)) throw new ConnectorError("usage", "connect needs --ws and --attempt a-…");
  if (target != null && !connId(target)) throw new ConnectorError("usage", "--for is a connection c-…");
  if (target) {
    // Reconnect: the service is the connection's own; it must still be connected (or expired) here.
    const c = readConnections(ws).connections.find((x) => x.id === target);
    if (!c) return { ok: false, outcome: "gone", error: "That account isn't connected in this workspace any more" };
    service = c.service;
  }
  const s = serviceOf(service);
  if (!s) throw new ConnectorError("usage", `no service ${service}`);
  if (!s.ready) return { ok: false, outcome: "later", error: `${s.name} connects in a later update` };
  const k = projectKey();
  const fresh = await withLock(() => {
    const f = readConnections(ws);
    if (f.done.includes(attempt) || f.attempts.some((a) => a.id === attempt)) return false;
    writeConnections(ws, { ...f, attempts: [...f.attempts, { id: attempt, service, account: null, for: target, startedAt: now, expiresAt: now + ATTEMPT_MS }] });
    ensureProject();
    return true;
  });
  if (!fresh) return { ok: true, already: true };
  const api = client({ key: k.value, fetchFn });
  const drop = () => withLock(() => { const f = readConnections(ws); writeConnections(ws, { ...f, attempts: f.attempts.filter((a) => a.id !== attempt) }); });
  let link;
  try {
    let project = readProject();
    if (!project.authConfigs[service]) {
      const id = await api.createAuthConfig(TOOLKIT[service], scopesOf(service), `Herdr ${s.name} (read-only)`, SCOPE_FIELD[service]);
      project = await withLock(() => { const p = ensureProject(); if (!p.authConfigs[service]) { p.authConfigs[service] = id; writeProject(p); } return p; });
    }
    // The first use of a key binds it: later a different key under any name has to be verified first.
    if (!project.secret) await withLock(() => { const p = ensureProject(); if (!p.secret) { p.secret = bindingOf(k.entry); p.verifiedAt = Date.now(); writeProject(p); } });
    link = await api.link({ authConfig: project.authConfigs[service], user: composioUser(project.install, ws) });
  } catch (e) {
    await drop();
    if (e instanceof ComposioError) return { ok: false, outcome: e.kind, error: e.message };
    throw e;
  }
  // Cancelled while the link was being made: the account is taken back and nothing opens.
  const kept = await withLock(() => {
    const f = readConnections(ws);
    const a = f.attempts.find((x) => x.id === attempt);
    if (!a) return false;
    a.account = link.account;
    if (link.expiresAt && link.expiresAt < a.expiresAt) a.expiresAt = link.expiresAt;
    writeConnections(ws, f);
    return a;
  });
  if (!kept) { await api.deleteAccount(link.account).catch(() => {}); return { ok: false, outcome: "cancelled", error: "The sign-in was cancelled" }; }
  const opened = await open(link.url);
  return { ok: true, attempt, expiresAt: kept.expiresAt, opened };
}

// Waits for a sign-in started in ws, then saves it there, once. The workspace comes from the attempt's own file,
// never the screen; only an active account under ws's Composio user and this project's auth config, whose identity
// the service names, is connected.
export async function finish({ ws, attempt, wait = 600, fetchFn, nowFn = Date.now, pollMs = 3000 }) {
  if (!plainWs(ws) || !attemptId(attempt)) throw new ConnectorError("usage", "finish needs --ws and --attempt a-…");
  const k = projectKey();
  const api = client({ key: k.value, fetchFn });
  const until = nowFn() + Math.max(0, Number(wait) || 0) * 1000;
  const end = async (outcome, error, account) => {
    await withLock(() => { const f = readConnections(ws); writeConnections(ws, { ...f, attempts: f.attempts.filter((a) => a.id !== attempt), done: f.done.includes(attempt) ? f.done : [...f.done, attempt].slice(-50) }); });
    if (account) await api.deleteAccount(account).catch(() => {});
    return { ok: false, outcome, error };
  };
  for (;;) {
    const f = readConnections(ws);
    if (f.done.includes(attempt)) return { ok: false, outcome: "done", error: "This sign-in already finished" };
    const a = f.attempts.find((x) => x.id === attempt);
    if (!a) return { ok: false, outcome: "gone", error: "This sign-in was cancelled" };
    if (nowFn() >= a.expiresAt) return end("expired", "The sign-in wasn't finished in 10 minutes. Nothing changed: connect again to try once more.", a.account);
    if (a.account) {
      let acc;
      try { acc = await checkAccount(api, readProject(), ws, a.service, a.account); }
      catch (e) {
        if (e instanceof ConnectorError) return end("mismatch", e.message, null);
        if (e instanceof ComposioError && e.kind !== "unreachable" && e.kind !== "rate") return { ok: false, outcome: e.kind, error: e.message };
        acc = null;
      }
      if (acc?.status === "ACTIVE") {
        let identity;
        try { identity = await identityFor(api, a.service, a.account); }
        catch (e) { if (e instanceof ComposioError || e instanceof ConnectorError) return end("identity", `The sign-in finished but ${serviceOf(a.service)?.name ?? "the service"} didn't say which account it is (${e.message}): nothing was connected`, a.account); throw e; }
        const access = accessOf(acc.authConfig || readProject()?.authConfigs?.[a.service], scopesOf(a.service));
        const r = await withLock(() => {
          const f2 = readConnections(ws);
          const out = finishAttempt(f2, { attempt, account: a.account, identity, now: nowFn(), newId: newId("c"), access });
          if (out.error) return out;
          writeConnections(ws, out.file);
          return out;
        });
        // A Reconnect that signed in as someone else: nothing changes, that account is taken back.
        if (r.error && r.outcome === "other-account") return end("other-account", r.error, a.account);
        if (r.error) return { ok: false, outcome: r.outcome ?? "gone", error: r.error };
        // The account it replaced (an expired sign-in) is taken back at Composio; its rate limit goes with it.
        if (r.oldAccount) await api.deleteAccount(r.oldAccount).catch(() => {});
        if (r.reused) await liftHold({ ws, connection: r.connection.id });
        return { ok: true, connection: { id: r.connection.id, name: r.connection.name, service: r.connection.service, identity: r.connection.identity }, reused: r.reused, accessChanged: r.accessChanged };
      }
      if (acc && ["FAILED", "EXPIRED", "REVOKED", "INACTIVE", "DELETED"].includes(acc.status)) return end("failed", "The sign-in didn't complete in the browser. Nothing changed.", a.account);
    }
    if (nowFn() + pollMs > until) return { ok: false, outcome: "waiting", error: "Still waiting for the sign-in in the browser" };
    await sleep(pollMs);
  }
}

export async function cancel({ ws, attempt, fetchFn }) {
  if (!plainWs(ws) || !attemptId(attempt)) throw new ConnectorError("usage", "cancel needs --ws and --attempt a-…");
  const a = await withLock(() => {
    const f = readConnections(ws);
    const hit = f.attempts.find((x) => x.id === attempt) ?? null;
    writeConnections(ws, { ...f, attempts: f.attempts.filter((x) => x.id !== attempt), done: f.done.includes(attempt) ? f.done : [...f.done, attempt].slice(-50) });
    return hit;
  });
  if (a?.account) {
    try { const k = projectKey(); await client({ key: k.value, fetchFn }).deleteAccount(a.account); } catch { /* the attempt is gone here either way */ }
  }
  return { ok: true, cancelled: Boolean(a) };
}

export async function rename({ ws, connection, name }) {
  if (!plainWs(ws) || !connId(connection)) throw new ConnectorError("usage", "rename needs --ws, --connection c-… and --name");
  return withLock(() => {
    const f = readConnections(ws);
    const c = f.connections.find((x) => x.id === connection);
    if (!c) return { ok: false, outcome: "gone", error: "That account isn't connected here any more" };
    const why = connectionNameProblem(name, f.connections, connection);
    if (why) return { ok: false, outcome: "name", error: why };
    writeConnections(ws, { ...f, connections: f.connections.map((x) => (x.id === connection ? { ...x, name: label(name, 40) } : x)) });
    return { ok: true };
  });
}

// For Setup: the account's channels and people, by name and id (never a message), after checking it's still the
// verified account it was connected as. The same shape as the direct Slack reader's --browse.
export async function browse({ ws, connection, after = null, fetchFn }) {
  if (!plainWs(ws) || !connId(connection)) throw new ConnectorError("usage", "browse needs --ws and --connection c-…");
  const c = readConnections(ws).connections.find((x) => x.id === connection);
  if (!c) return { ok: false, outcome: "gone", error: "That account isn't connected in this workspace" };
  // Where an earlier answer stopped (its next): only this service's own, else nothing is read.
  const from = after == null ? null : unpackNext(after, c.service);
  if (after != null && !from) throw new ConnectorError("usage", "browse --after takes the next an earlier browse of this account gave");
  const k = projectKey();
  const api = client({ key: k.value, fetchFn });
  try {
    const acc = await checkAccount(api, readProject(), ws, c.service, c.account);
    if (acc.status !== "ACTIVE") { await markExpired(ws, c.id, c.account); return { ok: false, outcome: "expired", error: `${c.name}'s sign-in is no longer active: Reconnect it in Workspace settings > Connectors` }; }
    const id = await identityFor(api, c.service, c.account);
    if (!identityMatches(id, c.identity)) return { ok: false, outcome: "identity", error: `${c.name} now signs in as ${identityLabel({ service: c.service, identity: id })}, not the account it was connected as: nothing was listed` };
    if (c.service === "github") return await githubRepos(api, c, from);
    if (c.service === "googlecalendar") return await calendarList(api, c, id.timeZone, from);
    if (c.service === "gmail") return await gmailLabels(api, c);
    // Slack: users and channels each go on from their own cursor (--after: only what was left; DMs come whole the first time).
    const pages = async (slug, args, key, max, start) => {
      const out = [];
      let cursor = start ?? null;
      for (let i = 0; i < max; i++) {
        const d = await api.tool(slug, c.account, { ...args, ...(cursor ? { cursor } : {}) });
        if (d?.ok === false) return { items: out, cursor: null, error: String(d.error ?? "refused").replace(/[^a-z0-9_]/gi, "").slice(0, 40) };
        out.push(...(Array.isArray(d?.[key]) ? d[key] : []));
        cursor = d?.response_metadata?.next_cursor || null;
        if (!cursor) break;
      }
      return { items: out, cursor };
    };
    const missingScopes = [];
    const users = [];
    const none = { items: [], cursor: null };
    const u = from && !from.us ? none : await pages("SLACK_LIST_ALL_USERS", { limit: 200 }, "members", 5, from?.us);
    if (u.error) missingScopes.push("users:read");
    for (const m of u.items) {
      if (!m || m.deleted || m.is_bot || m.id === "USLACKBOT" || !/^[UW][A-Z0-9]{6,}$/.test(String(m.id))) continue;
      users.push({ id: m.id, name: label(m.name), displayName: label(m.profile?.display_name || m.profile?.real_name || m.real_name || m.name || m.id) });
      if (users.length >= 1000) break;
    }
    const nameOf = new Map(users.map((x) => [x.id, x.displayName]));
    const channels = [];
    const ch = from && !from.ch ? none : await pages("SLACK_LIST_ALL_CHANNELS", { types: "public_channel,private_channel", exclude_archived: true, limit: 200 }, "channels", 5, from?.ch);
    if (ch.error) missingScopes.push("channels:read");
    for (const x of ch.items) {
      if (!x || !/^[CG][A-Z0-9]{6,}$/.test(String(x.id)) || channels.length >= 1000) continue;
      channels.push({ id: x.id, name: label(x.name) || x.id, kind: x.is_private || x.is_group ? "private" : "public", member: Boolean(x.is_member) });
    }
    const dm = from ? none : await pages("SLACK_LIST_ALL_CHANNELS", { types: "im", exclude_archived: true, limit: 200 }, "channels", 2);
    if (dm.error) missingScopes.push("im:read");
    for (const x of dm.items) {
      if (!x || !/^D[A-Z0-9]{6,}$/.test(String(x.id)) || channels.length >= 1000 || x.user === "USLACKBOT") continue;
      const who = /^[UW][A-Z0-9]{6,}$/.test(String(x.user ?? "")) ? x.user : null;
      channels.push({ id: x.id, name: `DM: ${(who && nameOf.get(who)) || who || x.id}`, kind: "dm", member: true, ...(who ? { user: who } : {}) });
    }
    const next = u.cursor || ch.cursor ? packNext({ s: "slack", us: u.cursor || null, ch: ch.cursor || null }) : null;
    return { ok: true, team: c.identity.team, teamName: c.identity.teamName, origin: c.identity.origin, me: { id: c.identity.user, name: c.identity.userName }, channels, users, missingScopes, next, more: Boolean(next) };
  } catch (e) {
    if (e instanceof ConnectorError || e instanceof ComposioError) return listRefusal(e, c) ?? { ok: false, outcome: e.kind, error: e.message };
    throw e;
  }
}

// Where a list stopped, for browse --after: "n1." and base64url JSON { s: service, … } (a provider's page cursor or
// number, never anything of the account's). Read back only for the same service; anything else is no position.
export const packNext = (o) => `n1.${Buffer.from(JSON.stringify(o)).toString("base64url")}`;
export function unpackNext(v, service) {
  if (typeof v !== "string" || !/^n1\.[A-Za-z0-9_-]{4,2400}$/.test(v)) return null;
  let o;
  try { o = JSON.parse(Buffer.from(v.slice(3), "base64url").toString("utf8")); } catch { return null; }
  if (!o || typeof o !== "object" || Array.isArray(o) || o.s !== service) return null;
  const cur = (x) => x == null || (typeof x === "string" && x.length > 0 && x.length <= 1200 && !/[\u0000-\u001f]/.test(x));
  if (service === "slack") return cur(o.us) && cur(o.ch) && (o.us || o.ch) ? { us: o.us ?? null, ch: o.ch ?? null } : null;
  if (service === "github") return Number.isInteger(o.page) && o.page >= 2 && o.page <= 1000 ? { page: o.page } : null;
  if (service === "googlecalendar") return cur(o.t) && o.t ? { t: o.t } : null;
  return null;
}
// A list the account refused: missing permission and a rate limit each said as such (Setup gives each its own way
// back); anything else is left to the caller.
const PERMISSION = /forbidden|\b403\b|permission|insufficient|not accessible|access_denied|access denied|missing_scope|saml/i;
function listRefusal(e, c) {
  if (!(e instanceof ComposioError && e.kind === "tool")) return null;
  const what = { github: "repositories", googlecalendar: "calendars", gmail: "labels" }[c.service] ?? "conversations";
  if (/rate.?limit|quota|\b429\b|too many requests/i.test(e.message)) return { ok: false, outcome: "rate", error: `${c.name} is being asked too often just now: list its ${what} again in a few minutes` };
  if (PERMISSION.test(e.message)) return { ok: false, outcome: "no_permission", error: `${c.name} didn't allow listing its ${what} (missing permission)` };
  return null;
}

// A GitHub account's repositories for Setup: full name, numeric id and whether it's private, never a pull request.
// GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER, 100 a page, 10 pages an answer; next goes on from the page after.
export async function githubRepos(api, c, from = null) {
  const repos = [];
  let next = null;
  const first = from?.page ?? 1;
  for (let page = first; page < first + 10; page++) {
    let d;
    try { d = await api.tool("GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER", c.account, { per_page: 100, page, sort: "full_name" }); }
    catch (e) { if (e instanceof ComposioError && e.kind === "tool" && repos.length) { next = { s: "github", page }; break; } throw e; }
    const list = listIn(d, ["repositories"]) ?? [];
    for (const r of list) {
      const id = String(r?.id ?? ""), full = String(r?.full_name ?? "");
      if (!/^[1-9][0-9]{0,14}$/.test(id) || !/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(full)) continue;
      repos.push({ id, name: full, private: Boolean(r.private), archived: Boolean(r.archived) });
    }
    if (list.length < 100) break;
    if (page === first + 9) next = { s: "github", page: page + 1 };
  }
  const n = next ? packNext(next) : null;
  return { ok: true, service: "github", me: { id: c.identity.user, name: c.identity.userName }, repos, next: n, more: Boolean(n) };
}

// A Google account's calendars for Setup: id, name, its time zone and whether it's the primary one, never an event.
// GOOGLECALENDAR_LIST_CALENDARS, 250 a page, 4 pages an answer; next goes on from Google's page token. A
// free/busy-only calendar is left out (no titles to read) and counted.
export const CALENDAR_ID = /^[A-Za-z0-9._%+#-]{1,200}@[A-Za-z0-9.-]{1,200}$/;
export async function calendarList(api, c, timeZone, from = null) {
  const calendars = [];
  let more = false, freeBusy = 0, token = from?.t ?? null;
  for (let page = 1; page <= 4; page++) {
    const d = await api.tool("GOOGLECALENDAR_LIST_CALENDARS", c.account, { max_results: 250, ...(token ? { page_token: token } : {}) });
    const list = listIn(d, ["items", "calendars"]) ?? [];
    for (const x of list) {
      const id = String(x?.id ?? "");
      if (!CALENDAR_ID.test(id) || x.deleted) continue;
      if (x.accessRole === "freeBusyReader") { freeBusy++; continue; }
      calendars.push({ id, name: label(x.summaryOverride || x.summary) || id, primary: Boolean(x.primary) || id.toLowerCase() === c.identity.user, timeZone: typeof x.timeZone === "string" ? x.timeZone.slice(0, 64) : null });
    }
    token = d?.nextPageToken ?? d?.next_page_token ?? null;
    if (!token) break;
    if (page === 4) more = true;
  }
  const next = more && token ? packNext({ s: "googlecalendar", t: String(token) }) : null;
  return { ok: true, service: "googlecalendar", me: { id: c.identity.user, name: c.identity.userName }, timeZone, calendars, freeBusy, next, more: Boolean(next) };
}

// A Gmail account's labels for Setup: id, name and whether it's one of Gmail's own (Inbox, Starred…), never a message
// or a count. GMAIL_LIST_LABELS: Gmail's labels list has no pages, every label comes in one answer (complete: true),
// so Setup's search covers them all without asking again. Labels a watch can't select (Drafts, Spam, Trash, Unread,
// Chat) are left out: what's under them isn't mail that arrives, or would depend on read state.
const SYSTEM_LABELS = { INBOX: "Inbox", STARRED: "Starred", IMPORTANT: "Important", SENT: "Sent", CATEGORY_PERSONAL: "Primary", CATEGORY_SOCIAL: "Social",
  CATEGORY_PROMOTIONS: "Promotions", CATEGORY_UPDATES: "Updates", CATEGORY_FORUMS: "Forums" };
export async function gmailLabels(api, c) {
  const d = await api.tool("GMAIL_LIST_LABELS", c.account, { user_id: "me" });
  const labels = [], had = new Set();
  // Gmail holds at most 10,000 labels a mailbox: all of them are kept.
  for (const x of listIn(d, ["labels"]) ?? []) {
    const id = String(x?.id ?? "");
    if (!gmailLabelOk(id) || had.has(id) || labels.length >= 10000) continue;
    had.add(id);
    const system = String(x.type ?? "").toLowerCase() === "system" || Object.hasOwn(SYSTEM_LABELS, id);
    if (system && !Object.hasOwn(SYSTEM_LABELS, id)) continue;
    labels.push({ id, name: system ? SYSTEM_LABELS[id] : label(x.name) || id, system });
  }
  labels.sort((a, b) => Number(b.system) - Number(a.system) || a.name.localeCompare(b.name));
  return { ok: true, service: "gmail", me: { id: c.identity.user, name: c.identity.userName }, labels, next: null, more: false, complete: true };
}

// Disconnect: the connection leaves this workspace at once (under the lock, so no read starts from it and a read
// already running is dropped before it's saved: the runner looks at the connection again), kept only as "to revoke";
// then Composio is asked to delete the sign-in. A failed revocation stays listed with its reason for Retry (revoke);
// access here is never restored by it. Other connections aren't touched.
export async function disconnect({ ws, connection, fetchFn, now = Date.now() }) {
  if (!plainWs(ws) || !connId(connection)) throw new ConnectorError("usage", "disconnect needs --ws and --connection c-…");
  const c = await withLock(() => {
    const f = readConnections(ws);
    const hit = f.connections.find((x) => x.id === connection) ?? null;
    if (!hit) return null;
    writeConnections(ws, { ...f, connections: f.connections.filter((x) => x.id !== connection),
      attempts: f.attempts.filter((x) => x.for !== connection),
      revoking: [...f.revoking.filter((x) => x.id !== connection), { id: hit.id, service: hit.service, name: hit.name, account: hit.account, at: now }] });
    return hit;
  });
  if (!c) return { ok: false, outcome: "gone", error: "That account isn't connected in this workspace any more" };
  await liftHold({ ws, connection });
  return revoke({ ws, connection, fetchFn });
}
export async function revoke({ ws, connection, fetchFn }) {
  if (!plainWs(ws) || !connId(connection)) throw new ConnectorError("usage", "revoke needs --ws and --connection c-…");
  const r = readConnections(ws).revoking.find((x) => x.id === connection);
  if (!r) return { ok: true, revoked: true, already: true };
  let error = null;
  try {
    const k = projectKey();
    await client({ key: k.value, fetchFn }).deleteAccount(r.account);
  } catch (e) {
    // Already gone at Composio counts as revoked.
    if (!(e instanceof ComposioError && e.kind === "not_found")) error = e instanceof ConnectorError || e instanceof ComposioError ? e.message : "Herdr stopped on an error";
  }
  await withLock(() => {
    const f = readConnections(ws);
    writeConnections(ws, { ...f, revoking: error ? f.revoking.map((x) => (x.id === connection ? { ...x, error } : x)) : f.revoking.filter((x) => x.id !== connection) });
  });
  return error ? { ok: false, outcome: "revoke", disconnected: true, error: `${r.name} is disconnected here, but Composio couldn't revoke its sign-in (${error}). Retry when Composio is reachable; nothing reads through it meanwhile.` }
    : { ok: true, disconnected: true, revoked: true };
}

// The sign-in link opened in the person's browser, from here: it's never printed or handed to a screen.
export function openUrl(url) {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
  return new Promise((resolve) => execFile(cmd, [url], { timeout: 15000 }, (err) => resolve(!err)));
}

const OPS = { status, verify, connect, finish, cancel, rename, browse, disconnect, revoke, sweep, preview, answer };

async function main() {
  let o;
  try { o = parse(process.argv.slice(2)); } catch (e) { process.stdout.write(JSON.stringify({ ok: false, outcome: "usage", error: e.message }) + "\n"); process.exit(2); }
  const agent = knownAgent().agent;
  if (agent) { process.stdout.write(JSON.stringify({ ok: false, outcome: "refused", error: `Connectors are set up by the person in Herdr, not by agents (this runs under ${agent})` }) + "\n"); process.exit(5); }
  const fn = OPS[o.op];
  if (!fn) { process.stdout.write(JSON.stringify({ ok: false, outcome: "usage", error: `no operation ${o.op ?? ""} (status, verify, connect, finish, cancel, rename, browse, disconnect, revoke, sweep, preview, answer)` }) + "\n"); process.exit(2); }
  try {
    const r = await fn(o);
    process.stdout.write(JSON.stringify(r) + "\n");
  } catch (e) {
    const kind = e instanceof ConnectorError || e instanceof ComposioError ? e.kind : "failed";
    const msg = e instanceof ConnectorError || e instanceof ComposioError ? e.message : "The connector stopped on an error in Herdr";
    process.stdout.write(JSON.stringify({ ok: false, outcome: kind, error: msg }) + "\n");
    process.exit(kind === "usage" ? 2 : 0);
  }
}

const self = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && self(fileURLToPath(import.meta.url)) === self(process.argv[1])) main();
