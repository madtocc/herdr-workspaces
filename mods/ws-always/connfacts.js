// Workspace connectors' rules (connected accounts through the installation's Composio project), kept apart from
// everything that reads files or talks to Composio so `node --test` can check them. Pure: no imports, nothing
// Node-only. Copied byte for byte to ws-spaces (Workspace settings > Connectors) and ws-always (Setup's account
// picker); the switcher's connectors.js and connectors/*.js (Node) use this copy.
//
// What is kept, under ~/.herdr/connectors (0700; files 0600; never a key, token or sign-in link):
//   project.json             { v: 1, install, secret: { scope, name, createdAt, updatedAt }, authConfigs: { slack: "ac_…" },
//                              verifiedAt, state?: "invalid" | "other-project", why? }   the installation's one project
//   <ws>/connections.json    { v: 1, connections: [connection], attempts: [attempt], done: [attempt id], revoking: [revoke] }
//     connection  { id: "c-…", service, name, account: "ca_…", identity: { team, teamName, user, userName, origin },
//                   (Slack: the team id and name, the person's user id and name, https://<name>.slack.com; GitHub: team
//                   "github.com", teamName "GitHub", user the numeric GitHub user id, userName the login,
//                   origin https://github.com: the id stays when a login is renamed; Google Calendar: team "google.com",
//                   teamName "Google", user and userName the primary calendar's address (the Google account's email,
//                   lowercase), origin https://calendar.google.com; Gmail: the same, but the profile's address and
//                   origin https://mail.google.com)
//                   access: "<auth config>:<scopes>", status: "connected" | "expired", expiredAt?, connectedAt, verifiedAt }
//     attempt     { id: "a-…", service, account: "ca_…" | null, for: "c-…" | null, startedAt, expiresAt }   a sign-in still
//                 open (for: Reconnect of that connection, which only the same verified identity can finish)
//     revoke      { id: "c-…", service, name, account, at, error? }   disconnected here; Composio's sign-in still to revoke
//   holds.json               { v: 1, project: hold | null, connections: { "<ws>/<c-…>": hold } }   reads waiting
//     hold        { kind: "allowance" | "rate", at, until, tries }   (the project's allowance used up; a rate limit)
// A workspace's accounts are its own: Composio holds them under the user id herdr-<install>-<ws>, and nothing here
// lists another workspace's file.

export const DIR = ".herdr/connectors";
export const STORE_KEY = "workspaces.connectors";
export const ASK_KEY = "workspaces.connectors.ask";
export const ANSWER_KEY = "workspaces.connectors.answer";
export const PURPOSE = "composio";
export const ATTEMPT_MS = 10 * 60e3; // Composio's sign-in link lasts 10 minutes
export const DONE_KEEP = 50;
export const NAME_MAX = 40;
export const RATE_HOLD_MS = 10 * 60e3;     // a rate limit with no Retry-After: the reads wait this long
export const ALLOWANCE_HOLD_MS = 60 * 60e3; // the allowance used up: one try an hour, then 2, 4… (a day at most)

const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export const plainWs = (id) => typeof id === "string" && PLAIN.test(id);
const CONN_ID = /^c-[a-z0-9]{6,20}$/, ATTEMPT_ID = /^a-[a-z0-9]{6,20}$/, ACCOUNT_ID = /^[A-Za-z0-9_-]{3,80}$/, AC_ID = /^[A-Za-z0-9_-]{3,80}$/;
export const connId = (s) => typeof s === "string" && CONN_ID.test(s);
export const attemptId = (s) => typeof s === "string" && ATTEMPT_ID.test(s);
export const accountId = (s) => typeof s === "string" && ACCOUNT_ID.test(s);
const SLACK_TEAM = /^T[A-Z0-9]{6,}$/, SLACK_USER = /^[UW][A-Z0-9]{6,}$/, SLACK_ORIGIN = /^https:\/\/[a-z0-9-]+\.slack\.com$/;
const GITHUB_ID = /^[1-9][0-9]{0,14}$/, GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
export const GITHUB_ORIGIN = "https://github.com";
export const GOOGLECALENDAR_ORIGIN = "https://calendar.google.com";
export const GMAIL_ORIGIN = "https://mail.google.com";
// A Gmail label a watch can select: a label of the person's own (Label_…) or one of Gmail's that mail arrives under.
// Never Drafts, Spam, Trash, Unread or Chat (nothing arrives there, or membership follows read state).
export const gmailLabelOk = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id) && !/^(DRAFT|SPAM|TRASH|UNREAD|CHAT)$/.test(id);
// A Google account's address, as its primary calendar's id names it (lowercase).
export const GOOGLE_EMAIL = /^[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/;

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === "string" ? v : "");
const num = (v) => (typeof v === "number" && isFinite(v) ? v : null);
export const label = (v, max = 80) => str(v).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

// --- services ---

// The four services the spec names, in their order, all four working in this release. (A service not ready yet would
// be listed with "Coming in a later update", so the list doesn't change shape when it arrives.)
export const SERVICES = [
  { id: "slack", name: "Slack", ready: true, what: "Conversations: messages and replies with author, time, excerpt and link" },
  { id: "github", name: "GitHub", ready: true, what: "Pull requests waiting for your review" },
  { id: "googlecalendar", name: "Google Calendar", ready: true, what: "New, moved and cancelled events" },
  { id: "gmail", name: "Gmail", ready: true, what: "Messages under labels you pick" },
];
export const serviceOf = (id) => SERVICES.find((s) => s.id === id) ?? null;

// Slack's user-token scopes Herdr asks for: lists and history, never a write.
export const SLACK_USER_SCOPES = ["channels:read", "channels:history", "groups:read", "groups:history", "im:read", "im:history", "mpim:read", "users:read"];
// GitHub's OAuth scope Herdr asks for: "repo" is the only one that reaches private repositories' pull requests, and
// GitHub can't limit it to reading. Herdr only runs the named GitHub reads through it (connector-github-read.mjs).
export const GITHUB_SCOPES = ["repo"];
export const GITHUB_PERMISSIONS = [
  "See your repositories, their pull requests, review requests and reviews",
  "GitHub can't limit this sign-in to reading private repositories: what it grants could also change them. Herdr only runs GitHub's reads through it, never one that comments, reviews, merges or edits",
];
// Google Calendar's OAuth scope Herdr asks for: read-only, calendars and their events (Google can't write through it).
export const GOOGLECALENDAR_SCOPES = ["https://www.googleapis.com/auth/calendar.readonly"];
export const GOOGLECALENDAR_PERMISSIONS = [
  "See your calendars' names and the events in them: titles, times, time zones and whether they're cancelled",
  "Read-only: Google doesn't let this sign-in create, change, accept or delete an event",
];
// Gmail's OAuth scope Herdr asks for: read-only. Google refuses every change through it: no label added or removed,
// nothing marked read, moved, sent or deleted.
export const GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.readonly"];
export const GMAIL_PERMISSIONS = [
  "See your labels and the messages in your mailbox: sender, subject, time and text",
  "Read-only: Google doesn't let this sign-in send, delete or move mail, change its labels or mark it read. Herdr reads only the messages under the labels a watch selects, and never their attachments",
];
// The scopes asked for each service's sign-in.
export const scopesOf = (service) => (service === "github" ? GITHUB_SCOPES : service === "slack" ? SLACK_USER_SCOPES : service === "googlecalendar" ? GOOGLECALENDAR_SCOPES
  : service === "gmail" ? GMAIL_SCOPES : []);
