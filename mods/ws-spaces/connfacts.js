// Workspace connectors' rules (connected accounts through the installation's Composio project), kept apart from
// everything that reads files or talks to Composio so `node --test` can check them. Pure: no imports, nothing
// Node-only. Copied byte for byte to ws-spaces (Workspace settings > Connectors) and ws-always (Setup's account
// picker); the switcher's connectors.js and connectors/*.js (Node) use this copy.
//
// What is kept, under ~/.herdr/connectors (0700; files 0600; never a key, token or sign-in link):
//   project.json             { v: 1, install, secret: { scope, name, createdAt, updatedAt }, authConfigs: { slack: "ac_…" },
//                              verifiedAt, state?: "invalid" | "other-project", why? }   the installation's one project
//   <ws>/connections.json    { v: 1, connections: [connection], attempts: [attempt], done: [attempt id] }   a workspace's own
//     connection  { id: "c-…", service, name, account: "ca_…", identity: { team, teamName, user, userName, origin },
//                   status: "connected", connectedAt, verifiedAt }
//     attempt     { id: "a-…", service, account: "ca_…" | null, startedAt, expiresAt }   a sign-in still open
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

const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export const plainWs = (id) => typeof id === "string" && PLAIN.test(id);
const CONN_ID = /^c-[a-z0-9]{6,20}$/, ATTEMPT_ID = /^a-[a-z0-9]{6,20}$/, ACCOUNT_ID = /^[A-Za-z0-9_-]{3,80}$/, AC_ID = /^[A-Za-z0-9_-]{3,80}$/;
export const connId = (s) => typeof s === "string" && CONN_ID.test(s);
export const attemptId = (s) => typeof s === "string" && ATTEMPT_ID.test(s);
export const accountId = (s) => typeof s === "string" && ACCOUNT_ID.test(s);
const SLACK_TEAM = /^T[A-Z0-9]{6,}$/, SLACK_USER = /^[UW][A-Z0-9]{6,}$/, SLACK_ORIGIN = /^https:\/\/[a-z0-9-]+\.slack\.com$/;

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === "string" ? v : "");
const num = (v) => (typeof v === "number" && isFinite(v) ? v : null);
export const label = (v, max = 80) => str(v).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

// --- services ---

// The four services the spec names, in their order. Slack works in this release; the others are listed with their
// next action ("Coming in a later update") so the list doesn't change shape when they arrive.
export const SERVICES = [
  { id: "slack", name: "Slack", ready: true, what: "Conversations: messages and replies with author, time, excerpt and link" },
  { id: "github", name: "GitHub", ready: false, what: "Pull requests waiting for your review" },
  { id: "googlecalendar", name: "Google Calendar", ready: false, what: "New, moved and cancelled events" },
  { id: "gmail", name: "Gmail", ready: false, what: "Messages under labels you pick" },
];
export const serviceOf = (id) => SERVICES.find((s) => s.id === id) ?? null;

// Slack's user-token scopes Herdr asks for: lists and history, never a write.
export const SLACK_USER_SCOPES = ["channels:read", "channels:history", "groups:read", "groups:history", "im:read", "im:history", "mpim:read", "users:read"];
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
      ["Permissions", s.id === "slack" ? SLACK_PERMISSIONS.join(". ") + "." : "Read-only"],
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

