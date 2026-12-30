// Workspace connectors' rules (connected accounts read through a Claude account's own claude.ai connectors, or an
// account the gh CLI is signed in to), kept apart from everything that reads files or runs a program so `node --test`
// can check them. Pure: no imports, nothing Node-only. Copied byte for byte to ws-spaces (Workspace settings >
// Connectors) and ws-always (Setup's account picker); the switcher's connectors.js and connectors/*.js (Node) use this copy.
//
// Herdr keeps no provider token, key or password: a read is a short headless `claude -p` run on the Claude account the
// person picked (Settings > Accounts), on Haiku, allowed only that service's read tools by exact name (READ_TOOLS), or
// (GitHub) `gh api` GET calls under one login gh is signed in to, on the paths GH_READS names and no others, with no model.
//
// What is kept, under ~/.herdr/connectors (0700; files 0600; never a token, a raw run output or a prompt):
//   accounts.json            { v: 1, at, claude: [{ id, label, signedIn, servers: { slack: state, … }, checkedAt }], gh: {…} }
//                            what the last look at this Mac's accounts found (cli.js status); a cache for the screens
//   <ws>/connections.json    { v: 2, connections: [connection], pending: [pending] }
//     connection  { id: "c-…", service, name, via: { kind: "claude", account: "<Settings > Accounts id>" } | { kind: "gh", login },
//                   identity: { team, teamName, user, userName, email?, origin? }, status: "connected" | "attention",
//                   why?, attentionAt?, connectedAt, verifiedAt }
//                   (Slack: team the workspace's name as the connector's profile gives it, lowercase; teamName as given;
//                   user the person's Slack user id; userName their display name; origin https://<name>.slack.com once a
//                   listing has shown it. GitHub: team "github.com", user the numeric GitHub user id (it stays through a
//                   login rename), userName the login, origin https://github.com. Google: user and userName the address.
//                   Gmail names no account, so its address comes from the account's latest sent mail: senders are the
//                   addresses that mail came from, top the one most of it came from, both as last confirmed)
//                   seen? { senders, top }: what a Gmail check found instead, for the person to confirm (gmailSenders)
//     pending     { id: "p-…", service, via, identity, at, expiresAt }   an identity read the person hasn't saved yet: never
//                 a connection (nothing reads through it), gone on Cancel, Save or after 10 minutes
//   holds.json               { v: 1, accounts: { "claude:<id>": hold }, connections: { "<ws>/<c-…>": hold } }   reads waiting
//     hold        { kind: "plan" | "rate", at, until, tries }   (a Claude account's plan limit reached; a provider's rate limit)
// A workspace's accounts are its own: nothing here lists another workspace's file. A version 1 connections.json (the
// first build's, which read through another service) is read as empty: none of it is used.

export const DIR = ".herdr/connectors";
export const STORE_KEY = "workspaces.connectors";
export const ASK_KEY = "workspaces.connectors.ask";
export const ANSWER_KEY = "workspaces.connectors.answer";
export const PENDING_MS = 10 * 60e3;       // an identity read waits this long to be saved
export const NAME_MAX = 40;
export const RATE_HOLD_MS = 10 * 60e3;     // a rate limit with no time to retry: the reads wait this long
export const PLAN_HOLD_MS = 60 * 60e3;     // a Claude account's plan limit with no reset time: one try an hour, then 2, 4… (a day at most)

const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export const plainWs = (id) => typeof id === "string" && PLAIN.test(id);
const CONN_ID = /^c-[a-z0-9]{6,20}$/, PENDING_ID = /^p-[a-z0-9]{6,20}$/;
export const connId = (s) => typeof s === "string" && CONN_ID.test(s);
export const pendingId = (s) => typeof s === "string" && PENDING_ID.test(s);
// An account id as Settings > Accounts keeps it (accounts/facts.js validId): main, or 1-32 of a-z, 0-9, - and _.
export const claudeAccountId = (s) => s === "main" || (typeof s === "string" && /^[a-z0-9][a-z0-9_-]{0,31}$/.test(s));
const SLACK_USER = /^[UW][A-Z0-9]{6,}$/, SLACK_ORIGIN = /^https:\/\/[a-z0-9-]+\.slack\.com$/;
export const slackOrigin = (s) => typeof s === "string" && SLACK_ORIGIN.test(s);
const GITHUB_ID = /^[1-9][0-9]{0,14}$/, GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
export const ghLogin = (s) => typeof s === "string" && GITHUB_LOGIN.test(s);
export const GITHUB_ORIGIN = "https://github.com";
export const GOOGLECALENDAR_ORIGIN = "https://calendar.google.com";
export const GMAIL_ORIGIN = "https://mail.google.com";
// A Gmail label a watch can select: a label of the person's own (Label_…) or one of Gmail's that mail arrives under.
// Never Drafts, Spam, Trash, Unread or Chat (nothing arrives there, or membership follows read state).
export const gmailLabelOk = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id) && !/^(DRAFT|SPAM|TRASH|UNREAD|CHAT)$/.test(id);
// A Google account's address (lowercase).
export const GOOGLE_EMAIL = /^[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/;

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === "string" ? v : "");
const num = (v) => (typeof v === "number" && isFinite(v) ? v : null);
export const label = (v, max = 80) => str(v).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

// --- services ---

// The four services the spec names, in their order. `via` is what reaches them: a Claude account's claude.ai connector,
// or gh. ready: it can be added and watched (one that isn't is listed with no way to add it).
export const SERVICES = [
  { id: "slack", name: "Slack", via: "claude", ready: true, what: "Conversations: messages and replies with author, time, excerpt and link" },
  { id: "github", name: "GitHub", via: "gh", ready: true, what: "Pull requests waiting for your review" },
  { id: "googlecalendar", name: "Google Calendar", via: "claude", ready: true, what: "New, moved and cancelled events" },
  { id: "gmail", name: "Gmail", via: "claude", ready: true, what: "Messages under labels you pick" },
];
export const serviceOf = (id) => SERVICES.find((s) => s.id === id) ?? null;

// --- the read run: which claude.ai connector, which tools ---

