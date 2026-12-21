// Slack through a Claude account's claude.ai Slack connector: the three reads Herdr asks for, each one read run
// (claude.js readRun) with only that operation's read tools (connfacts READ_TOOLS.slack), and what Herdr accepts back.
// Every answer is checked here before anything uses it: ids in Slack's shapes, names cut to size, nothing else kept.
// The model only transcribes what the tools return, and is held to the task whatever a message says: each call's
// conversation, thread, times and search words are compared with the task's as it's made (`rules`, guard.js), and every
// message, conversation and person listed must be in what the tools returned for that very conversation or search.
//
//   identity(account)                 slack_read_user_profile for the account itself: { user, userName, teamName, email }
//   browse(account, { query, after }) the profile, then slack_search_channels and slack_search_users for the words
//                                     (names and ids, never a message). Slack's connector has no "list everything".
//   watch(account, { reads, threadsAfter, threads })   the profile, slack_read_channel on each selected
//                                     conversation over its own times, slack_read_thread on threads with replies since
//                                     threadsAfter: the messages, transcribed, with each conversation's error if any.
import { readRun, RunError, listRefused, invented, misshapen } from "./claude.js";
import { holds } from "./guard.js";
import { slackIdentityOf, label } from "../connfacts.js";

const CHANNEL = /^[CGD][A-Z0-9]{6,}$/, USER = /^[UW][A-Z0-9]{6,}$/, TS = /^\d{1,12}\.\d{1,6}$/;
const ORIGIN = /^https:\/\/([a-z0-9-]+)\.slack\.com\b/;
const str = (v) => (typeof v === "string" ? v : "");
const arr = (v) => (Array.isArray(v) ? v : []);

const PROFILE = { type: "object", properties: { user: { type: "string" }, userName: { type: "string" }, teamName: { type: "string" }, email: { type: "string" } }, required: ["user"] };
const PROFILE_WORDS = "Call slack_read_user_profile once with no user_id (the signed-in person). In `me`, copy its User ID as user, its Display Name (else Real Name) as userName, its Organization Name as teamName and its Email as email.";

const PROFILE_RULE = { tool: "slack_read_user_profile", args: {}, loose: { response_format: null, include_locale: null } };