// The same, as the person reads them before signing in.
export const SLACK_PERMISSIONS = [
  "See the names of your channels, direct messages and people",
  "Read messages and replies in channels, private channels and direct messages you're in",
  "Nothing that posts, edits, deletes, reacts or marks anything read",
];

// What the person sees before Connect opens the browser (the spec's criterion 2): where the account lands, the
// service, who handles the credentials and what's read, and the permissions asked for.
export function disclosure({ wsName, service }) {
  const s = serviceOf(service);
  if (!s) return null;
  return {
    title: `Connect ${s.name} to ${wsName}`,
    rows: [
      ["Workspace", `${wsName} only. Other workspaces don't see this account.`],
      ["Service", `${s.name}, read-only`],
      ["Who handles it", `Your browser signs in to ${s.name}. Composio, under your own project, keeps the credentials and passes read results to this Mac. Herdr never sees your password or token.`],
      ["Permissions", s.id === "slack" ? SLACK_PERMISSIONS.join(". ") + "." : s.id === "github" ? GITHUB_PERMISSIONS.join(". ") + "."
        : s.id === "googlecalendar" ? GOOGLECALENDAR_PERMISSIONS.join(". ") + "." : s.id === "gmail" ? GMAIL_PERMISSIONS.join(". ") + "." : "Read-only"],
    ],
    go: "Continue in browser",
  };
}

// --- the project (one per installation) ---

// The Composio user id a workspace's accounts are kept under.
export const composioUser = (install, ws) => `herdr-${install}-${ws}`;
export const newInstallId = (rand) => String(rand).replace(/[^a-z0-9]/g, "").slice(0, 12).padEnd(12, "0");

export function parseProject(text) {
  if (text == null || !String(text).trim()) return { project: null, error: null };
  let o;
  try { o = JSON.parse(String(text)); } catch { return { project: null, error: "project.json isn't valid JSON" }; }
  const p = obj(o);
  if (!p || p.v !== 1) return { project: null, error: "project.json isn't version 1" };
  const sec = obj(p.secret);
  const authConfigs = {};
  for (const [k, v] of Object.entries(obj(p.authConfigs) ?? {})) if (serviceOf(k) && AC_ID.test(str(v))) authConfigs[k] = v;
  return {
    project: {
      v: 1, install: /^[a-z0-9]{12}$/.test(str(p.install)) ? p.install : null,
      secret: sec && str(sec.name) ? { scope: str(sec.scope) || "global", name: sec.name, createdAt: num(sec.createdAt), updatedAt: num(sec.updatedAt) } : null,
      authConfigs, verifiedAt: num(p.verifiedAt),
      // A failed check, and the key value it was made on (a changed value is checked again).
      ...(["invalid", "other-project"].includes(p.state) ? { state: p.state, why: label(p.why, 200), stateKey: { createdAt: num(obj(p.stateKey)?.createdAt), updatedAt: num(obj(p.stateKey)?.updatedAt) } } : {}),
    },
    error: null,
  };
}
export const serializeProject = (p) => JSON.stringify(p, null, 2) + "\n";

// The project key's secret among the vault's entries (vaultfacts parseMeta's): the global Standard ones kept for
// the connectors. A workspace's own secret of the same name never counts.
export const projectKeys = (entries) => arr(entries).filter((e) => e && e.purpose === PURPOSE && e.scope === "global");

// Where the project stands, for Connectors' head line and before every connector operation:
//   { state, words, action: "setup" | "open-secrets" | "verify" | null, key: entry | null }
//   missing       no key: Set up
//   ambiguous     more than one key kept for the connectors: keep one
//   expired       the key's expiry passed
//   invalid       Composio refused the key (last check)
//   other-project the key now in Secrets belongs to another project than the connections were made in
//   unverified    the key changed since the connections were made: verify it's the same project before reads go on
//   ready         set up (verified, or never used yet)
export function projectState(entries, project, now = Date.now()) {
  const keys = projectKeys(entries);
  if (!keys.length) {
    return { state: "missing", key: null, action: "setup",
      words: project?.secret ? `The Composio project key (${project.secret.name}) isn't in Secrets any more. Set up adds it again; connections stay stopped until then.`
        : "Connectors sign in through your own Composio Platform project. Set up adds its project key to Secrets, once for this Mac; then each workspace connects its own accounts." };
  }
  if (keys.length > 1) return { state: "ambiguous", key: null, action: "open-secrets", words: `Secrets holds ${keys.length} Composio project keys (${keys.map((k) => k.name).join(", ")}). Keep one: connectors stop until then.` };
  const key = keys[0];
  if (typeof key.expiresAt === "number" && now >= key.expiresAt) return { state: "expired", key, action: "open-secrets", words: `The Composio project key (${key.name}) has expired. Replace its value or extend it in Secrets.` };
  const failed = project?.state && !boundChanged(project.stateKey, key);
  if (project?.state && !failed) return { state: "unverified", key, action: "verify", words: `The Composio project key (${key.name}) changed. Herdr checks it before any read goes on.` };
  if (project?.state === "invalid") return { state: "invalid", key, action: "open-secrets", words: `Composio refused the project key (${key.name})${project.why ? `: ${project.why}` : ""}. Replace its value in Secrets with a working Platform project key.` };
  if (project?.state === "other-project") return { state: "other-project", key, action: "open-secrets", words: `The key in Secrets (${key.name}) belongs to a different Composio project than these connections. Put the original project's key back; reads stay stopped until then.` };
  if (project?.secret && boundChanged(project.secret, key)) return { state: "unverified", key, action: "verify", words: `The Composio project key (${key.name}) changed. Herdr checks it's the same project before any read goes on.` };
  return { state: "ready", key, action: null, words: project?.verifiedAt ? "Your Composio project is set up for every workspace on this Mac." : "Your Composio project key is in Secrets. Connect an account to check it." };
}
// The bound secret is still the same one, unchanged: same created time (a rename keeps it) and same last change.
export function boundChanged(bound, key) {
  if (!bound || !key) return true;
  if (bound.createdAt != null && key.createdAt != null && bound.createdAt !== key.createdAt) return true;
  return bound.updatedAt != null && key.updatedAt != null && bound.updatedAt !== key.updatedAt;
}
export const bindingOf = (key) => ({ scope: key.scope, name: key.name, createdAt: key.createdAt ?? null, updatedAt: key.updatedAt ?? null });

// --- a workspace's connections ---