// The connector's server as a Claude run lists it (its init event's mcp_servers), and the prefix of its tools' names.
export const CONNECTOR_SERVER = { slack: "claude.ai Slack", googlecalendar: "claude.ai Google Calendar", gmail: "claude.ai Gmail" };
export const TOOL_PREFIX = { slack: "mcp__claude_ai_Slack__", googlecalendar: "mcp__claude_ai_Google_Calendar__", gmail: "mcp__claude_ai_Gmail__" };
// The read tools each operation may call, by exact name. A tool this list doesn't name is refused in the run (Claude's
// dontAsk mode refuses what isn't allowed, and every other tool the connector offers is denied by name), so a new or
// renamed connector tool never becomes callable by itself. identity: who the account is; browse: Setup's search of
// conversations and people (names and ids, no message); talks: what a picked person or conversation opens (its id, its
// kind, a channel's name: asked over a time that hasn't come, so no message); watch: an approved source's read; lookup: an agent's one-time
// read the person allowed once (herdr-ws-connector request): the fewest tools that read it.
// Google Calendar's connector is Google's own Calendar MCP server (calendarmcp.googleapis.com/mcp/v1); its names here are
// Google's published ones (list_events, get_event, list_calendars). identity: list_events on the primary calendar over
// an empty instant (its title is the account's address; no event comes back); browse: that, and list_calendars (names
// and ids, never an event); watch: list_events over the source's dates, and get_event for a followed meeting that left
// them. search_events and suggest_time are reads Herdr doesn't need: refused like any tool not named here.
// Gmail's connector is Google's own Gmail MCP server (gmailmcp.googleapis.com/mcp/v1); its names here are Google's
// published ones, each marked read-only there. identity: search_threads on the account's sent mail, metadata only (its
// sender is the address; the server has no profile tool); browse: that, and list_labels (names and ids, never a
// message); watch: those, search_threads on each selected label (metadata only: ids, dates and labels), and get_message
// in MINIMAL format for a message not seen yet (sender, subject, snippet; never the body or an attachment). get_thread,
// get_draft, list_drafts and list_filters are reads Herdr doesn't need: refused like any tool not named here.
export const READ_TOOLS = {
  slack: {
    identity: ["slack_read_user_profile"],
    browse: ["slack_read_user_profile", "slack_search_channels", "slack_search_users"],
    talks: ["slack_read_user_profile", "slack_read_channel", "slack_search_users"],
    watch: ["slack_read_user_profile", "slack_read_channel", "slack_read_thread"],
    lookup: ["slack_read_user_profile", "slack_read_channel"],
  },
  googlecalendar: {
    identity: ["list_events"],
    browse: ["list_events", "list_calendars"],
    watch: ["list_events", "get_event"],
    lookup: ["list_events"],
  },
  gmail: {
    identity: ["search_threads"],
    browse: ["search_threads", "list_labels"],
    watch: ["search_threads", "list_labels", "get_message"],
    lookup: ["search_threads", "get_message"],
  },
};
// The tools that write, named so they are denied even if a person's own settings allow them. Never in any read list.
export const WRITE_TOOLS = {
  slack: ["slack_send_message", "slack_send_message_draft", "slack_schedule_message", "slack_create_canvas", "slack_update_canvas"],
  googlecalendar: ["create_event", "update_event", "delete_event", "respond_to_event"],
  // Everything Google's reference lists that sends, drafts, labels, filters, trashes or marks spam (marking read is a
  // label change: update_message_labels or unlabel_message removing UNREAD). Its reference lists no delete tool.
  gmail: ["send_message", "reply", "forward", "create_draft", "update_draft", "create_label", "update_label", "create_filter", "label_message", "label_thread",
    "unlabel_message", "unlabel_thread", "update_message_labels", "trash_message", "trash_thread", "untrash_message", "untrash_thread", "mark_message_spam",
    "mark_thread_spam", "unmark_message_spam", "unmark_thread_spam", "apply_sensitive_message_label", "apply_sensitive_thread_label"],
};
// GitHub is read through gh, not a model: `gh api` GET calls on these paths only ({owner}, {repo} and {number} filled
// in, a query string of plain words after them). Anything else is refused before gh is started (connectors/github.js).
// identity: who the login is; browse: Setup's list of repositories (names and ids, never a pull request); watch: an
// approved source's read (open pull requests, one pull request, its reviews).
export const GH_READS = {
  identity: ["user"],
  browse: ["user", "user/repos"],
  watch: ["user", "repos/{owner}/{repo}/pulls", "repos/{owner}/{repo}/pulls/{number}", "repos/{owner}/{repo}/pulls/{number}/reviews"],
  // A one-time lookup: who the login is, the asked repository by its name (its id, to check every pull request against),
  // and its open pull requests.
  lookup: ["user", "repos/{owner}/{repo}", "repos/{owner}/{repo}/pulls"],
};
const GH_WORDS = { "user": "who the login is", "user/repos": "the repositories it can see (names only)", "repos/{owner}/{repo}/pulls": "a picked repository's open pull requests",
  "repos/{owner}/{repo}/pulls/{number}": "one of those pull requests", "repos/{owner}/{repo}/pulls/{number}/reviews": "its reviews", "repos/{owner}/{repo}": "the repository by its name" };
// The model every read run uses (spec Q7, Q8): the smallest, so a check uses little of the account's plan.
export const READ_MODEL = "haiku";
export const toolNames = (service, op) => arr(READ_TOOLS[service]?.[op]).map((t) => `${TOOL_PREFIX[service]}${t}`);
export const writeToolNames = (service) => arr(WRITE_TOOLS[service]).map((t) => `${TOOL_PREFIX[service]}${t}`);
// What a source's approval pins of its reads: the model and the exact tools (GitHub: gh and the exact GET paths). A
// change to either (Herdr's list or the model) needs the source approved again.
export const accessOf = (service, op = "watch") => (service === "github" ? `gh:${arr(GH_READS[op]).map((p) => `GET ${p}`).join(",")}`
  : `${READ_MODEL}:${toolNames(service, op).join(",")}`).slice(0, 600);
// "read user profile, read channel, read thread": the tools in words, for approval (GitHub: what its GET calls read).
export const toolWords = (service, op = "watch") => (service === "github" ? arr(GH_READS[op]).map((p) => GH_WORDS[p] ?? p).join(", ")
  : arr(READ_TOOLS[service]?.[op]).map((t) => t.replace(/^slack_/, "").replace(/_/g, " ")).join(", "));

// A connector's state on one Claude account, as the account check found it: "connected" (its tools answer),
// "needs-auth" (added in claude.ai but not authorized), "absent" (not set up for this account), "failed" (it didn't
// connect), or null (not looked at yet).
export const CONNECTOR_STATES = ["connected", "needs-auth", "absent", "failed"];
// Where each fix is made.
export const CLAUDE_CONNECTORS_URL = "https://claude.ai/settings/connectors";

// --- this Mac's accounts (accounts.json, written by cli.js status) ---

export function parseAccounts(text) {
  let o = null;
  try { o = text == null || !String(text).trim() ? null : JSON.parse(String(text)); } catch { o = null; }
  const f = obj(o);
  if (!f || f.v !== 1) return null;
  const claude = arr(f.claude).filter((a) => obj(a) && claudeAccountId(a.id)).map((a) => {
    const servers = {};
    for (const [k, v] of Object.entries(obj(a.servers) ?? {})) if (CONNECTOR_SERVER[k] && CONNECTOR_STATES.includes(v)) servers[k] = v;
    return { id: a.id, label: label(a.label, 60) || a.id, signedIn: a.signedIn === true ? true : a.signedIn === false ? false : null, servers, checkedAt: num(a.checkedAt), ...(a.error ? { error: label(a.error, 200) } : {}) };
  });
  const g = obj(f.gh);
  const gh = g ? { installed: g.installed === true, logins: arr(g.logins).filter((l) => GITHUB_LOGIN.test(str(l))), checkedAt: num(g.checkedAt) } : null;
  return { v: 1, at: num(f.at), installed: f.installed !== false, claude, gh };
}
export const serializeAccounts = (a) => JSON.stringify(a, null, 2) + "\n";