function identityOf(v) {
  const i = obj(v);
  if (!i) return null;
  const team = SLACK_TEAM.test(str(i.team)) ? i.team : null, user = SLACK_USER.test(str(i.user)) ? i.user : null;
  if (!team || !user) return null;
  return { team, teamName: label(i.teamName) || team, user, userName: label(i.userName) || user, origin: SLACK_ORIGIN.test(str(i.origin)) ? i.origin : null };
}
function connectionOf(v) {
  const c = obj(v);
  if (!c || !connId(c.id) || !serviceOf(c.service) || !accountId(c.account)) return null;
  const identity = identityOf(c.identity);
  if (!identity) return null;
  return { id: c.id, service: c.service, name: label(c.name, NAME_MAX) || identity.teamName, account: c.account, identity,
    status: c.status === "connected" ? "connected" : "attention", connectedAt: num(c.connectedAt), verifiedAt: num(c.verifiedAt) };
}
function attemptOf(v) {
  const a = obj(v);
  if (!a || !attemptId(a.id) || !serviceOf(a.service)) return null;
  return { id: a.id, service: a.service, account: accountId(a.account) ? a.account : null, startedAt: num(a.startedAt) ?? 0, expiresAt: num(a.expiresAt) ?? 0 };
}
export const emptyConnections = () => ({ v: 1, connections: [], attempts: [], done: [] });
export function parseConnections(text) {
  if (text == null || !String(text).trim()) return { file: emptyConnections(), error: null };
  let o;
  try { o = JSON.parse(String(text)); } catch { return { file: null, error: "connections.json isn't valid JSON" }; }
  const f = obj(o);
  if (!f || f.v !== 1) return { file: null, error: "connections.json isn't version 1" };
  return { file: { v: 1, connections: arr(f.connections).map(connectionOf).filter(Boolean), attempts: arr(f.attempts).map(attemptOf).filter(Boolean),
    done: arr(f.done).filter(attemptId).slice(-DONE_KEEP) }, error: null };
}
export const serializeConnections = (f) => JSON.stringify(f, null, 2) + "\n";

// Two identities are the same account: the same team and the same person in it.
export const identityMatches = (a, b) => Boolean(a && b && a.team === b.team && a.user === b.user);
// "Acme · Alex (T0123ABC)": the verified identity, as pickers and rows show it.
export const identityLabel = (c) => (c?.identity ? `${c.identity.teamName} · ${c.identity.userName} (${c.identity.team})` : "");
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

// A finished sign-in written into its own workspace's file: the attempt goes (and is remembered as done, so it can't
// finish twice); a verified identity already connected here takes the new account (its id and its sources stay);
// else a new connection. { file, connection, reused } or { error } when the attempt isn't open any more.
export function finishAttempt(file, { attempt, account, identity, now, newId }) {
  if (!file || !attemptId(attempt)) return { error: "No such sign-in" };
  if (file.done.includes(attempt)) return { error: "This sign-in already finished" };
  const a = file.attempts.find((x) => x.id === attempt);
  if (!a) return { error: "This sign-in was cancelled or has expired" };
  const id = identityOf(identity);
  if (!id) return { error: "The service didn't say which account signed in" };
  const done = [...file.done, attempt].slice(-DONE_KEEP);
  const attempts = file.attempts.filter((x) => x.id !== attempt);
  const same = file.connections.find((c) => c.service === a.service && identityMatches(c.identity, id));
  if (same) {
    const connection = { ...same, account, identity: { ...id }, status: "connected", verifiedAt: now };
    return { file: { ...file, attempts, done, connections: file.connections.map((c) => (c.id === same.id ? connection : c)) }, connection, reused: true };
  }
  const connection = { id: newId, service: a.service, name: uniqueName(id.teamName, file.connections), account, identity: id, status: "connected", connectedAt: now, verifiedAt: now };
  return { file: { ...file, attempts, done, connections: [...file.connections, connection] }, connection, reused: false };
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
  if (!file) return { connections: [], attempts: [], error: error ?? "connections.json can't be read" };
  return {
    connections: file.connections.map((c) => ({ id: c.id, service: c.service, name: c.name, identity: { ...c.identity }, status: c.status, connectedAt: c.connectedAt })),
    attempts: file.attempts.map((a) => ({ id: a.id, service: a.service, expiresAt: a.expiresAt })),
    ...(error ? { error } : {}),
  };
}
// A workspace's connections of a service, as a picker lists them (name order). Never preselected: the person picks.
export const pickable = (view, service) => arr(view?.connections).filter((c) => c.service === service && c.status === "connected")
  .sort((a, b) => a.name.localeCompare(b.name));