// A verified identity in its service's shape, or null. GitHub's: its numeric user id (stable) and login.
function identityOf(v, service = "slack") {
  const i = obj(v);
  if (!i) return null;
  if (service === "github") {
    const user = GITHUB_ID.test(String(i.user ?? "")) ? String(i.user) : null, login = GITHUB_LOGIN.test(str(i.userName)) ? i.userName : null;
    return user && login ? { team: "github.com", teamName: "GitHub", user, userName: login, origin: GITHUB_ORIGIN } : null;
  }
  if (service === "googlecalendar" || service === "gmail") {
    const email = str(i.user).toLowerCase();
    return GOOGLE_EMAIL.test(email) ? { team: "google.com", teamName: "Google", user: email, userName: email, origin: service === "gmail" ? GMAIL_ORIGIN : GOOGLECALENDAR_ORIGIN } : null;
  }
  const team = SLACK_TEAM.test(str(i.team)) ? i.team : null, user = SLACK_USER.test(str(i.user)) ? i.user : null;
  if (!team || !user) return null;
  return { team, teamName: label(i.teamName) || team, user, userName: label(i.userName) || user, origin: SLACK_ORIGIN.test(str(i.origin)) ? i.origin : null };
}
function connectionOf(v) {
  const c = obj(v);
  if (!c || !connId(c.id) || !serviceOf(c.service) || !accountId(c.account)) return null;
  const identity = identityOf(c.identity, c.service);
  if (!identity) return null;
  return { id: c.id, service: c.service, name: label(c.name, NAME_MAX) || nameBase(identity, c.service), account: c.account, identity,
    access: typeof c.access === "string" ? c.access.slice(0, 600) : null,
    status: c.status === "connected" ? "connected" : c.status === "expired" ? "expired" : "attention", ...(c.status === "expired" ? { expiredAt: num(c.expiredAt) } : {}),
    connectedAt: num(c.connectedAt), verifiedAt: num(c.verifiedAt) };
}
function revokeOf(v) {
  const r = obj(v);
  if (!r || !connId(r.id) || !serviceOf(r.service) || !accountId(r.account)) return null;
  return { id: r.id, service: r.service, name: label(r.name, NAME_MAX) || r.id, account: r.account, at: num(r.at) ?? 0, ...(r.error ? { error: label(r.error, 240) } : {}) };
}
function attemptOf(v) {
  const a = obj(v);
  if (!a || !attemptId(a.id) || !serviceOf(a.service)) return null;
  return { id: a.id, service: a.service, account: accountId(a.account) ? a.account : null, for: connId(a.for) ? a.for : null, startedAt: num(a.startedAt) ?? 0, expiresAt: num(a.expiresAt) ?? 0 };
}
export const emptyConnections = () => ({ v: 1, connections: [], attempts: [], done: [], revoking: [] });
export function parseConnections(text) {
  if (text == null || !String(text).trim()) return { file: emptyConnections(), error: null };
  let o;
  try { o = JSON.parse(String(text)); } catch { return { file: null, error: "connections.json isn't valid JSON" }; }
  const f = obj(o);
  if (!f || f.v !== 1) return { file: null, error: "connections.json isn't version 1" };
  return { file: { v: 1, connections: arr(f.connections).map(connectionOf).filter(Boolean), attempts: arr(f.attempts).map(attemptOf).filter(Boolean),
    done: arr(f.done).filter(attemptId).slice(-DONE_KEEP), revoking: arr(f.revoking).map(revokeOf).filter(Boolean) }, error: null };
}
export const serializeConnections = (f) => JSON.stringify(f, null, 2) + "\n";

// A new connection's name: Slack's team name, GitHub's login, a Google account's address.
const nameBase = (id, service) => (service === "github" || service === "googlecalendar" || service === "gmail" ? id.userName : id.teamName);
// Two identities are the same account: the same team and the same person in it (GitHub: the same user id).
export const identityMatches = (a, b) => Boolean(a && b && a.team === b.team && a.user === b.user);
// "Acme · Alex (T0123ABC)": the verified identity, as pickers and rows show it.
export const identityLabel = (c) => (!c?.identity ? "" : c.service === "github" ? `@${c.identity.userName} on GitHub (id ${c.identity.user})`
  : c.service === "googlecalendar" ? `${c.identity.userName} on Google Calendar` : c.service === "gmail" ? `${c.identity.userName} on Gmail`
  : `${c.identity.teamName} · ${c.identity.userName} (${c.identity.team})`);
// "Slack · Acme": the account by its name and service.
export const connectionLabel = (c) => `${serviceOf(c?.service)?.name ?? c?.service} · ${c?.name ?? ""}`;

// A name for a new connection: the team's, made unique among the workspace's names (Acme, Acme 2…).
export function uniqueName(base, connections, except = null) {
  const taken = new Set(arr(connections).filter((c) => c.id !== except).map((c) => c.name.toLowerCase()));
  const b = label(base, NAME_MAX - 3) || "Account";
  if (!taken.has(b.toLowerCase())) return b;
  for (let i = 2; ; i++) if (!taken.has(`${b} ${i}`.toLowerCase())) return `${b} ${i}`;
}
// Why a typed name can't be a connection's name, or null. Names are distinct within a workspace.
export function connectionNameProblem(name, connections, id) {
  const n = label(name, 200);
  if (!n) return "Give it a name";
  if (n.length > NAME_MAX) return `${NAME_MAX} characters at most`;
  if (arr(connections).some((c) => c.id !== id && c.name.toLowerCase() === n.toLowerCase())) return "Another account here has that name";
  return null;
}

// What a connection may read, as its sources pin it: the auth config it was made under and the scopes asked for. A
// reconnect under other access keeps the connection, but its sources' approvals no longer match (approve again).
export const accessOf = (authConfig, scopes) => `${String(authConfig ?? "")}:${arr(scopes).join(",")}`.slice(0, 600);

// A finished sign-in written into its own workspace's file: the attempt goes (and is remembered as done, so it can't
// finish twice); a verified identity already connected here takes the new account (its id, its sources and their
// positions stay); else a new connection. A Reconnect (attempt.for) finishes only for that connection's identity.
// { file, connection, reused, oldAccount, accessChanged } or { error, outcome? } when it can't.
export function finishAttempt(file, { attempt, account, identity, now, newId, access = null }) {
  if (!file || !attemptId(attempt)) return { error: "No such sign-in" };
  if (file.done.includes(attempt)) return { error: "This sign-in already finished" };
  const a = file.attempts.find((x) => x.id === attempt);
  if (!a) return { error: "This sign-in was cancelled or has expired" };
  const id = identityOf(identity, a.service);
  if (!id) return { error: "The service didn't say which account signed in" };
  const done = [...file.done, attempt].slice(-DONE_KEEP);
  const attempts = file.attempts.filter((x) => x.id !== attempt);
  const same = file.connections.find((c) => c.service === a.service && identityMatches(c.identity, id));
  if (a.for) {
    const target = file.connections.find((c) => c.id === a.for);
    if (!target) return { error: "The account this sign-in was reconnecting was disconnected meanwhile: nothing changed", outcome: "gone" };
    if (!identityMatches(target.identity, id)) return { error: `That signed in as ${identityLabel({ service: a.service, identity: id })}, not ${target.name}'s account (${identityLabel(target)}): nothing changed. Use Add another account to connect it as its own.`, outcome: "other-account" };
  }
  if (same) {
    const connection = { ...same, account, identity: { ...id }, access: access ?? same.access ?? null, status: "connected", verifiedAt: now };
    delete connection.expiredAt;
    return { file: { ...file, attempts, done, connections: file.connections.map((c) => (c.id === same.id ? connection : c)) }, connection, reused: true,
      oldAccount: same.account !== account ? same.account : null, accessChanged: Boolean(same.access && access && same.access !== access) };
  }
  const connection = { id: newId, service: a.service, name: uniqueName(nameBase(id, a.service), file.connections), account, identity: id, access, status: "connected", connectedAt: now, verifiedAt: now };
  return { file: { ...file, attempts, done, connections: [...file.connections, connection] }, connection, reused: false, oldAccount: null, accessChanged: false };
}
// Open attempts that have passed their time.
export const expiredAttempts = (file, now) => arr(file?.attempts).filter((a) => now >= a.expiresAt);