// Why a service has no usable account on this Mac, with the way to fix it, or null when one is usable (Criterion 1).
//   { why, words, fix: "accounts" | "claude-connectors" | "gh-login" | "install" | "check" }
// The words name each Claude account whose connector isn't usable (by its Settings > Accounts name).
export function serviceNeed(accounts, service) {
  const s = serviceOf(service);
  if (!s) return null;
  if (!accounts) return { why: "unchecked", words: "Herdr hasn't looked at this Mac's accounts yet.", fix: "check" };
  if (s.via === "gh") {
    if (!accounts.gh?.installed) return { why: "no-gh", words: "The gh command isn't installed: install GitHub's CLI, then sign in with gh auth login.", fix: "gh-login" };
    if (!accounts.gh.logins.length) return { why: "gh-signed-out", words: "gh isn't signed in to GitHub: run gh auth login in a terminal, then Check again.", fix: "gh-login" };
    return null;
  }
  if (!accounts.installed) return { why: "no-claude", words: "Claude Code isn't installed on this Mac: Herdr reads through a Claude account's connectors.", fix: "install" };
  const signed = accounts.claude.filter((a) => a.signedIn !== false);
  if (!signed.length) return { why: "no-account", words: "No Claude account is signed in. Add or sign in to one in Settings > Accounts.", fix: "accounts" };
  if (signed.some((a) => a.servers[service] === "connected")) return null;
  const name = s.name;
  const off = signed.map((a) => `${a.label}${a.servers[service] === "needs-auth" ? " (not authorized)" : a.servers[service] === "failed" ? " (didn't connect)" : a.servers[service] ? "" : " (not checked)"}`);
  return { why: "not-authorized", words: `The claude.ai ${name} connector isn't authorized for ${off.join(", ")}. Authorize it in claude.ai (Settings > Connectors), signed in as that account, then Check again.`, fix: "claude-connectors" };
}
// The Claude accounts a service can be added from (its connector answers), main first.
export const usableAccounts = (accounts, service) => arr(accounts?.claude).filter((a) => a.signedIn !== false && a.servers?.[service] === "connected");
// The commands a GitHub fix is made with, in a terminal (Herdr never signs gh in or out itself).
export const GH_LOGIN_COMMAND = "gh auth login", GH_REFRESH_COMMAND = "gh auth refresh";
// Setup's way to a missing account (criterion 15): a workspace with no account of the service gets the one step that
// stands between it and one. { fix, words, button }: fix "add" (this Mac can supply it: add it in Connectors, where its
// identity is read), else serviceNeed's fix (accounts: Settings > Accounts; claude-connectors: claude.ai's connector
// settings; gh-login: gh auth login in a terminal; check: look at this Mac's accounts; install: nothing Herdr can open).
export function addWay(accounts, service) {
  const s = serviceOf(service);
  if (!s) return null;
  const need = serviceNeed(accounts, service);
  if (need) return { fix: need.fix, words: need.words, button: { accounts: "Open Settings > Accounts", "claude-connectors": "Open claude.ai connectors", "gh-login": `Copy ${GH_LOGIN_COMMAND}`, check: "Check accounts" }[need.fix] ?? null };
  const from = s.via === "gh" ? arr(accounts?.gh?.logins).map((l) => `gh: ${l}`) : usableAccounts(accounts, service).map((a) => `Claude: ${a.label}`);
  return { fix: "add", words: `${from.slice(0, 3).join(", ")}${from.length > 3 ? ` and ${from.length - 3} more` : ""} can read ${s.name}: add ${from.length === 1 ? "it" : "one"} to this workspace in Connectors (Herdr reads who it is first). This form waits here as it is, and you pick the account after.`,
    button: `Add a ${s.name} account` };
}
// "Claude: Work": a Claude account as the rows name it.
export const viaLabel = (via, accounts = null) => {
  if (via?.kind === "gh") return `gh: ${via.login}`;
  const a = arr(accounts?.claude).find((x) => x.id === via?.account);
  return `Claude: ${a?.label ?? (via?.account === "main" ? "main account" : `account ${via?.account ?? "?"}`)}`;
};

// --- a workspace's connections ---

// A Gmail account's senders as kept, { senders, top }, or null.
const SENDERS_MAX = 20;
const addresses = (v) => arr(v).map((x) => str(x).trim().toLowerCase()).filter((x) => GOOGLE_EMAIL.test(x));
function sendersOf(v) {
  const senders = [...new Set(addresses(v?.senders))].slice(0, SENDERS_MAX);
  return senders.length ? { senders, top: senders.includes(v.top) ? v.top : senders[0] } : null;
}
// Who a mailbox is, from the senders of its latest sent mail (sent: one per message, newest first): { user, userName,
// senders, top }. An address proves little by itself: another mailbox can send as it too (a send-as alias). So a known
// account (expect: its identity) is the same one only while every sender is one it was confirmed with and the same one
// is used most. A new sender, or another one used most, comes back `unsure`: it may be another mailbox, and only the
// person can say. None of its senders: another account.
export function gmailSenders(sent, expect = null) {
  const list = addresses(sent), n = {};
  for (const x of list) n[x] = (n[x] ?? 0) + 1;
  const known = expect ? sendersOf(expect) ?? { senders: [expect.user], top: expect.user } : null;
  const most = Math.max(0, ...Object.values(n));
  const top = known && n[known.top] === most ? known.top : list.find((x) => n[x] === most) ?? null;
  const senders = [...new Set([top, ...list])].filter(Boolean).slice(0, SENDERS_MAX);
  if (!known || !senders.some((x) => known.senders.includes(x))) return { user: top, userName: top, senders, top };
  const sure = top === known.top && senders.every((x) => known.senders.includes(x));
  return { user: expect.user, userName: expect.user, ...(sure ? known : { senders, top, unsure: true }) };
}
// What the person confirms, as one text: the prompt sends back what it showed, and only that is taken as confirmed.
export const seenKey = (s) => (s ? `${s.top} ${[...s.senders].sort().join(",")}` : "");
// Gmail's note wherever its address is shown: how Herdr knows it, and that the connector doesn't say.
export const GMAIL_NOTE = "Gmail's connector doesn't name the account: Herdr reads the address from its latest sent mail";

