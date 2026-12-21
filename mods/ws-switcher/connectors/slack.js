// Slack through a Claude account's claude.ai Slack connector: the three reads Herdr asks for, each one read run
// (claude.js readRun) with only that operation's read tools (connfacts READ_TOOLS.slack), and what Herdr accepts back.
// Every answer is checked here before anything uses it: ids in Slack's shapes, names cut to size, nothing else kept.
// The model only transcribes what the tools return; which tools it may call is fixed by the run, whatever a message says.
//
//   identity(account)                 slack_read_user_profile for the account itself: { user, userName, teamName, email }
//   browse(account, { query, after }) the profile, then slack_search_channels and slack_search_users for the words
//                                     (names and ids, never a message). Slack's connector has no "list everything".
//   watch(account, { channels, oldest, threadsAfter, me })   the profile, slack_read_channel on each selected
//                                     conversation since `oldest`, slack_read_thread on threads with replies since
//                                     threadsAfter: the messages, transcribed, with each conversation's error if any.
import { readRun, RunError, listRefused } from "./claude.js";
import { slackIdentityOf, label } from "../connfacts.js";

const CHANNEL = /^[CGD][A-Z0-9]{6,}$/, USER = /^[UW][A-Z0-9]{6,}$/, TS = /^\d{1,12}\.\d{1,6}$/;
const ORIGIN = /^https:\/\/([a-z0-9-]+)\.slack\.com\b/;
const str = (v) => (typeof v === "string" ? v : "");
const arr = (v) => (Array.isArray(v) ? v : []);

const PROFILE = { type: "object", properties: { user: { type: "string" }, userName: { type: "string" }, teamName: { type: "string" }, email: { type: "string" } }, required: ["user"] };
const PROFILE_WORDS = "Call slack_read_user_profile once with no user_id (the signed-in person). In `me`, copy its User ID as user, its Display Name (else Real Name) as userName, its Organization Name as teamName and its Email as email.";

// Who the account is in Slack, from the run's `me`: the connections' identity shape, or null.
const meOf = (o) => slackIdentityOf(o);

export async function identity(account, opts = {}) {
  const r = await readRun({ ...opts, account, service: "slack", op: "identity",
    task: { words: PROFILE_WORDS.replace("In `me`, copy", "Copy"), spec: { op: "identity", tool: "slack_read_user_profile", args: {} } }, schema: PROFILE });
  const id = meOf(r.output);
  if (!id) throw new RunError("output", "Slack's connector didn't say which account this is");
  return { identity: id, usage: r.usage, calls: r.calls };
}