// --- what the screens get (shared "workspaces.connectors") ---

// { at, project: { state, words, action, keyName }, ws: { [ws]: { connections: [{ id, service, name, identity, status,
// connectedAt }], attempts: [{ id, service, expiresAt }], error? } } }. No Composio account id, nothing secret.
export function projectView(st) {
  return { state: st.state, words: st.words, action: st.action, keyName: st.key?.name ?? null };
}
export function wsView(file, error = null) {
  if (!file) return { connections: [], attempts: [], revoking: [], error: error ?? "connections.json can't be read" };
  return {
    connections: file.connections.map((c) => ({ id: c.id, service: c.service, name: c.name, identity: { ...c.identity }, status: c.status, connectedAt: c.connectedAt, expiredAt: c.expiredAt ?? null })),
    attempts: file.attempts.map((a) => ({ id: a.id, service: a.service, for: a.for ?? null, expiresAt: a.expiresAt })),
    revoking: arr(file.revoking).map((r) => ({ id: r.id, service: r.service, name: r.name, at: r.at, error: r.error ?? null })),
    ...(error ? { error } : {}),
  };
}
// A workspace's connections of a service, as a picker lists them (name order). Never preselected: the person picks.
export const pickable = (view, service) => arr(view?.connections).filter((c) => c.service === service && c.status === "connected")
  .sort((a, b) => a.name.localeCompare(b.name));

// --- Setup's pickers (ws-always): one account, picked by the person, then that account's resources ---
//
// A form holds { kind, connection, secret? (Slack's token path), browse, gen, <field>: { id: name } }. browse is null
// (nothing listed), { loading: true }, { data, loadingMore?, moreError? } or { error, why }. gen counts the form's
// account changes and loads: an answer is kept only when the ticket it was asked with still fits (takeBrowse), so a
// late answer for an account no longer picked, or for an older load, changes nothing.

// What each service's source picks: the browse answer's list, the form's field, and the words for one and many.
export const PICKS = {
  slack: { list: "channels", field: "chans", one: "conversation", many: "conversations", load: "Load channels & people" },
  github: { list: "repos", field: "repos", one: "repository", many: "repositories", load: "Load repositories" },
  googlecalendar: { list: "calendars", field: "calendars", one: "calendar", many: "calendars", load: "Load calendars" },
  gmail: { list: "labels", field: "labels", one: "label", many: "labels", load: "Load labels" },
};
// The order a list is shown in, set once when it arrives (never in a render).
const ORDER = {
  slack: (x, y) => (x.kind === "dm" ? 2 : x.member ? 0 : 1) - (y.kind === "dm" ? 2 : y.member ? 0 : 1) || String(x.name).localeCompare(String(y.name)),
  github: (x, y) => Number(x.archived) - Number(y.archived) || String(x.name).localeCompare(String(y.name)),
  googlecalendar: (x, y) => Number(y.primary) - Number(x.primary) || String(x.name).localeCompare(String(y.name)),
  gmail: (x, y) => Number(y.system) - Number(x.system) || String(x.name).localeCompare(String(y.name)),
};
// What search matches on, made once per item when it arrives.
const keyOf = (x) => `${str(x?.name)} ${str(x?.displayName)} ${str(x?.id)}`.toLowerCase();

// The account step: this workspace's connected accounts of the service (none preselected) and how the form's pick
// stands: "none" (no account connected here), "choose" (accounts, none picked), "picked", "expired" (picked, its
// sign-in ended: Reconnect keeps the selection) or "gone" (picked, not connected here any more).
export function accountStep(view, service, picked) {
  const conns = pickable(view, service);
  const c = picked ? arr(view?.connections).find((x) => x.id === picked && x.service === service) ?? null : null;
  const state = !picked ? (conns.length ? "choose" : "none") : !c ? "gone" : c.status !== "connected" ? "expired" : "picked";
  return { conns, state, connection: c };
}
// Accounts connected since the person pressed Connect from this form (known: the ids there then), so the form can say
// which one is new. Still not picked for them.
export const newAccounts = (conns, known) => (Array.isArray(known) ? arr(conns).filter((c) => !known.includes(c.id)) : []);