// A verified identity in its service's shape, or null.
function identityOf(v, service = "slack") {
  const i = obj(v);
  if (!i) return null;
  if (service === "github") {
    const user = GITHUB_ID.test(String(i.user ?? "")) ? String(i.user) : null, login = GITHUB_LOGIN.test(str(i.userName)) ? i.userName : null;
    return user && login ? { team: "github.com", teamName: "GitHub", user, userName: login, origin: GITHUB_ORIGIN } : null;
  }
  if (service === "googlecalendar" || service === "gmail") {
    const email = str(i.user).toLowerCase();
    return GOOGLE_EMAIL.test(email) ? { team: "google.com", teamName: "Google", user: email, userName: email, origin: service === "gmail" ? GMAIL_ORIGIN : GOOGLECALENDAR_ORIGIN,
      ...(service === "gmail" ? sendersOf(i) ?? { senders: [email], top: email } : {}) } : null;
  }
  const user = SLACK_USER.test(str(i.user)) ? i.user : null;
  if (!user) return null;
  const teamName = label(i.teamName, 80);
  const email = label(i.email, 200).toLowerCase();
  return { team: label(i.team, 80).toLowerCase() || teamName.toLowerCase() || "slack", teamName: teamName || "Slack", user, userName: label(i.userName) || user,
    ...(/^[^@\s]{1,64}@[^@\s]{1,200}$/.test(email) ? { email } : {}), origin: slackOrigin(i.origin) ? i.origin : null };
}
// A Slack identity from the connector's profile answer (the read run's structured output): { user, userName, teamName,
// email }. The workspace's name is its team (lowercase): another workspace, or another person, is another identity.
export const slackIdentityOf = (o) => identityOf({ user: str(o?.user).trim(), userName: o?.userName, teamName: o?.teamName, team: o?.teamName, email: o?.email }, "slack");
function viaOf(v) {
  const x = obj(v);
  if (x?.kind === "claude" && claudeAccountId(x.account)) return { kind: "claude", account: x.account };
  if (x?.kind === "gh" && GITHUB_LOGIN.test(str(x.login))) return { kind: "gh", login: x.login };
  return null;
}
function connectionOf(v) {
  const c = obj(v);
  if (!c || !connId(c.id) || !serviceOf(c.service)) return null;
  const via = viaOf(c.via), identity = identityOf(c.identity, c.service);
  if (!via || !identity) return null;
  return { id: c.id, service: c.service, name: label(c.name, NAME_MAX) || nameBase(identity, c.service), via, identity,
    status: c.status === "connected" ? "connected" : "attention",
    ...(c.status !== "connected" ? { why: label(c.why, 240) || null, attentionAt: num(c.attentionAt), ...(c.service === "gmail" && sendersOf(c.seen) ? { seen: sendersOf(c.seen) } : {}) } : {}),
    connectedAt: num(c.connectedAt), verifiedAt: num(c.verifiedAt) };
}
function pendingOf(v) {
  const p = obj(v);
  if (!p || !pendingId(p.id) || !serviceOf(p.service)) return null;
  const via = viaOf(p.via), identity = identityOf(p.identity, p.service);
  return via && identity ? { id: p.id, service: p.service, via, identity, at: num(p.at) ?? 0, expiresAt: num(p.expiresAt) ?? 0 } : null;
}
export const emptyConnections = () => ({ v: 2, connections: [], pending: [] });
export function parseConnections(text) {
  if (text == null || !String(text).trim()) return { file: emptyConnections(), error: null };
  let o;
  try { o = JSON.parse(String(text)); } catch { return { file: null, error: "connections.json isn't valid JSON" }; }
  const f = obj(o);
  // The first build's file (version 1): nothing in it is used; it's replaced on the next change.
  if (f && f.v === 1) return { file: emptyConnections(), error: null, old: true };
  if (!f || f.v !== 2) return { file: null, error: "connections.json isn't version 2" };
  return { file: { v: 2, connections: arr(f.connections).map(connectionOf).filter(Boolean), pending: arr(f.pending).map(pendingOf).filter(Boolean) }, error: null };
}
export const serializeConnections = (f) => JSON.stringify(f, null, 2) + "\n";

// A new connection's name: Slack's workspace name, GitHub's login, a Google account's address.
const nameBase = (id, service) => (service === "github" || service === "googlecalendar" || service === "gmail" ? id.userName : id.teamName);
// Two identities are the same account: the same team and the same person in it (GitHub: the same user id). One Herdr
// isn't sure of (gmailSenders) matches nothing.
export const identityMatches = (a, b) => Boolean(a && b && !a.unsure && !b.unsure && a.team === b.team && a.user === b.user);
// Why a read's identity (me) isn't a connection's, in the words Connectors and the report show.
export function mismatchWords(c, me) {
  if (!me?.unsure) return `${c.name} now reads as ${identityLabel({ service: c.service, identity: me })}, not the account it was added as (${identityLabel(c)})`;
  const others = me.senders.length - 1;
  return `${c.name} may be another mailbox now: its latest sent mail comes ${others ? "mostly " : ""}from ${me.top}${others ? ` (and ${others === 1 ? me.senders[1] : `${others} more addresses`})` : ""}, which isn't how it was confirmed`;
}
// "Acme · Alex (U0123ABC)": the verified identity, as pickers and rows show it.
export const identityLabel = (c) => (!c?.identity ? "" : c.service === "github" ? `@${c.identity.userName} on GitHub (id ${c.identity.user})`
  : c.service === "googlecalendar" ? `${c.identity.userName} on Google Calendar` : c.service === "gmail" ? `${c.identity.userName} on Gmail`
  : `${c.identity.teamName} · ${c.identity.userName} (${c.identity.user})`);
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
// The name a pending identity is offered under: the workspace's name, made unique here.
export const suggestedName = (file, p) => uniqueName(nameBase(p.identity, p.service), file?.connections ?? []);

// A pending identity saved as a connection under the person's name (criterion 2). The same verified identity of the
// same service already here (through any Claude account) is refused: one connection per identity, so two names never
// stand for one account. address: which of a Gmail account's senders is its own, said by the person when its sent mail
// comes from more than one. { file, connection } or { error, outcome }.
export function savePending(file, { pending, name, address = null, now, newId }) {
  if (!file || !pendingId(pending)) return { error: "No such identity check", outcome: "gone" };
  const p = file.pending.find((x) => x.id === pending);
  if (!p) return { error: "This identity check was cancelled or has expired: add the account again", outcome: "gone" };
  if (now >= p.expiresAt) return { error: "This identity check is over 10 minutes old: add the account again", outcome: "expired" };
  const why = connectionNameProblem(name, file.connections, null);
  if (why) return { error: why, outcome: "name" };
  const identity = { ...p.identity };
  if ((identity.senders?.length ?? 0) > 1) {
    if (!identity.senders.includes(address)) return { error: "Its sent mail comes from more than one address: pick the one that is this account's", outcome: "address" };
    Object.assign(identity, { user: address, userName: address });
  }
  const same = file.connections.find((c) => c.service === p.service && identityMatches(c.identity, identity));
  if (same) return { error: `${same.name} is already this account (${identityLabel(same)}): nothing was added`, outcome: "duplicate" };
  const connection = { id: newId, service: p.service, name: label(name, NAME_MAX), via: { ...p.via }, identity, status: "connected", connectedAt: now, verifiedAt: now };
  return { file: { ...file, pending: file.pending.filter((x) => x.id !== pending), connections: [...file.connections, connection] }, connection };
}
// Pending identities past their time, dropped.
export const prunePending = (file, now) => ({ ...file, pending: arr(file?.pending).filter((p) => now < p.expiresAt) });

// --- what the screens get (shared "workspaces.connectors") ---