// Who the account is in Slack, from the run's `me`, as the profile tool really returned it: the connections' identity shape.
function meOf(r, o) {
  const id = slackIdentityOf(o);
  if (!id) throw misshapen(r, "Slack's connector didn't say which account this is");
  if (!r.ledger.has(id.user, "slack_read_user_profile")) throw invented(r, "an account");
  return id;
}
// A message's ts as the connector gives it, or as its link does (p1766318400000100).
const tsIn = (text, ts) => holds(text, ts) || holds(text, `p${ts.replace(".", "")}`);
// The messages of a run's answer, each checked: Slack's ids, and its ts in what was really read from the conversation it's
// listed under (so one of another conversation, or one the model made up, rejects the whole answer).
function messagesOf(r, list) {
  const read = new Map();
  const from = (channel) => { if (!read.has(channel)) read.set(channel, r.ledger.of(["slack_read_channel", "slack_read_thread"], (i) => i.channel_id === channel).filter((c) => !c.isError)); return read.get(channel); };
  return arr(list).map((m) => {
    if (!m || typeof m !== "object") throw misshapen(r, "The read run's answer had a message that isn't one");
    const channel = str(m.channel).trim(), ts = str(m.ts).trim(), th = str(m.thread_ts).trim(), user = str(m.user).trim();
    if (!CHANNEL.test(channel) || !TS.test(ts) || (th && !TS.test(th)) || (user && !USER.test(user))) throw misshapen(r, "The read run's answer had a message without Slack's ids");
    const calls = from(channel);
    if (!calls.some((c) => tsIn(c.text, ts))) throw invented(r, "a message");
    if (th && th !== ts && !calls.some((c) => c.input.message_ts === th || tsIn(c.text, th))) throw invented(r, "a thread");
    return { channel, ts, thread: th && th !== ts ? th : null, user: user || null, author: label(m.author, 80) || null, text: str(m.text).slice(0, 4000), bot: m.bot === true,
      replies: Number.isInteger(m.replies) && m.replies > 0 ? Math.min(m.replies, 100000) : 0 };
  });
}
// What a channel search returned, section by section: [{ id, name }] (each has a "Name: #x" line and a link that ends in
// the conversation's id). Empty when the connector words its answer another way.
const foundChannels = (text) => text.split(/\n(?=#{2,} |-{3,})/).map((s) => ({ id: /\/archives\/([CGD][A-Z0-9]{6,})/.exec(s)?.[1] ?? null, name: /^Name: *#?(.+?) *$/m.exec(s)?.[1] ?? null })).filter((x) => x.id && x.name);

export async function identity(account, opts = {}) {
  const r = await readRun({ ...opts, account, service: "slack", op: "identity",
    task: { words: PROFILE_WORDS.replace("In `me`, copy", "Copy"), spec: { op: "identity", tool: "slack_read_user_profile", args: {} }, rules: [PROFILE_RULE] }, schema: PROFILE });
  const id = meOf(r, r.output);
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
  const search = (x) => { const { limit, response_format, ...args } = x.args; return { tool: x.tool, args, loose: { limit, response_format: null } }; };
  const r = await readRun({ ...opts, account, service: "slack", op: "browse", task: { words, spec, rules: [PROFILE_RULE, search(spec.channels), search(spec.people)] }, schema });
  const me = meOf(r, r.output?.me);
  // Each conversation must be one the search returned, under the name it returned for that id.
  const found = r.ledger.of("slack_search_channels").filter((c) => !c.isError);
  const named = found.flatMap((c) => foundChannels(c.text));
  const real = (id, name) => { const hits = named.filter((x) => x.id === id); return hits.length ? hits.every((x) => label(x.name, 80) === name) : !named.length && found.some((c) => holds(c.text, id) && c.text.includes(name)); };
  const domains = new Set();
  const channels = [];
  for (const c of arr(r.output.channels)) {
    const id = str(c?.id).trim();
    if (!CHANNEL.test(id) || channels.some((x) => x.id === id) || channels.length >= 200) continue;
    const name = label(str(c.name).replace(/^#/, ""), 80);
    if (!name || !real(id, name)) throw invented(r, "a conversation");
    const m = ORIGIN.exec(str(c.permalink));
    if (m && found.some((f) => f.text.includes(m[0]))) domains.add(m[1]);
    channels.push({ id, name, kind: c.private ? "private" : "public", member: true, ...(c.archived ? { archived: true } : {}) });
  }
  const users = [];
  for (const u of arr(r.output.people)) {
    const id = str(u?.id).trim();
    if (!USER.test(id) || users.some((x) => x.id === id) || users.length >= 200) continue;
    if (!r.ledger.has(id, "slack_search_users")) throw invented(r, "a person");
    users.push({ id, name: label(u.name, 80), displayName: label(u.displayName || u.name, 80) || id });
  }
  const refused = listRefused(r, channels.length + users.length);
  if (refused === "rate") throw new RunError("rate", "Slack is rate limiting this account", { usage: r.usage });
  if (refused) throw new RunError("no_permission", "Slack refused the search (missing permission)", { usage: r.usage });
  const cur = (v, tool) => (typeof v === "string" && v.length > 0 && v.length <= 1200 && !/[\u0000-\u001f]/.test(v) && r.ledger.of(tool).some((c) => c.text.includes(v)) ? v : null);
  // One address only: links to two workspaces mean the answer can't be trusted for links.
  const origin = domains.size === 1 ? `https://${[...domains][0]}.slack.com` : null;
  return { me, channels, users, origin, cursors: { ch: cur(r.output.channelsCursor, "slack_search_channels"), us: cur(r.output.peopleCursor, "slack_search_users") }, usage: r.usage, calls: r.calls };
}

// Whether a page of slack_read_channel names a next one: a cursor in its paging fields, never in a message's text.
const cursorLeft = (c) => Boolean(c) && c.objects.some((o) => Object.entries(o).some(([k, v]) => typeof v === "string" && (/cursor/i.test(k) ? v !== "" : /pagination/i.test(k) && /cursor[^A-Za-z0-9]{1,12}[A-Za-z0-9+/=_-]{6,}/i.test(v))));

// An approved watch's read: what each selected conversation holds over its own times (`reads`: [{ channel, oldest, latest? }],
// Slack ts, both left out themselves), and replies since threadsAfter in threads that have them: those the channel read
// shows, and the older threads the caller still follows (`threads`: [{ channel, ts }], from the source's position, so a
// late reply to a message read on an earlier check is found). { me, messages: [{ channel, ts, thread, user, author, text,
// bot, replies }], errors: [{ channel, error }], cut: [channel], more, usage, calls }, or RunError. cut: the conversations
// with more in that time than WATCH_PAGES pages held: slack_read_channel answers newest first, so what's missing is
// their oldest part. more: threads were left unread.
export const WATCH_PAGES = 3, WATCH_THREADS = 30, WATCH_PAGE = 100;
export async function watch(account, { reads, threadsAfter = null, threads = [] }, opts = {}) {
  const asks = arr(reads).filter((x) => CHANNEL.test(str(x?.channel)) && TS.test(str(x?.oldest)));
  const ids = asks.map((x) => x.channel);
  const known = threadsAfter ? arr(threads).filter((x) => ids.includes(x?.channel) && TS.test(str(x?.ts))).map((x) => ({ channel_id: x.channel, message_ts: x.ts })) : [];
  const times = (x) => ({ channel_id: x.channel, oldest: x.oldest, ...(x.latest ? { latest: x.latest } : {}) });
  const spec = { op: "watch", profile: { tool: "slack_read_user_profile", args: {} },
    channels: asks.map((x) => ({ tool: "slack_read_channel", args: { ...times(x), limit: WATCH_PAGE, response_format: "detailed" } })),
    pagesPerChannel: WATCH_PAGES, threads: threadsAfter ? { tool: "slack_read_thread", repliesAfter: threadsAfter, max: WATCH_THREADS, known } : null };
  // A thread it may open: one the caller follows, or one of a message it just read in that very conversation.
  const mayOpen = (ts, input, ledger) => TS.test(str(ts)) && (known.some((k) => k.channel_id === input.channel_id && k.message_ts === ts)
    || ledger.of("slack_read_channel", (i) => i.channel_id === input.channel_id).some((c) => !c.isError && tsIn(c.text, ts)));
  const rules = [PROFILE_RULE, ...asks.map((x) => ({ tool: "slack_read_channel", args: times(x), page: "cursor", loose: { limit: WATCH_PAGE, response_format: null } })),
    ...(threadsAfter ? [{ tool: "slack_read_thread", args: { channel_id: (c) => ids.includes(c), message_ts: mayOpen, oldest: threadsAfter }, page: "cursor", loose: { limit: 1000, response_format: null } }] : [])];
  const schema = { type: "object", required: ["me", "messages"], properties: {
    me: PROFILE,
    messages: { type: "array", items: { type: "object", required: ["channel", "ts", "text"], properties: {
      channel: { type: "string" }, ts: { type: "string" }, thread_ts: { type: "string" }, user: { type: "string" }, author: { type: "string" }, text: { type: "string" }, bot: { type: "boolean" },
      replies: { type: "integer" } } } },
    errors: { type: "array", items: { type: "object", required: ["channel", "error"], properties: { channel: { type: "string" }, error: { type: "string" } } } },
    cut: { type: "array", items: { type: "string" } }, more: { type: "boolean" } } };
  const words = `${PROFILE_WORDS} Then, for each conversation in the task, call slack_read_channel with exactly its arguments; if the answer gives a next-page cursor, call it again with the same arguments and that cursor, at most pagesPerChannel pages a conversation, and list the conversation's channel id in cut if a cursor is left after them. ` +
    (threadsAfter ? "For each thread in threads.known, and for a message whose thread has a reply after repliesAfter (a Slack ts), call slack_read_thread with its channel_id and message_ts and oldest set to repliesAfter, for at most max threads (more: true if any are left), and list the replies after repliesAfter with thread_ts set to the parent message's ts. " : "Don't read threads. ") +
    "List every message as it was given: its channel id, its ts, its thread_ts if it's a reply, the author's user id and name, whether a bot sent it, how many replies its thread has (replies, 0 if none), and its text copied word for word (the first 500 characters). " +
    "A conversation that can't be read goes in errors with Slack's error code (for example channel_not_found, not_in_channel). Never read a conversation the task doesn't list.";
  const r = await readRun({ ...opts, account, service: "slack", op: "watch", task: { words, spec, rules }, schema });
  const me = meOf(r, r.output?.me);
  const messages = messagesOf(r, r.output.messages);
  const errors = arr(r.output.errors).filter((e) => CHANNEL.test(str(e?.channel))).map((e) => ({ channel: e.channel, error: str(e.error).replace(/[^a-z0-9_]/gi, "").slice(0, 40) || "unreadable" }));
  // Cut short: as the run says, or as its calls show (every page used and full, or the last page naming a cursor nobody
  // asked with). Said once too often costs one more read; never said, the oldest messages would be passed over.
  const cut = ids.filter((id) => {
    if (errors.some((e) => e.channel === id)) return false;
    if (arr(r.output.cut).includes(id)) return true;
    const pages = r.ledger.of("slack_read_channel", (i) => i.channel_id === id).filter((c) => !c.isError);
    return cursorLeft(pages.at(-1)) || messages.filter((m) => m.channel === id && !m.thread).length >= WATCH_PAGES * WATCH_PAGE;
  });
  return { me, messages, errors, cut, more: r.output.more === true, usage: r.usage, calls: r.calls, toolErrors: r.errors };
}

// A one-time lookup the person allowed once: one conversation's latest messages (before `latest`, a Slack ts, for the page
// after an earlier answer), one page of slack_read_channel and nothing else (no thread, no other conversation).
// { me, messages (as watch's, newest first as Slack gives them), more, error, usage, calls }. The caller checks every
// message against the conversation.
export async function recent(account, { channel, limit, latest = null }, opts = {}) {
  if (!CHANNEL.test(str(channel))) throw new RunError("usage", "Not a Slack conversation id");
  const n = Math.max(1, Math.min(100, Number(limit) || 1));
  const from = { channel_id: channel, ...(latest && TS.test(latest) ? { latest } : {}) };
  const spec = { op: "lookup", profile: { tool: "slack_read_user_profile", args: {} },
    channel: { tool: "slack_read_channel", args: { ...from, limit: n, response_format: "detailed" } } };
  const schema = { type: "object", required: ["me", "messages"], properties: {
    me: PROFILE,
    messages: { type: "array", items: { type: "object", required: ["channel", "ts", "text"], properties: {
      channel: { type: "string" }, ts: { type: "string" }, thread_ts: { type: "string" }, user: { type: "string" }, author: { type: "string" }, text: { type: "string" }, bot: { type: "boolean" } } } },
    more: { type: "boolean" }, error: { type: "string" } } };
  const words = `${PROFILE_WORDS} Then call slack_read_channel once with exactly the task's arguments (one page; don't follow a cursor). ` +
    "List every message it returned as given: its channel id, its ts, its thread_ts if it's a reply, the author's user id and name, whether a bot sent it, and its text copied word for word (the first 500 characters). " +
    "Set more to true if the answer gave a next-page cursor or said it has more. If the conversation can't be read, give Slack's error code in error (for example channel_not_found, not_in_channel). Call nothing else.";
  const r = await readRun({ ...opts, account, service: "slack", op: "lookup",
    task: { words, spec, rules: [PROFILE_RULE, { tool: "slack_read_channel", args: from, loose: { limit: n, response_format: null } }] }, schema });
  const me = meOf(r, r.output?.me);
  const messages = messagesOf(r, r.output.messages);
  const error = str(r.output.error).replace(/[^a-z0-9_]/gi, "").slice(0, 40) || null;
  return { me, messages, more: r.output.more === true, error, usage: r.usage, calls: r.calls, toolErrors: r.errors };
}