// Setup's search: conversations and people whose names match the words (20 each a page; after: the cursors an earlier
// answer gave). Names and ids only. The workspace's address comes from the channels' links.
export async function browse(account, { query, after = null } = {}, opts = {}) {
  const q = label(query, 80);
  if (!q) throw new RunError("usage", "Type a channel's or a person's name to search for");
  const keywords = q.split(/\s+/).filter(Boolean).slice(0, 6);
  const spec = { op: "browse", profile: { tool: "slack_read_user_profile", args: {} },
    channels: { tool: "slack_search_channels", args: { keywords, natural_language_query: q, channel_types: "public_channel,private_channel", limit: 20, response_format: "detailed", ...(after?.ch ? { cursor: after.ch } : {}) } },
    people: { tool: "slack_search_users", args: { keywords, natural_language_query: q, limit: 20, ...(after?.us ? { cursor: after.us } : {}) } } };
  const schema = { type: "object", required: ["me", "channels", "people"], properties: {
    me: PROFILE,
    channels: { type: "array", items: { type: "object", required: ["id", "name"], properties: { id: { type: "string" }, name: { type: "string" }, permalink: { type: "string" }, private: { type: "boolean" }, archived: { type: "boolean" } } } },
    channelsCursor: { type: "string" },
    people: { type: "array", items: { type: "object", required: ["id"], properties: { id: { type: "string" }, name: { type: "string" }, displayName: { type: "string" } } } },
    peopleCursor: { type: "string" },
    errors: { type: "array", items: { type: "string" } } } };
  const words = `${PROFILE_WORDS} Then call slack_search_channels once and slack_search_users once with exactly the arguments in the task. ` +
    "List every channel the search returned (its id, its name without #, its Permalink, whether it's private or archived) and every person (user id, username, display name). " +
    "Copy a next-page cursor if a search gave one; leave it out otherwise. Never read a channel's messages.";
  const r = await readRun({ ...opts, account, service: "slack", op: "browse", task: { words, spec }, schema });
  const me = meOf(r.output?.me);
  if (!me) throw new RunError("output", "Slack's connector didn't say which account this is");
  const domains = new Set();
  const channels = [];
  for (const c of arr(r.output.channels)) {
    const id = str(c?.id).trim();
    if (!CHANNEL.test(id) || channels.some((x) => x.id === id) || channels.length >= 200) continue;
    const m = ORIGIN.exec(str(c.permalink));
    if (m) domains.add(m[1]);
    channels.push({ id, name: label(str(c.name).replace(/^#/, ""), 80) || id, kind: c.private ? "private" : "public", member: true, ...(c.archived ? { archived: true } : {}) });
  }
  const users = [];
  for (const u of arr(r.output.people)) {
    const id = str(u?.id).trim();
    if (!USER.test(id) || users.some((x) => x.id === id) || users.length >= 200) continue;
    users.push({ id, name: label(u.name, 80), displayName: label(u.displayName || u.name, 80) || id });
  }
  const refused = listRefused(r, channels.length + users.length);
  if (refused === "rate") throw new RunError("rate", "Slack is rate limiting this account", { usage: r.usage });
  if (refused) throw new RunError("no_permission", "Slack refused the search (missing permission)", { usage: r.usage });
  const cur = (v) => (typeof v === "string" && v.length > 0 && v.length <= 1200 && !/[\u0000-\u001f]/.test(v) ? v : null);
  // One address only: links to two workspaces mean the answer can't be trusted for links.
  const origin = domains.size === 1 ? `https://${[...domains][0]}.slack.com` : null;
  return { me, channels, users, origin, cursors: { ch: cur(r.output.channelsCursor), us: cur(r.output.peopleCursor) }, usage: r.usage, calls: r.calls, denied: r.denied };
}

// An approved watch's read: what each selected conversation holds since `oldest` (Slack ts), and replies since
// threadsAfter in threads that have them: those the channel read shows, and the older threads the caller still follows
// (`threads`: [{ channel, ts }], from the source's position, so a late reply to a message read on an earlier check is
// found). { me, messages: [{ channel, ts, thread, user, author, text, bot, replies }], errors: [{ channel, error }], usage,
// calls, denied }, or RunError. The caller checks every message against the selection.
export const WATCH_PAGES = 3, WATCH_THREADS = 30;
export async function watch(account, { channels, oldest, threadsAfter = null, threads = [] }, opts = {}) {
  const ids = Object.keys(channels).filter((c) => CHANNEL.test(c));
  const known = threadsAfter ? arr(threads).filter((x) => ids.includes(x?.channel) && TS.test(str(x?.ts))).map((x) => ({ channel_id: x.channel, message_ts: x.ts })) : [];
  const spec = { op: "watch", profile: { tool: "slack_read_user_profile", args: {} },
    channels: ids.map((id) => ({ tool: "slack_read_channel", args: { channel_id: id, oldest, limit: 100, response_format: "detailed" } })),
    pagesPerChannel: WATCH_PAGES, threads: threadsAfter ? { tool: "slack_read_thread", repliesAfter: threadsAfter, max: WATCH_THREADS, known } : null };
  const schema = { type: "object", required: ["me", "messages"], properties: {
    me: PROFILE,
    messages: { type: "array", items: { type: "object", required: ["channel", "ts", "text"], properties: {
      channel: { type: "string" }, ts: { type: "string" }, thread_ts: { type: "string" }, user: { type: "string" }, author: { type: "string" }, text: { type: "string" }, bot: { type: "boolean" },
      replies: { type: "integer" } } } },
    errors: { type: "array", items: { type: "object", required: ["channel", "error"], properties: { channel: { type: "string" }, error: { type: "string" } } } },
    more: { type: "boolean" } } };
  const words = `${PROFILE_WORDS} Then, for each conversation in the task, call slack_read_channel with exactly its arguments; if the answer gives a next-page cursor, call it again with that cursor, at most pagesPerChannel pages a conversation, and set more to true if a cursor is left. ` +
    (threadsAfter ? "For each thread in threads.known, and for a message whose thread has a reply after repliesAfter (a Slack ts), call slack_read_thread with its channel_id and message_ts and oldest set to repliesAfter, for at most max threads (more: true if any are left), and list the replies after repliesAfter with thread_ts set to the parent message's ts. " : "Don't read threads. ") +
    "List every message as it was given: its channel id, its ts, its thread_ts if it's a reply, the author's user id and name, whether a bot sent it, how many replies its thread has (replies, 0 if none), and its text copied word for word (the first 500 characters). " +
    "A conversation that can't be read goes in errors with Slack's error code (for example channel_not_found, not_in_channel). Never read a conversation the task doesn't list.";
  const r = await readRun({ ...opts, account, service: "slack", op: "watch", task: { words, spec }, schema });
  const me = meOf(r.output?.me);
  if (!me) throw new RunError("output", "Slack's connector didn't say which account this is");
  const messages = [];
  for (const m of arr(r.output.messages)) {
    if (!m || typeof m !== "object") throw new RunError("output", "The read run's answer had a message that isn't one");
    const channel = str(m.channel).trim(), ts = str(m.ts).trim(), th = str(m.thread_ts).trim(), user = str(m.user).trim();
    if (!CHANNEL.test(channel) || !TS.test(ts) || (th && !TS.test(th)) || (user && !USER.test(user))) throw new RunError("output", "The read run's answer had a message without Slack's ids");
    messages.push({ channel, ts, thread: th && th !== ts ? th : null, user: user || null, author: label(m.author, 80) || null, text: str(m.text).slice(0, 4000), bot: m.bot === true,
      replies: Number.isInteger(m.replies) && m.replies > 0 ? Math.min(m.replies, 100000) : 0 });
  }
  const errors = arr(r.output.errors).filter((e) => CHANNEL.test(str(e?.channel))).map((e) => ({ channel: e.channel, error: str(e.error).replace(/[^a-z0-9_]/gi, "").slice(0, 40) || "unreadable" }));
  return { me, messages, errors, more: r.output.more === true, usage: r.usage, calls: r.calls, denied: r.denied, toolErrors: r.errors };
}

// A one-time lookup the person allowed once: one conversation's latest messages (before `latest`, a Slack ts, for the page
// after an earlier answer), one page of slack_read_channel and nothing else (no thread, no other conversation).
// { me, messages (as watch's, newest first as Slack gives them), more, error, usage, calls }. The caller checks every
// message against the conversation.
export async function recent(account, { channel, limit, latest = null }, opts = {}) {
  if (!CHANNEL.test(str(channel))) throw new RunError("usage", "Not a Slack conversation id");
  const n = Math.max(1, Math.min(100, Number(limit) || 1));
  const spec = { op: "lookup", profile: { tool: "slack_read_user_profile", args: {} },
    channel: { tool: "slack_read_channel", args: { channel_id: channel, limit: n, response_format: "detailed", ...(latest && TS.test(latest) ? { latest } : {}) } } };
  const schema = { type: "object", required: ["me", "messages"], properties: {
    me: PROFILE,
    messages: { type: "array", items: { type: "object", required: ["channel", "ts", "text"], properties: {
      channel: { type: "string" }, ts: { type: "string" }, thread_ts: { type: "string" }, user: { type: "string" }, author: { type: "string" }, text: { type: "string" }, bot: { type: "boolean" } } } },
    more: { type: "boolean" }, error: { type: "string" } } };
  const words = `${PROFILE_WORDS} Then call slack_read_channel once with exactly the task's arguments (one page; don't follow a cursor). ` +
    "List every message it returned as given: its channel id, its ts, its thread_ts if it's a reply, the author's user id and name, whether a bot sent it, and its text copied word for word (the first 500 characters). " +
    "Set more to true if the answer gave a next-page cursor or said it has more. If the conversation can't be read, give Slack's error code in error (for example channel_not_found, not_in_channel). Call nothing else.";
  const r = await readRun({ ...opts, account, service: "slack", op: "lookup", task: { words, spec }, schema });
  const me = meOf(r.output?.me);
  if (!me) throw new RunError("output", "Slack's connector didn't say which account this is");
  const messages = [];
  for (const m of arr(r.output.messages)) {
    if (!m || typeof m !== "object") throw new RunError("output", "The read run's answer had a message that isn't one");
    const ch = str(m.channel).trim(), ts = str(m.ts).trim(), th = str(m.thread_ts).trim(), user = str(m.user).trim();
    if (!CHANNEL.test(ch) || !TS.test(ts) || (th && !TS.test(th)) || (user && !USER.test(user))) throw new RunError("output", "The read run's answer had a message without Slack's ids");
    messages.push({ channel: ch, ts, thread: th && th !== ts ? th : null, user: user || null, author: label(m.author, 80) || null, text: str(m.text).slice(0, 4000), bot: m.bot === true });
  }
  const error = str(r.output.error).replace(/[^a-z0-9_]/gi, "").slice(0, 40) || null;
  return { me, messages, more: r.output.more === true, error, usage: r.usage, calls: r.calls, denied: r.denied, toolErrors: r.errors };
}