// Another account (or, for Slack, a token from Secrets) picked: what was listed and picked for the old one goes and
// an answer still coming for it no longer fits. The same one again changes nothing. Returns whether it changed.
export function pickAccount(f, id, { secret = null } = {}) {
  if (!f || ((f.connection ?? null) === (id ?? null) && (f.secret ?? null) === (secret ?? null))) return false;
  const p = PICKS[f.kind];
  Object.assign(f, { connection: id ?? null, browse: null, me: null, meName: null, gen: (num(f.gen) ?? 0) + 1, ...(p ? { [p.field]: {} } : {}) });
  if (f.kind === "slack") Object.assign(f, { secret: secret ?? null, team: null, teamName: null, origin: null, people: {} });
  return true;
}
// A load starting (more: the next page of what's listed): the ticket its answer must still fit.
export function browseTicket(f, { more = false } = {}) {
  f.gen = (num(f.gen) ?? 0) + 1;
  const after = more ? f.browse?.data?.next ?? null : null;
  f.browse = after ? { ...f.browse, loadingMore: true, moreError: null } : { loading: true };
  return { gen: f.gen, connection: f.connection ?? null, secret: f.secret ?? null, after };
}
export const ticketFits = (f, t) => Boolean(f && t && f.gen === t.gen && (f.connection ?? null) === t.connection && (f.secret ?? null) === t.secret);
// An answer (the connectors' browse JSON, or { ok: false, outcome, error } when none came) into the form, if its
// ticket still fits: a list sorted and made searchable, a later page joined to it (each id once), a refusal kept with
// its kind (no_permission, expired, identity, rate, …). Returns whether it was taken.
export function takeBrowse(f, t, answer) {
  if (!ticketFits(f, t)) return false;
  const p = PICKS[f.kind], j = obj(answer);
  const prev = t.after ? f.browse?.data ?? null : null;
  if (!p || !j?.ok || !Array.isArray(j[p.list])) {
    const error = label(j?.error, 200) || `The ${p?.many ?? "list"} couldn't be listed`;
    f.browse = prev ? { data: prev, moreError: error } : { error, why: str(j?.outcome) || "failed" };
    return true;
  }
  const prep = (list) => arr(list).filter((x) => obj(x) && typeof x.id === "string").map((x) => ({ ...x, key: keyOf(x) }));
  const join = (old, add) => { const seen = new Set(old.map((x) => x.id)); return [...old, ...add.filter((x) => !seen.has(x.id) && seen.add(x.id))]; };
  const list = prev ? join(prev[p.list], prep(j[p.list])) : prep(j[p.list]);
  list.sort(ORDER[f.kind]);
  const data = { ...j, [p.list]: list };
  if (f.kind === "slack") data.users = (prev ? join(arr(prev.users), prep(j.users)) : prep(j.users)).sort((x, y) => str(x.displayName).localeCompare(str(y.displayName)));
  data.next = typeof j.next === "string" ? j.next : null;
  f.browse = { data };
  return true;
}
// Search over what's listed, kept between renders while neither the words nor the list change.
export function searchHits(f, query, list) {
  const q = str(query).trim().toLowerCase();
  if (!q) return arr(list);
  const m = f.hitsMemo;
  if (m && m.q === q && m.list === list) return m.hits;
  const hits = arr(list).filter((x) => (x.key ?? keyOf(x)).includes(q));
  f.hitsMemo = { q, list, hits };
  return hits;
}
// How each service's account gets a missing permission back.
const REGRANT = {
  slack: "Reconnect it in Connectors and allow Herdr to list its channels",
  github: "Reconnect it in Connectors and grant access to its repositories (for an organization, ask its owner to approve Composio's app)",
  googlecalendar: "Reconnect it in Connectors and tick “See your calendars” when Google asks",
  gmail: "Reconnect it in Connectors and tick “Read your email messages and settings” when Google asks",
};
const EMPTY = {
  slack: (n) => `${n} lists no channel or DM Herdr can watch. Join or start one in Slack, then Load again.`,
  github: (n) => `${n} can't see any repository. Create one or get access on GitHub, then Load again, or pick another account.`,
  googlecalendar: (n, d) => `${n} has no calendar whose events can be read${d.freeBusy ? ` (${d.freeBusy} show free/busy only)` : ""}. Ask for “See all event details” on one, then Load again.`,
  gmail: (n) => `${n} has no label a watch can use. Make one in Gmail, then Load again.`,
};
// The resource step as it stands (render reads this; it never asks anything): { state, text?, actions, hits, list,
// next }. state: idle · loading · no_permission · expired · identity · rate · error · empty · no_match · list. Each
// state that stops the person has its own words and its own way on (actions: load, further, clear, reconnect,
// connectors, other).
export function pickerView(f, { query = "", account = "This account" } = {}) {
  const p = PICKS[f?.kind];
  const b = f?.browse ?? null;
  if (!p || !b) return { state: "idle", actions: ["load"], hits: [], list: [], next: null };
  if (b.loading) return { state: "loading", actions: [], hits: [], list: [], next: null };
  if (b.error) {
    if (b.why === "no_permission") return { state: "no_permission", text: `${b.error}. ${REGRANT[f.kind]}, or pick another account. What you picked stays.`, actions: ["reconnect", "load", "other"], hits: [], list: [], next: null };
    if (b.why === "expired") return { state: "expired", text: `${b.error}. What you picked stays.`, actions: ["reconnect", "other"], hits: [], list: [], next: null };
    if (b.why === "identity") return { state: "identity", text: `${b.error}. Check that account in Connectors; nothing falls back to another one.`, actions: ["connectors", "other"], hits: [], list: [], next: null };
    if (b.why === "rate") return { state: "rate", text: b.error, actions: ["load"], hits: [], list: [], next: null };
    return { state: "error", text: b.error, actions: ["load"], hits: [], list: [], next: null };
  }
  const d = b.data, list = arr(d?.[p.list]), next = d?.next ?? null;
  if (f.kind === "slack" && !list.length && arr(d?.missingScopes).includes("channels:read"))
    return { state: "no_permission", text: `${account} didn't allow listing its channels (missing permission). ${REGRANT.slack}, or pick another account. What you picked stays.`, actions: ["reconnect", "load", "other"], hits: [], list, next };
  if (!list.length && !next) return { state: "empty", text: EMPTY[f.kind](account, d ?? {}), actions: ["load", "other"], hits: [], list, next };
  const hits = searchHits(f, query, list);
  const q = str(query).trim();
  if (q && !hits.length) return { state: "no_match", text: next ? `No ${p.one} matches “${q}” among the ${list.length} listed so far. Search further to look through the rest of ${account}.`
    : `No ${p.one} matches “${q}” in ${account}${f.kind === "gmail" ? "'s labels (all of them are listed)" : ""}. Check the spelling, or clear the search.`, actions: next ? ["further", "clear"] : ["clear"], hits, list, next };
  return { state: "list", actions: next ? ["further"] : [], hits, list, next };
}
// What's picked but not in the account's list, once the whole list is there (no next): gone, or no longer visible to
// that account. It stays picked (never swapped for anything else); the watch says it isn't covered. Names, 5 at most.
export function unlisted(f) {
  const p = PICKS[f?.kind], d = f?.browse?.data;
  if (!p || !d || d.next) return [];
  const have = d.ids ?? (d.ids = new Set(arr(d[p.list]).map((x) => x.id)));
  return Object.entries(obj(f[p.field]) ?? {}).filter(([id]) => !have.has(id)).slice(0, 5).map(([id, n]) => str(n) || id);
}
// Why a source can't be added yet (null when it can). An empty selection never stands for everything: it's refused.
export function selectionWhy(f) {
  const p = PICKS[f?.kind];
  if (!p) return "Pick a kind of source";
  if (!f.connection && !(f.kind === "slack" && f.secret)) return f.kind === "slack" ? "Pick a connected account or a Slack token first" : `Pick a connected ${serviceOf(f.kind)?.name ?? f.kind} account first`;
  if (!Object.keys(obj(f[p.field]) ?? {}).length) return `Pick at least one ${p.one}: none picked never means all of them`;
  return null;
}

// --- reads waiting: the project's allowance used up, or one account rate limited (holds.json) ---