// { at, accounts (parseAccounts, or null), checking, holds, ws: { [ws]: { connections: [{ id, service, name, via,
// identity, status, why, connectedAt }], pending: [{ id, service, via, identity, expiresAt }], error? } } }. Nothing secret.
export function wsView(file, error = null) {
  if (!file) return { connections: [], pending: [], error: error ?? "connections.json can't be read" };
  return {
    connections: file.connections.map((c) => ({ id: c.id, service: c.service, name: c.name, via: { ...c.via }, identity: { ...c.identity }, status: c.status, why: c.why ?? null,
      attentionAt: c.attentionAt ?? null, ...(c.seen ? { seen: c.seen } : {}), connectedAt: c.connectedAt })),
    pending: file.pending.map((p) => ({ id: p.id, service: p.service, via: { ...p.via }, identity: { ...p.identity }, expiresAt: p.expiresAt })),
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
// stands: "none" (no account connected here), "choose" (accounts, none picked), "picked", "attention" (picked, its
// connector stopped answering or it reported another identity: fixed in Connectors, the selection stays) or "gone"
// (picked, not connected here any more).
export function accountStep(view, service, picked) {
  const conns = pickable(view, service);
  const c = picked ? arr(view?.connections).find((x) => x.id === picked && x.service === service) ?? null : null;
  const state = !picked ? (conns.length ? "choose" : "none") : !c ? "gone" : c.status !== "connected" ? "attention" : "picked";
  return { conns, state, connection: c };
}
// Accounts added since the person pressed Add from this form (known: the ids there then), so the form can say
// which one is new. Still not picked for them.
export const newAccounts = (conns, known) => (Array.isArray(known) ? arr(conns).filter((c) => !known.includes(c.id)) : []);

// Another account (or, for Slack, a token from Secrets) picked: what was listed and picked for the old one goes and
// an answer still coming for it no longer fits. The same one again changes nothing. Returns whether it changed.
export function pickAccount(f, id, { secret = null } = {}) {
  if (!f || ((f.connection ?? null) === (id ?? null) && (f.secret ?? null) === (secret ?? null))) return false;
  const p = PICKS[f.kind];
  Object.assign(f, { connection: id ?? null, browse: null, me: null, meName: null, gen: (num(f.gen) ?? 0) + 1, ...(p ? { [p.field]: {} } : {}) });
  if (f.kind === "slack") Object.assign(f, { secret: secret ?? null, team: null, teamName: null, origin: null, people: {}, kinds: {}, waits: [], looking: null, dms: {}, who: {}, handles: {}, link: null, said: null });
  return true;
}
// People, those of one name told apart (mark): by their handles, else by a title no other of them has, else by the end of
// their ids.
export function markPeople(users) {
  const plain = (u) => str(u.displayName).trim().toLowerCase(), by = new Map();
  for (const u of users) { const k = plain(u); if (by.has(k)) by.get(k).push(u); else by.set(k, [u]); }
  return users.map((x) => {
    const same = by.get(plain(x)), { mark, ...u } = x;
    return same.length < 2 ? (mark == null ? x : u) : { ...u, mark: u.name ? `@${u.name}` : u.title && same.filter((y) => y.title === u.title).length < 2 ? u.title : `ID ending ${str(u.id).slice(-4)}` };
  });
}
// A load starting (more: the next page of what's listed): the ticket its answer must still fit.
// query: the words a connector search asks for (Slack's connector finds conversations and people by name; it has no
// "list everything").
export function browseTicket(f, { more = false, query = null } = {}) {
  f.gen = (num(f.gen) ?? 0) + 1;
  const after = more ? f.browse?.data?.next ?? null : null;
  const q = more ? f.browse?.data?.query ?? null : label(query, 80) || null;
  f.browse = after ? { ...f.browse, loadingMore: true, moreError: null } : { loading: true, query: q };
  return { gen: f.gen, connection: f.connection ?? null, secret: f.secret ?? null, after, query: q };
}
export const ticketFits = (f, t) => Boolean(f && t && f.gen === t.gen && (f.connection ?? null) === t.connection && (f.secret ?? null) === t.secret);
// An answer (the connectors' browse JSON, or { ok: false, outcome, error } when none came) into the form, if its
// ticket still fits: a list sorted and made searchable, a later page joined to it (each id once), a refusal kept with
// its kind (no_permission, attention, identity, rate, …). Returns whether it was taken.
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
  const data = { ...j, [p.list]: list, query: t.query ?? null };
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
// How each service's account gets a missing permission back, and the action that goes there.
export const REGRANT = {
  slack: "Check its Slack connector's access in claude.ai (Settings > Connectors), signed in as that Claude account",
  github: `Give gh's sign-in for it access to the repositories (${GH_REFRESH_COMMAND} in a terminal; for an organization, its owner may need to approve GitHub CLI)`,
  googlecalendar: "Check its Google Calendar connector's access in claude.ai (Settings > Connectors), signed in as that Claude account",
  gmail: "Check its Gmail connector's access in claude.ai (Settings > Connectors), signed in as that Claude account",
};
const REGRANT_ACTION = { slack: "claude-connectors", github: "gh-refresh", googlecalendar: "claude-connectors", gmail: "claude-connectors" };
// What one more page costs: a short read run on the account's plan, or (GitHub) a gh api call with no model.
export const FURTHER_COST = { slack: "one more short read run on Haiku", github: "one more gh api call, no model", googlecalendar: "one more short read run on Haiku", gmail: "one more short read run on Haiku" };
const EMPTY = {
  slack: (n) => `${n} lists no channel or DM Herdr can watch. Join or start one in Slack, then Load again.`,
  github: (n) => `${n} can't see any repository. Create one or get access on GitHub, then Load again, or pick another account.`,
  googlecalendar: (n, d) => `${n} has no calendar whose events can be read${d.freeBusy ? ` (${d.freeBusy} show free/busy only)` : ""}. Ask for “See all event details” on one, then Load again.`,
  gmail: (n) => `${n} has no label a watch can use. Make one in Gmail, then Load again.`,
};
// The resource step as it stands (render reads this; it never asks anything): { state, text?, actions, hits, list,
// next, stale? }. state: idle · loading · no_permission · attention · identity · rate · plan · error · empty · no_match ·
// list. Each state that stops the person has its own words and its own way on (actions: load, further, clear,
// connectors, claude-connectors, gh-refresh, other).
// searches: the account is searched by words (Slack's connector has no "list everything"), for people and channels at once:
// what's shown is what Slack found for the words searched (never filtered again here), nothing found is a no match, and
// words typed since are `stale` (Search asks for them: one read run per press, never per keystroke).
export function pickerView(f, { query = "", account = "This account", searches = false } = {}) {
  const p = PICKS[f?.kind];
  const b = f?.browse ?? null;
  if (!p || !b) return { state: "idle", actions: ["load"], hits: [], list: [], next: null };
  if (b.loading) return { state: "loading", actions: [], hits: [], list: [], next: null };
  if (b.error) {
    if (b.why === "no_permission") return { state: "no_permission", text: `${b.error}. ${REGRANT[f.kind]}, then ${searches ? "Search" : "Load"} again, or pick another account. What you picked stays.`, actions: [REGRANT_ACTION[f.kind], "load", "other"], hits: [], list: [], next: null };
    if (b.why === "attention") return { state: "attention", text: `${b.error}. What you picked stays.`, actions: ["connectors", "other"], hits: [], list: [], next: null };
    if (b.why === "identity") return { state: "identity", text: `${b.error}. Check that account in Connectors; nothing falls back to another one.`, actions: ["connectors", "other"], hits: [], list: [], next: null };
    if (b.why === "rate" || b.why === "plan") return { state: b.why, text: `${b.error}. What you picked stays.`, actions: ["load"], hits: [], list: [], next: null };
    return { state: "error", text: searches ? `${b.error}. What you picked stays.` : b.error, actions: ["load"], hits: [], list: [], next: null };
  }
  const d = b.data, list = arr(d?.[p.list]), next = d?.next ?? null;
  if (searches) {
    const q = str(query).trim(), stale = Boolean(q) && q !== str(d?.query);
    if (!list.length && !arr(d?.users).length && !next) return { state: "no_match", text: `Nothing in ${account} matches “${str(d?.query)}”. For a group DM, paste a link to any message in it.`, actions: [], hits: [], list, next, stale };
    return { state: "list", actions: next ? ["further"] : [], hits: list, list, next, stale };
  }
  if (!list.length && !next) return { state: "empty", text: EMPTY[f.kind](account, d ?? {}), actions: ["load", "other"], hits: [], list, next };
  const hits = searchHits(f, query, list);
  const q = str(query).trim();
  if (q && !hits.length) return { state: "no_match", text: next ? `No ${p.one} matches “${q}” among the ${list.length} listed so far. Search further to look through the rest of ${account} (${FURTHER_COST[f.kind]}).`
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
  if (!p) return "Pick a kind of source.";
  if (!f.connection && !(f.kind === "slack" && f.secret)) return f.kind === "slack" ? "Pick a Slack token first." : `Pick a ${serviceOf(f.kind)?.name ?? f.kind} account first.`;
  if (!Object.keys(obj(f[p.field]) ?? {}).length) return `Pick at least one ${p.one} first.`;
  return null;
}

// --- reads waiting: a Claude account's plan limit reached, or one account rate limited (holds.json) ---

// A reader that met either writes a hold; while it lasts no check runs the reader again (the runner records why and
// when it tries again), so a limit isn't hammered. Local sources and other accounts go on.
export const emptyHolds = () => ({ v: 1, accounts: {}, connections: {} });
function holdOf(v) {
  const h = obj(v);
  if (!h || !["plan", "rate"].includes(h.kind) || num(h.until) == null) return null;
  return { kind: h.kind, at: num(h.at) ?? 0, until: h.until, tries: Math.max(1, Math.min(20, num(h.tries) ?? 1)) };
}
export function parseHolds(text) {
  let o = null;
  try { o = text == null || !String(text).trim() ? null : JSON.parse(String(text)); } catch { o = null; }
  const f = obj(o);
  if (!f || f.v !== 1) return emptyHolds();
  const connections = {}, accounts = {};
  for (const [k, v] of Object.entries(obj(f.connections) ?? {})) { const h = holdOf(v); if (h && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\/c-[a-z0-9]{6,20}$/.test(k)) connections[k] = h; }
  for (const [k, v] of Object.entries(obj(f.accounts) ?? {})) { const h = holdOf(v); if (h && /^claude:[a-z0-9][a-z0-9_-]{0,31}$/.test(k)) accounts[k] = h; }
  return { v: 1, accounts, connections };
}
export const serializeHolds = (h) => JSON.stringify(h, null, 2) + "\n";
// The key a Claude account's plan hold is kept under.
export const accountKey = (via) => (via?.kind === "claude" && claudeAccountId(via.account) ? `claude:${via.account}` : null);
// A hold noted: a Claude account's plan limit (until its reset when the run said it, else backing off 1, 2, 4… hours,
// a day at most), or one connection's rate limit (its retry time, else 10 minutes).
export function noteHold(holds, { kind, ws = null, connection = null, via = null, retryAfterS = null, until = null, now }) {
  const h = { ...emptyHolds(), ...(holds ?? {}), accounts: { ...(holds?.accounts ?? {}) }, connections: { ...(holds?.connections ?? {}) } };
  const key = accountKey(via);
  if (kind === "plan" && key) {
    const tries = (h.accounts[key]?.tries ?? 0) + 1;
    const end = Number(until) > now ? Math.min(now + 7 * 24 * 3600e3, Number(until)) : now + Math.min(24 * 3600e3, PLAN_HOLD_MS * 2 ** (tries - 1));
    h.accounts[key] = { kind, at: now, until: end, tries };
  } else if (kind === "rate" && plainWs(ws) && connId(connection)) {
    const ms = Number(retryAfterS) > 0 ? Math.min(24 * 3600e3, Number(retryAfterS) * 1000) : RATE_HOLD_MS;
    h.connections[`${ws}/${connection}`] = { kind: "rate", at: now, until: now + ms, tries: 1 };
  }
  return h;
}
// What holds a connection's reads now: its Claude account's plan limit, else its own rate limit. null when nothing.
export function holdFor(holds, ws, connection, now, via = null) {
  const key = accountKey(via);
  const a = key ? holds?.accounts?.[key] : null;
  if (a && now < a.until) return { ...a, scope: "account" };
  const c = holds?.connections?.[`${ws}/${connection}`];
  return c && now < c.until ? { ...c, scope: "connection" } : null;
}
const hhmm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
// The hold in words: what's affected, since when, when Herdr tries again.
export function holdWords(h, name = "this account", accountName = "its Claude account") {
  if (!h) return "";
  return h.kind === "plan"
    ? `${accountName} reached its plan's usage limit (seen ${hhmm(h.at)}). Reads through it wait; Herdr tries again at ${hhmm(h.until)}.`
    : `${name} is rate limited (seen ${hhmm(h.at)}). Its reads wait until ${hhmm(h.until)}; other accounts go on.`;
}

// --- what one read run used (measured.json, written by the readers; Setup's estimate shows it) ---
// { v: 1, services: { [service]: { quiet?: { at, run }, data?: { at, run } } } }: per service the newest scheduled read run
// that found nothing new and the newest that handed something over, each as the run reported it at its end (tokens, and
// the cost Claude prints at list price). Never a payload. Mac-wide: what a read costs doesn't depend on the workspace.
const RUN_KEYS = ["inputTokens", "outputTokens", "cacheReadTokens", "cacheCreationTokens", "costUSD", "turns", "ms"];
export function runUseOf(v) {
  const u = obj(v);
  if (!u || num(u.outputTokens) == null) return null;
  const out = {};
  for (const k of RUN_KEYS) if (num(u[k]) != null && u[k] >= 0) out[k] = u[k];
  if (str(u.model)) out.model = label(u.model, 60);
  return out;
}
export const emptyMeasured = () => ({ v: 1, services: {} });
export function parseMeasured(text) {
  let o = null;
  try { o = text == null || !String(text).trim() ? null : JSON.parse(String(text)); } catch { o = null; }
  const f = obj(o);
  if (!f || f.v !== 1) return emptyMeasured();
  const services = {};
  for (const s of SERVICES) {
    const m = obj(obj(f.services)?.[s.id]);
    if (!m) continue;
    const one = {};
    for (const k of ["quiet", "data"]) { const run = runUseOf(m[k]?.run); if (run && num(m[k].at) != null) one[k] = { at: m[k].at, run }; }
    if (one.quiet || one.data) services[s.id] = one;
  }
  return { v: 1, services };
}
export const serializeMeasured = (m) => JSON.stringify(m, null, 2) + "\n";
// One more measured run: kind "quiet" (nothing new) or "data" (something handed over); an older one changes nothing.
export function noteMeasured(m, { service, kind, run, at }) {
  const use = runUseOf(run);
  if (!serviceOf(service) || !["quiet", "data"].includes(kind) || !use || num(at) == null) return m ?? emptyMeasured();
  const f = m?.v === 1 ? m : emptyMeasured();
  const cur = f.services?.[service] ?? {};
  if (cur[kind] && cur[kind].at > at) return f;
  return { v: 1, services: { ...f.services, [service]: { ...cur, [kind]: { at, run: use } } } };
}

// --- what stopped a connection, and where it's fixed (criterion 10, F1) ---
// From the last look at this Mac's accounts (accounts.json) and the connection's own attention: { words, fix } with fix
// "accounts" (Settings > Accounts), "claude-connectors" (claude.ai's connectors page), "gh-login" (gh auth login in a
// terminal), "confirm" (a Gmail account that may be another mailbox: the person says it's the same one, or removes it) or
// null (another identity: nothing to fix there; remove it, or add that account under its own name). Null when
// nothing is wrong. Only what the look found for certain counts (signed out, gone, not authorized), never a failed start.
export function connectionTrouble(c, accounts) {
  if (!c) return null;
  const name = serviceOf(c.service)?.name ?? c.service;
  if (c.via?.kind === "gh") {
    if (accounts?.gh && accounts.gh.installed && !accounts.gh.logins.includes(c.via.login))
      return { words: `gh isn't signed in as ${c.via.login} any more: run gh auth login in a terminal (as ${c.via.login}), then Check again`, fix: "gh-login" };
  } else if (c.via?.kind === "claude" && accounts) {
    const a = arr(accounts.claude).find((x) => x.id === c.via.account);
    const who = viaLabel(c.via, accounts);
    if (!a && arr(accounts.claude).length) return { words: `${who} isn't in Settings > Accounts any more: add it again there, then Check again`, fix: "accounts" };
    if (a?.signedIn === false) return { words: `${who} is signed out: sign in again in Settings > Accounts, then Check again`, fix: "accounts" };
    const st = a?.servers?.[c.service];
    if (a && (st === "needs-auth" || st === "absent"))
      return { words: `The claude.ai ${name} connector isn't ${st === "absent" ? "set up" : "authorized"} for ${who}: ${st === "absent" ? "add" : "authorize"} it in claude.ai (Settings > Connectors), signed in as that account, then Check again`, fix: "claude-connectors" };
  }
  if (c.status === "connected") return null;
  const why = str(c.why) || "It stopped answering";
  // Maybe another mailbox (Gmail): only the person can say, from the addresses its sent mail came from.
  if (c.seen) return { words: why, fix: "confirm" };
  const fix = /signed out|Settings > Accounts/.test(why) ? "accounts" : /claude\.ai/.test(why) ? "claude-connectors" : /gh auth login/.test(why) ? "gh-login" : null;
  return { words: why, fix };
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
export function disconnectPreview(c, deps, accounts = null) {
  const list = arr(deps);
  const where = c?.via?.kind === "gh" ? `gh stays signed in as ${c.via.login}: gh auth logout --user ${c.via.login} in a terminal signs it out.`
    : `The claude.ai ${serviceOf(c?.service)?.name ?? ""} connector stays authorized for ${viaLabel(c?.via, accounts)}, and other workspaces' accounts on it keep working. To remove it, open claude.ai > Settings > Connectors signed in as that account.`;
  return {
    title: `Remove ${c?.name ?? "this account"} from this workspace?`,
    rows: [
      ["Stops", list.length ? list.map((d) => `${d.agentName} (${d.title})`).join(", ") : "No agent reads through it"],
      ["Keeps", "What those agents found stays in their reports. Their sources stay in Setup and read nothing until you edit them onto another account."],
      ["Reads", "None start from now. A read already running is dropped before it's saved; other accounts go on."],
      ["Elsewhere", where],
    ],
    go: "Remove",
  };
}

// --- one-time lookups: an ordinary agent asks (herdr-ws-connector request), the person allows one bounded read ---
//
// Kept beside the workspace's connections (same folder rules):
//   <ws>/requests.json  { v: 1, requests: [request] }: the lookups waiting in that workspace, and those that ended in the
//                       last 15 minutes (for the screens). A request belongs to the workspace and the terminal it came from.
//     request { id: "rq-…", ws, agent, terminal, pid, pidStart, service, op, in, from?, to?, limit, page?, at, expiresAt,
//               state: "pending" | "reading" | "done" | "denied" | "dismissed" | "expired" | "closed" | "refused" | "failed",
//               shownBy?: "<pid>@<start>" (the Herdr window that showed it, or the part for phones), connection?: "c-…", account?: name,
//               found?: [{ id, name }] (several have that name: the person picks one), resolveError?, resolveKind? (why none was found),
//               finding?: "<pid>@<start>" (the look for it), answeredBy?: { by: "mac" | a phone's id, act: its press's number or null },
//               resource?: { id, name }, nameUse?: { runs, calls } (finding the resource by name: read runs, and their
//               tool calls or GitHub's gh calls), print?, approvedLimit?, why?, endedAt? }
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
    reaches: "For each event in the range, most recently changed first: title, local time and time zone, calendar and link. Google's connector leaves cancelled events out." },
  gmail: { arg: "gmail", op: "messages", what: "label", noun: "messages",
    reaches: "For each message: sender, subject, time, a short excerpt (160 characters) and its link. No body, attachment or other message of its thread." },
};
export const lookupService = (arg) => Object.keys(LOOKUPS).find((k) => LOOKUPS[k].arg === arg || k === arg) ?? null;
export const RANGE_DAYS_MAX = 92;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
// "2026-12-21" as this computer's local midnight, or null.
export const dayStart = (s) => { if (!DAY.test(str(s))) return null; const [y, m, d] = s.split("-").map(Number); const t = new Date(y, m - 1, d).getTime(); return new Date(t).getDate() === d ? t : null; };
const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// A Slack id instead of a name (a channel's name has no capitals): refused, since the prompt would show the person an id
// they can't read, and Slack's connector can't look one up.
export const slackId = (s) => /^#?[CGDUW][A-Z0-9]{6,}$/.test(str(s).trim());
export const SLACK_ID_WHY = "Name the Slack conversation (for example #launch), not its id: the person has to see which conversation they allow";
// What a request asks, checked: { ok, service, op, in, from?, to?, limit, page? } or { ok: false, why }. Nothing names an
// account, a workspace, a key or a tool: Herdr picks the account with the person.
export function checkAsk({ service, op, in: what, from = null, to = null, limit = null, page = null }, now = Date.now()) {
  const svc = lookupService(str(service));
  if (!svc) return { ok: false, why: `${service ?? ""} isn't a service here: slack, github, google-calendar or gmail` };
  const L = LOOKUPS[svc];
  if (op !== L.op) return { ok: false, why: `${L.arg} offers only "${L.op}" (herdr-ws-connector request ${L.arg} ${L.op} --in …)` };
  const name = label(what, 200);
  if (!name) return { ok: false, why: `--in names the ${L.what} to read` };
  if (svc === "slack" && slackId(name)) return { ok: false, why: SLACK_ID_WHY };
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

// How Allow once reads (what the prompt shows before it): { runs: read runs on READ_MODEL (0 for GitHub), calls: { min,
// max } gh calls (GitHub only), tools: the only tools or GET paths it may use, words }. `through` names the account's way
// in (viaLabel). A run's own first call checks it's still the same account (Slack's profile, Google's address, GitHub's
// user), so nothing is read through another one.
export const LOOKUP_GMAIL_RUNS = 2, LOOKUP_GH_PAGES = 3;
export function lookupRun(service, limit, through = null) {
  const n = Math.max(1, Math.min(LOOKUP_MAX, Number(limit) || 1));
  const via = through ? ` through ${through}` : "";
  if (service === "github") {
    return { runs: 0, calls: { min: 2, max: 1 + LOOKUP_GH_PAGES }, tools: toolWords("github", "lookup"),
      words: `2 to ${1 + LOOKUP_GH_PAGES} GET calls${via}, no model: who the login is, then the repository's open pull requests (${LOOKUP_GH_PAGES} pages at most). Nothing else is called.` };
  }
  const runs = service === "gmail" ? LOOKUP_GMAIL_RUNS : 1;
  const tools = toolWords(service, "lookup");
  const what = service === "gmail" ? `the first lists the label's latest messages (ids and labels only), the second opens at most ${n} of them (sender, subject, snippet; no body or attachment)`
    : service === "slack" ? "it checks the profile, then reads the conversation's latest messages" : "it reads the calendar's events between the dates";
  return { runs, calls: null, tools, words: `${runs === 1 ? "1 read run" : `${runs} read runs`} on ${READ_MODEL[0].toUpperCase()}${READ_MODEL.slice(1)}${via}, allowed only: ${tools}. ${what[0].toUpperCase()}${what.slice(1)}. No other tool, nothing written.` };
}

// "the latest 3 messages in #launch", "pull requests waiting for review in acme/store (up to 5)", "event changes in
// Launch from 21 Dec to 22 Dec (up to 5)": what a request asks, in words.
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayWords = (s) => { const t = dayStart(s); if (t == null) return s; const d = new Date(t); return `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
export function askWords(r, { limit = null, resource = null } = {}) {
  const L = LOOKUPS[r?.service];
  if (!L) return "";
  const n = limit ?? r.limit, where = resource ?? (r.service === "slack" && !/^[#@]/.test(r.in) && !slackId(r.in) ? `#${r.in}` : r.in);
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
//               runs: { names, content } (read runs: finding the resource by name, and the read itself; GitHub: 0),
//               calls: { names, content } (the tool calls those runs made, or GitHub's gh calls), model? (the read runs'),
//               run? (what the content runs used, as Claude reported it: runUseOf), results, more?, why? }
//   scheduled { v: 1, kind: "scheduled", at, ws, agent, source, connection, service, runs, run?, calls, results, outcome: ok | quiet | stopped, code }
//               again: true on the assistant's one message read again when Start opens (assistant/again.mjs), not a check
//   setup     { v: 1, kind: "setup", id, ws, agent, source: null, runs, run } a search made in an always-on agent's setup
//               (cli.js --agent). Only its cost counts (costfacts.js): no `at`, so it isn't listed or summed here.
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
    if (j.kind === "scheduled") { rows.push({ ...j, calls: num(j.calls) ?? 0, runs: num(j.runs) ?? 0, run: obj(j.run), results: num(j.results) ?? 0 }); continue; }
    if (j.kind !== "lookup" || !requestId(j.id)) continue;
    const had = byId.get(j.id);
    if (had) { Object.assign(had, j, { at: had.at, calls: { ...had.calls, ...(obj(j.calls) ?? {}) }, runs: { ...had.runs, ...(obj(j.runs) ?? {}) }, run: runUseOf(j.run) ?? had.run }); continue; }
    const r = { ...j, calls: { names: 0, content: 0, ...(obj(j.calls) ?? {}) }, runs: { names: 0, content: 0, ...(obj(j.runs) ?? {}) }, run: runUseOf(j.run) };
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
    return { who: label(r.agentName ?? r.agent, 60) || "Always-on agent", account: acct, scope: label(r.sourceTitle ?? r.source, 60) || "a source", decision: r.again ? "Read again for Start" : "Scheduled read",
      outcome: r.outcome === "stopped" ? `Stopped (exit ${r.code ?? "?"})` : r.outcome === "quiet" ? "Nothing new" : `${r.results} ${r.results === 1 ? "result" : "results"}`,
      calls: r.service === "github" ? `${r.calls} GitHub ${r.calls === 1 ? "call" : "calls"} through gh, no model`
        : `${r.runs ?? 0} read ${(r.runs ?? 0) === 1 ? "run" : "runs"}${r.run?.model ? ` on ${label(r.run.model, 40)}` : ""} · ${r.calls} tool ${r.calls === 1 ? "call" : "calls"} · ${runUse(r.run) || "use unknown (not measured)"}` };
  }
  const incomplete = r.outcome === "reading";
  const outcome = incomplete ? "Incomplete: the read's record wasn't finished, so nothing was delivered"
    : r.outcome === "ok" || r.outcome === "partial" ? `${r.results} ${r.results === 1 ? "result" : "results"}${r.more ? " (more exist)" : ""}`
      : r.outcome === "failed" ? `Failed${r.why ? `: ${label(r.why, 120)}` : ""}` : r.decision === "refused" && r.why ? label(r.why, 120) : r.decision === "waiting" ? "Not answered yet" : "No data";
  return { who: label(r.agentName ?? r.agent, 60) || "An agent", account: acct, scope: label(r.resource?.name ?? r.asked, 80),
    decision: DECISION_WORDS[r.decision] ?? r.decision, outcome, calls: lookupUseWords(r) };
}
// What a lookup used, in words: its read runs and their model (GitHub: gh calls, no model), then what finding the resource
// by name took (Setup's lists: names only). A request that wasn't allowed has no read run of its own.
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export function lookupUseWords(r) {
  const runs = num(r?.runs?.content) ?? 0, nameRuns = num(r?.runs?.names) ?? 0, calls = num(r?.calls?.content) ?? 0, nameCalls = num(r?.calls?.names) ?? 0;
  if (r?.service === "github") {
    const main = calls ? `${plural(calls, "GitHub call", "GitHub calls")} through gh, no model` : "No GitHub call";
    return `${main}${nameCalls ? ` · finding it by name: ${plural(nameCalls, "call", "calls")}` : ""}`;
  }
  const use = runUse(r?.run);
  const main = runs ? `${plural(runs, "read run", "read runs")} on ${label(r.run?.model ?? r.model ?? READ_MODEL, 40)} · ${plural(calls, "tool call", "tool calls")}${use ? ` · ${use}` : ""}` : "No read run";
  return `${main}${nameRuns ? ` · finding it by name: ${plural(nameRuns, "run", "runs")}` : ""}`;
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
// One read run's use as Claude reported it: "1,234 tokens in, 56 out, $0.0004 at list price", or "" when not measured.
const groups = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
export function runUse(u) {
  if (!obj(u) || num(u.outputTokens) == null) return "";
  const inTok = (num(u.inputTokens) ?? 0) + (num(u.cacheReadTokens) ?? 0) + (num(u.cacheCreationTokens) ?? 0);
  return `${groups(inTok)} tokens in, ${groups(u.outputTokens)} out${num(u.costUSD) != null ? `, $${u.costUSD.toFixed(4)} at list price` : ""}`;
}
// Per service, since `since`: scheduled checks (quiet, with new data and stopped apart) and lookups (allowed, not allowed),
// with their read runs and tool calls (GitHub: gh calls); each bucket's `last`: the newest of its checks or lookups whose
// runs Claude measured, { model, use (runUse), at }, or null (unknown: not measured yet). measured: the newest of all.
export function usageSummary(rows, since = 0) {
  const out = {};
  const bucket = () => ({ n: 0, calls: 0, runs: 0, last: null });
  for (const s of SERVICES) out[s.id] = { quiet: bucket(), data: bucket(), stopped: bucket(), allowed: bucket(), other: { ...bucket(), content: 0 }, measured: null, measuredAt: 0 };
  const seen = (o, b, r) => {
    const use = runUse(r.run);
    if (!use) return;
    if (!b.last || r.at > b.last.at) b.last = { model: label(r.run.model ?? READ_MODEL, 40), use, at: r.at };
    if (r.at > o.measuredAt) { o.measured = use; o.measuredAt = r.at; }
  };
  for (const r of arr(rows)) {
    if (!(r.at >= since) || !out[r.service]) continue;
    const o = out[r.service];
    if (r.kind === "scheduled") {
      const b = r.outcome === "quiet" ? o.quiet : r.outcome === "ok" ? o.data : o.stopped; b.n++; b.calls += r.calls; b.runs += r.runs ?? 0;
      if (!r.again) seen(o, b, r); // one message says nothing about what a check takes
      continue;
    }
    const runs = (r.runs?.content ?? 0) + (r.runs?.names ?? 0), calls = (r.calls?.content ?? 0) + (r.calls?.names ?? 0);
    if (r.decision === "allowed") { o.allowed.n++; o.allowed.calls += calls; o.allowed.runs += runs; seen(o, o.allowed, r); }
    else if (r.decision !== "waiting") { o.other.n++; o.other.calls += calls; o.other.runs += runs; o.other.content += r.runs?.content ?? 0; }
  }
  return out;
}