// A reader that met either writes a hold; while it lasts no check runs the reader again (the runner records why and
// when it tries again), so a used-up allowance or a rate limit isn't hammered. Local sources and other accounts go on.
export const emptyHolds = () => ({ v: 1, project: null, connections: {} });
function holdOf(v) {
  const h = obj(v);
  if (!h || !["allowance", "rate"].includes(h.kind) || num(h.until) == null) return null;
  return { kind: h.kind, at: num(h.at) ?? 0, until: h.until, tries: Math.max(1, Math.min(20, num(h.tries) ?? 1)) };
}
export function parseHolds(text) {
  let o = null;
  try { o = text == null || !String(text).trim() ? null : JSON.parse(String(text)); } catch { o = null; }
  const f = obj(o);
  if (!f || f.v !== 1) return emptyHolds();
  const connections = {};
  for (const [k, v] of Object.entries(obj(f.connections) ?? {})) { const h = holdOf(v); if (h && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\/c-[a-z0-9]{6,20}$/.test(k)) connections[k] = h; }
  return { v: 1, project: holdOf(f.project), connections };
}
export const serializeHolds = (h) => JSON.stringify(h, null, 2) + "\n";
// A hold noted: the project's allowance (backing off 1, 2, 4… hours, a day at most) or one connection's rate limit
// (its Retry-After, else 10 minutes).
export function noteHold(holds, { kind, ws = null, connection = null, retryAfterS = null, now }) {
  const h = { ...emptyHolds(), ...(holds ?? {}), connections: { ...(holds?.connections ?? {}) } };
  if (kind === "allowance") {
    const tries = (h.project?.kind === "allowance" ? h.project.tries : 0) + 1;
    h.project = { kind, at: now, until: now + Math.min(24 * 3600e3, ALLOWANCE_HOLD_MS * 2 ** (tries - 1)), tries };
  } else if (plainWs(ws) && connId(connection)) {
    const ms = Number(retryAfterS) > 0 ? Math.min(24 * 3600e3, Number(retryAfterS) * 1000) : RATE_HOLD_MS;
    h.connections[`${ws}/${connection}`] = { kind: "rate", at: now, until: now + ms, tries: 1 };
  }
  return h;
}
// What holds a connection's reads now: the project's, else its own. null when nothing.
export function holdFor(holds, ws, connection, now) {
  const p = holds?.project;
  if (p && now < p.until) return { ...p, scope: "project" };
  const c = holds?.connections?.[`${ws}/${connection}`];
  return c && now < c.until ? { ...c, scope: "connection" } : null;
}
const hhmm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
// The hold in words: what's affected, since when, when Herdr tries again.
export function holdWords(h, name = "this account") {
  if (!h) return "";
  return h.kind === "allowance"
    ? `Composio's allowance for your project is used up (seen ${hhmm(h.at)}). Connected accounts wait; Herdr tries again at ${hhmm(h.until)}.`
    : `${name} is rate limited (seen ${hhmm(h.at)}). Its reads wait until ${hhmm(h.until)}; other accounts go on.`;
}

// --- who depends on a connection (from the always-on agents' projection, shared "workspaces.always") ---

// Each source on the connection, with its agent: [{ agent, agentName, source, title, mode, lastOk }], agent name order.
export function dependents(alwaysWs, connection) {
  const out = [];
  for (const a of arr(alwaysWs?.agents)) for (const s of arr(a?.sources)) {
    if (s?.meta?.connection !== connection) continue;
    out.push({ agent: a.id, agentName: label(a.name) || a.id, source: s.id, title: label(s.title) || s.id, mode: a.mode ?? null, lastOk: num(s.lastOk) });
  }
  return out.sort((x, y) => x.agentName.localeCompare(y.agentName) || x.title.localeCompare(y.title));
}
// "Used by 2 agents", "Used by Launch watch", "Not used by an agent yet".
export function usedByLabel(deps) {
  const agents = [...new Set(arr(deps).map((d) => d.agentName))];
  if (!agents.length) return "Not used by an agent yet";
  return agents.length === 1 ? `Used by ${agents[0]}` : `Used by ${agents.length} agents`;
}
// The last successful read through a connection: its sources' latest good check.
export const lastRead = (deps) => arr(deps).reduce((m, d) => (d.lastOk && d.lastOk > (m ?? 0) ? d.lastOk : m), null);
// What Disconnect shows before anything changes.
export function disconnectPreview(c, deps) {
  const list = arr(deps);
  return {
    title: `Disconnect ${c?.name ?? "this account"}?`,
    rows: [
      ["Stops", list.length ? list.map((d) => `${d.agentName} (${d.title})`).join(", ") : "No agent reads through it"],
      ["Keeps", "What those agents found stays in their reports. Their sources stay in Setup and read nothing until you edit them onto another account."],
      ["Reads", "None start from now. A read already running is dropped before it's saved."],
      ["Composio", "Herdr asks Composio to revoke this sign-in. If that fails you can retry; access here stays off either way."],
    ],
    go: "Disconnect",
  };
}

// --- one-time lookups: an ordinary agent asks (herdr-ws-connector request), the person allows one bounded read ---
//
// Kept beside the workspace's connections (same folder rules):
//   <ws>/requests.json  { v: 1, requests: [request] }: the lookups waiting in that workspace, and those that ended in the
//                       last 15 minutes (for the screens). A request belongs to the workspace and the terminal it came from.
//     request { id: "rq-…", ws, agent, terminal, pid, pidStart, service, op, in, from?, to?, limit, page?, at, expiresAt,
//               state: "pending" | "reading" | "done" | "denied" | "dismissed" | "expired" | "closed" | "refused" | "failed",
//               shownBy?: "<pid>@<start>" (the Herdr window that showed it), connection?: "c-…", account?: name,
//               resource?: { id, name }, nameCalls?, approvedLimit?, why?, endedAt? }
//   <ws>/results/<id>.json  the result, written only while its requester still waits, read and removed by it.
//   <ws>/usage.jsonl    one line per step of a lookup (an id's last line says where it stands) and one per scheduled read
//                       of an always-on source. Never a payload, a credential or a prompt.
// The person's answer comes only from Herdr's prompt: the request file is never read as an approval.

export const REQUEST_MS = 10 * 60e3;     // a prompt nobody answers expires after 10 minutes
export const REQUEST_KEEP_MS = 15 * 60e3; // ended requests stay listed this long
export const LOOKUP_MAX = 20;            // items in one result (the watch page's limit)
export const LOOKUP_BYTES = 64 * 1024;   // and its size
export const PENDING_MAX = 8;            // requests waiting at once in one workspace
const REQUEST_ID = /^rq-[a-z0-9]{8,20}$/;
export const requestId = (s) => typeof s === "string" && REQUEST_ID.test(s);
export const ENDED = ["done", "denied", "dismissed", "expired", "closed", "refused", "failed"];
// The four reads an agent can ask for, one per service, and what reaches the agent from each.
export const LOOKUPS = {
  slack: { arg: "slack", op: "messages", what: "conversation", noun: "messages",
    reaches: "For each message: author, time, an excerpt (500 characters at most) and its link. Nothing else from the account." },
  github: { arg: "github", op: "reviews", what: "repository", noun: "pull requests waiting for review",
    reaches: "For each open pull request waiting for this account's review: repository, number, title, author, state and link." },
  googlecalendar: { arg: "google-calendar", op: "changes", what: "calendar", noun: "event changes", range: true,
    reaches: "For each event in the range, most recently changed first: title, confirmed or cancelled, local time and time zone, calendar and link." },
  gmail: { arg: "gmail", op: "messages", what: "label", noun: "messages",
    reaches: "For each message: sender, subject, time, a short excerpt (160 characters) and its link. No body, attachment or other message of its thread." },
};
export const lookupService = (arg) => Object.keys(LOOKUPS).find((k) => LOOKUPS[k].arg === arg || k === arg) ?? null;
export const RANGE_DAYS_MAX = 92;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
// "2026-12-21" as this computer's local midnight, or null.
export const dayStart = (s) => { if (!DAY.test(str(s))) return null; const [y, m, d] = s.split("-").map(Number); const t = new Date(y, m - 1, d).getTime(); return new Date(t).getDate() === d ? t : null; };
const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// What a request asks, checked: { ok, service, op, in, from?, to?, limit, page? } or { ok: false, why }. Nothing names an
// account, a workspace, a key or a tool: Herdr picks the account with the person.
export function checkAsk({ service, op, in: what, from = null, to = null, limit = null, page = null }, now = Date.now()) {
  const svc = lookupService(str(service));
  if (!svc) return { ok: false, why: `${service ?? ""} isn't a service here: slack, github, google-calendar or gmail` };
  const L = LOOKUPS[svc];
  if (op !== L.op) return { ok: false, why: `${L.arg} offers only "${L.op}" (herdr-ws-connector request ${L.arg} ${L.op} --in …)` };
  const name = label(what, 200);
  if (!name) return { ok: false, why: `--in names the ${L.what} to read` };
  const n = limit == null ? 10 : Number(limit);
  if (!Number.isInteger(n) || n < 1 || n > LOOKUP_MAX) return { ok: false, why: `--limit is 1 to ${LOOKUP_MAX}: more needs another request` };
  const out = { ok: true, service: svc, op, in: name, limit: n };
  if (L.range) {
    const f = from == null ? dayStart(ymd(now)) : dayStart(from), tt = to == null ? (f == null ? null : dayStart(ymd(f + 14 * 864e5))) : dayStart(to);
    if (f == null || tt == null) return { ok: false, why: "--from and --to are dates (YYYY-MM-DD)" };
    if (tt < f) return { ok: false, why: "--to is before --from" };
    if ((tt - f) / 864e5 > RANGE_DAYS_MAX) return { ok: false, why: `a range covers ${RANGE_DAYS_MAX} days at most` };
    Object.assign(out, { from: ymd(f), to: ymd(tt) });
  } else if (from != null || to != null) return { ok: false, why: `${L.arg} ${L.op} takes no --from or --to` };
  if (page != null) {
    if (typeof page !== "string" || !/^p1\.[A-Za-z0-9_-]{4,600}$/.test(page)) return { ok: false, why: "--page takes the next an earlier result gave" };
    out.page = page;
  }
  return out;
}

export const emptyRequests = () => ({ v: 1, requests: [] });
const REQ_STATES = ["pending", "reading", ...ENDED];
export function parseRequests(text) {
  if (text == null || text === "") return { file: emptyRequests() };
  let j;
  try { j = JSON.parse(text); } catch { return { file: null, error: "requests.json isn't valid JSON" }; }
  if (!obj(j) || j.v !== 1) return { file: null, error: "requests.json isn't a version 1 file" };
  const requests = arr(j.requests).filter((r) => obj(r) && requestId(r.id) && plainWs(r.ws) && LOOKUPS[r.service] && REQ_STATES.includes(r.state)
    && num(r.at) != null && num(r.expiresAt) != null && Number.isInteger(r.limit) && r.limit >= 1 && r.limit <= LOOKUP_MAX);
  return { file: { v: 1, requests } };
}
export const serializeRequests = (f) => JSON.stringify(f, null, 2) + "\n";
// Ended requests past their keep, gone.
export const pruneRequests = (f, now) => ({ ...f, requests: arr(f?.requests).filter((r) => !ENDED.includes(r.state) || now - (r.endedAt ?? r.at) < REQUEST_KEEP_MS) });

// The tool calls a lookup is expected to make (Composio's account check is one call more, not a tool): { min, max, words }.
export function expectedCalls(service, limit) {
  const n = Math.max(1, Math.min(LOOKUP_MAX, Number(limit) || 1));
  const c = {
    slack: { min: 2, max: 2 + n, words: `1 identity check, 1 history read and up to ${n} name ${n === 1 ? "lookup" : "lookups"} for authors` },
    github: { min: 2, max: 4, words: "1 identity check and 1 to 3 pages of open pull requests" },
    googlecalendar: { min: 2, max: 5, words: "1 identity check and 1 to 4 pages of events" },
    gmail: { min: 2, max: 2 + n, words: `1 identity check, 1 list and up to ${n} message ${n === 1 ? "header" : "headers"}` },
  }[service] ?? { min: 0, max: 0, words: "" };
  return { ...c, words: `${c.min === c.max ? c.min : `${c.min}–${c.max}`} tool calls: ${c.words}` };
}

// "the latest 3 messages in #launch", "pull requests waiting for review in acme/store (up to 5)", "event changes in
// Launch from 21 Dec to 22 Dec (up to 5)": what a request asks, in words.
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayWords = (s) => { const t = dayStart(s); if (t == null) return s; const d = new Date(t); return `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
export function askWords(r, { limit = null, resource = null } = {}) {
  const L = LOOKUPS[r?.service];
  if (!L) return "";
  const n = limit ?? r.limit, where = resource ?? (r.service === "slack" && !/^[#@]/.test(r.in) && !/^[CGD][A-Z0-9]{6,}$/.test(r.in) ? `#${r.in}` : r.in);
  const next = r.page ? ", the page after the one already returned" : "";
  if (r.service === "slack") return `the latest ${n} ${n === 1 ? "message" : "messages"} in ${where}${next}`;
  if (r.service === "gmail") return `the latest ${n} ${n === 1 ? "message" : "messages"} under ${where}${next}`;
  if (r.service === "github") return `up to ${n} pull ${n === 1 ? "request" : "requests"} waiting for review in ${where}${next}`;
  return `up to ${n} event ${n === 1 ? "change" : "changes"} in ${where} from ${dayWords(r.from)} to ${dayWords(r.to)}${next}`;
}

// What a prompt renders of a request, as one list: what was asked (the service, the read, the resource as asked, the dates, the
// limit, the page), the account picked and the resource found for it. The switcher puts JSON.stringify of it on the view the
// prompt draws, the prompt sends it back with Allow once, and the answer reads only if the request file still says the same:
// a reference kept outside the file the requester writes, so a file edited (and edited to look consistent) is refused.
export const shownOf = (r) => [r?.service ?? null, r?.op ?? null, r?.in ?? null, r?.from ?? null, r?.to ?? null, r?.limit ?? null, r?.page ?? null,
  r?.connection ?? null, r?.resource?.id ?? null, r?.resource?.name ?? null];

// What the requester is told for each way a request ends (status), never anything of the account's.
export const END_WORDS = {
  denied: "The person denied this request. Nothing was read.",
  dismissed: "The person closed the prompt without allowing it. Nothing was read.",
  expired: "Nobody answered in time, or Herdr restarted while it waited. Nothing was read.",
  closed: "The requesting terminal went away. Nothing was read or delivered.",
};

// --- usage (<ws>/usage.jsonl): what Connectors > Usage lists ---
//   lookup    { v: 1, kind: "lookup", id, at (asked), t (this step), ws, agent, terminal, service, op, asked (the resource
//               as asked, 80 characters), limit, connection?, account?, resource?, decision: waiting | allowed | denied |
//               dismissed | expired | closed | refused, outcome: none | reading | ok | partial | failed,
//               calls: { names, content }, results, more?, why? }
//   scheduled { v: 1, kind: "scheduled", at, ws, agent, source, connection, service, calls, results, outcome: ok | quiet | stopped, code }
// How much of usage.jsonl is kept and read back. Every scheduled check writes a line and a lookup three to five: a month of
// the spec's own cadence (a check every 10 minutes, 09:00 to 18:00 on 22 weekdays is 1,188 a source) is a few thousand lines
// for a few sources, so "This month" must see all that the file holds. Past USAGE_BYTES the file drops its oldest lines down
// to three quarters of it (and never keeps more than USAGE_KEEP), so it isn't rewritten on every append.
export const USAGE_BYTES = 4 * 1024 * 1024;
export const USAGE_KEEP = 12000;
export const USAGE_ROWS_MAX = USAGE_KEEP; // lines read back (the newest)
export const USAGE_SHOWN = 40;      // rows one screen draws
export function usageRows(text, { max = USAGE_ROWS_MAX } = {}) {
  const lines = str(text).split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop(); // the newline ending the last line isn't a line
  const from = Math.max(0, lines.length - max);
  const byId = new Map(), rows = [];
  for (let i = from; i < lines.length; i++) {
    const s = lines[i];
    if (!s) continue;
    let j;
    try { j = JSON.parse(s); } catch { continue; }
    if (!obj(j) || j.v !== 1 || num(j.at) == null || !LOOKUPS[j.service]) continue;
    if (j.kind === "scheduled") { rows.push({ ...j, calls: num(j.calls) ?? 0, results: num(j.results) ?? 0 }); continue; }
    if (j.kind !== "lookup" || !requestId(j.id)) continue;
    const had = byId.get(j.id);
    if (had) { Object.assign(had, j, { at: had.at, calls: { ...had.calls, ...(obj(j.calls) ?? {}) } }); continue; }
    const r = { ...j, calls: { names: 0, content: 0, ...(obj(j.calls) ?? {}) } };
    byId.set(j.id, r);
    rows.push(r);
  }
  return rows.sort((a, b) => b.at - a.at);
}
const DECISION_WORDS = { waiting: "Waiting for you", allowed: "Allowed once", denied: "Denied", dismissed: "Dismissed", expired: "Expired", closed: "Requester closed", refused: "Refused" };
// One row in words: { time, who, account, scope, decision, outcome, calls }.
export function usageWords(r) {
  const svc = serviceOf(r.service)?.name ?? r.service;
  const acct = r.account ? `${r.account} ${svc}` : svc;
  if (r.kind === "scheduled") {
    return { who: label(r.agentName ?? r.agent, 60) || "Always-on agent", account: acct, scope: label(r.sourceTitle ?? r.source, 60) || "a source", decision: "Scheduled read",
      outcome: r.outcome === "stopped" ? `Stopped (exit ${r.code ?? "?"})` : r.outcome === "quiet" ? "Nothing new" : `${r.results} ${r.results === 1 ? "result" : "results"}`,
      calls: `${r.calls} ${r.calls === 1 ? "call" : "calls"}` };
  }
  const content = r.calls?.content ?? 0, names = r.calls?.names ?? 0;
  const incomplete = r.outcome === "reading";
  const outcome = incomplete ? "Incomplete: the read's record wasn't finished, so nothing was delivered"
    : r.outcome === "ok" || r.outcome === "partial" ? `${r.results} ${r.results === 1 ? "result" : "results"}${r.more ? " (more exist)" : ""}`
      : r.outcome === "failed" ? `Failed${r.why ? `: ${label(r.why, 120)}` : ""}` : r.decision === "refused" && r.why ? label(r.why, 120) : r.decision === "waiting" ? "Not answered yet" : "No data";
  return { who: label(r.agentName ?? r.agent, 60) || "An agent", account: acct, scope: label(r.resource?.name ?? r.asked, 80),
    decision: DECISION_WORDS[r.decision] ?? r.decision, outcome,
    calls: `${content} content ${content === 1 ? "call" : "calls"}${names ? ` · ${names} name ${names === 1 ? "lookup" : "lookups"}` : ""}` };
}
// When the records this screen holds start, if that is a day or more after `since` (the month's start): "This month" then
// counts from there, whether nothing older was ever written or the file was trimmed. Null when they reach back before it.
export function usageFrom(rows, since) {
  let oldest = null;
  for (const r of arr(rows)) if (num(r?.at) != null && (oldest === null || r.at < oldest)) oldest = r.at;
  return oldest !== null && oldest - since >= 864e5 ? oldest : null;
}
// The first of the month (this Mac's), as ms.
export const monthStartOf = (now) => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
// What Connectors > Usage draws, worked out once when the file is read (never in render, which may take 50 ms): the month's
// summary per service, the day the records start (usageFrom), and the newest USAGE_SHOWN rows of each list with each list's
// size. The thousands of rows themselves aren't kept.
export function usageDigest(rows, month) {
  const all = arr(rows);
  const take = (f) => { const out = []; let n = 0; for (const r of all) if (f(r)) { n++; if (out.length < USAGE_SHOWN) out.push(r); } return { out, n }; };
  const a = take(() => true), l = take((r) => r.kind === "lookup"), c = take((r) => r.kind === "scheduled");
  return { month, sum: usageSummary(all, month), from: usageFrom(all, month), lists: { all: a.out, lookups: l.out, scheduled: c.out }, counts: { all: a.n, lookups: l.n, scheduled: c.n } };
}
// Per service, since `since`: scheduled checks (quiet and with new data apart) and lookups (allowed, not allowed), with
// their tool calls. Composio's billing category for these calls isn't known here: the screen says "unknown".
export function usageSummary(rows, since = 0) {
  const out = {};
  for (const s of SERVICES) out[s.id] = { quiet: { n: 0, calls: 0 }, data: { n: 0, calls: 0 }, stopped: { n: 0, calls: 0 }, allowed: { n: 0, calls: 0 }, other: { n: 0, calls: 0, content: 0 } };
  for (const r of arr(rows)) {
    if (!(r.at >= since) || !out[r.service]) continue;
    const o = out[r.service];
    if (r.kind === "scheduled") { const b = r.outcome === "quiet" ? o.quiet : r.outcome === "ok" ? o.data : o.stopped; b.n++; b.calls += r.calls; continue; }
    const c = (r.calls?.content ?? 0) + (r.calls?.names ?? 0);
    if (r.decision === "allowed") { o.allowed.n++; o.allowed.calls += c; }
    else if (r.decision !== "waiting") { o.other.n++; o.other.calls += c; o.other.content += r.calls?.content ?? 0; }
  }
  return out;
}
