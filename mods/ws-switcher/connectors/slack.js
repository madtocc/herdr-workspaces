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
// Slack's own answers are kept in memory until the run's is checked: the author and text of each message listed are
// compared with them, and a message they hold that isn't listed is noticed (messagesOf, leftOut).
import { readRun, RunError, listRefused, invented, shortened, misshapen } from "./claude.js";
import { holds, outer } from "./guard.js";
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
// --- what a read really returned, to compare the run's copy with ---
// The messages in one answer of slack_read_channel or slack_read_thread: [{ ts, user, bot, head, body, thread }] (head: the
// lines over its text, body: its text's lines). Slack's connector gives them as JSON or as one text with a "Message TS:"
// line each. An answer worded another way still gives each ts in it, with the whole answer as its text (any: true).
const TS_LINE = /^\W{0,6}message[ _]?ts\W{1,4}(\d{6,12}\.\d{1,6})\b/i, RULE = /^\W*(={3}|-{3}|#{2} )/, FIELD = /^\W{0,4}[A-Za-z][A-Za-z ]{0,20}:/;
const lastUser = (s) => [...s.matchAll(/\b([UW][A-Z0-9]{6,})\b/g)].at(-1)?.[1] ?? null;
function rawOf(c) {
  const o = outer(c);
  if (Array.isArray(o?.messages)) {
    return o.messages.filter((m) => m && typeof m === "object" && TS.test(str(m.ts ?? m.message_ts))).map((m) => ({ ts: m.ts ?? m.message_ts,
      user: [m.user, m.user?.id, m.user_id].find((u) => USER.test(str(u))) ?? null, bot: Boolean(m.bot_id || m.bot || m.is_bot) || m.subtype === "bot_message",
      head: JSON.stringify({ ...m, text: undefined }), body: [str(m.text)], thread: TS.test(str(m.thread_ts)) ? m.thread_ts : null }));
  }
  const text = typeof o?.messages === "string" ? o.messages : c.text, lines = text.split("\n");
  const at = lines.flatMap((l, i) => (TS_LINE.test(l) ? [i] : []));
  if (at.length) {
    // A message starts at the lines over its ts: up to the ruled one ("=== Message from …"), or the fields next to it.
    const starts = at.map((i, k) => { let s = i; while (s > (at[k - 1] ?? -1) + 1 && i - s < 5) { if (RULE.test(lines[s - 1])) { s--; break; } if (!FIELD.test(lines[s - 1])) break; s--; } return s; });
    return at.map((i, k) => {
      const head = lines.slice(starts[k], i).join("\n");
      return { ts: TS_LINE.exec(lines[i])[1], user: lastUser(head), bot: /\bbot\b|\(B[A-Z0-9]{6,}\)/i.test(head), head, body: lines.slice(i + 1, starts[k + 1] ?? lines.length), thread: null };
    });
  }
  const asked = Object.values(c.input).map(String);
  const found = [...text.matchAll(/\b(\d{10}\.\d{6})\b/g)].map((m) => m[1]).concat([...text.matchAll(/\bp(\d{10})(\d{6})\b/g)].map((m) => `${m[1]}.${m[2]}`));
  return [...new Set(found)].filter((ts) => !asked.includes(ts)).map((ts) => ({ ts, user: null, bot: false, head: text, body: [text], thread: null, any: true }));
}
// A text without what a copy may word differently: spaces, Slack's marks, quote and dash shapes, escapes.
const bare = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").normalize("NFKC").replace(/[\u2018\u2019\u201b]/g, "'").replace(/[\u201c\u201d]/g, "\"")
  .replace(/[\u2010-\u2015]/g, "-").replace(/[\s*_~`<>\u200b-\u200d\ufe0e\ufe0f\ufeff]+/g, "");
// A line Slack's connector adds around a message's text (how many replies, reactions, files), not the text itself.
const EXTRA = /^\W{0,4}(thread|repl(y|ies)|reactions?|files?|attachments?|permalink|link|edited)\b[^:\n]{0,30}:|^\s*$/i;
// Whether a copy is a message's text: all of it, or its beginning when it's a long one (a run copies the first 500
// characters, counted loosely: COPIED of them without the spaces are enough).
const COPIED = 300;
function sameText(copy, raw) {
  const g = bare(copy);
  if (raw.any) return bare(raw.body[0]).includes(g);
  const L = raw.body, cut = g.replace(/\.{3}$/, "");
  // With or without the connector's own lines before and after the text.
  for (let from = 0; ; from++) {
    for (let to = L.length; to >= from; to--) {
      const whole = bare(L.slice(from, to).join("\n"));
      if (whole === g || (cut.length >= COPIED && whole.startsWith(cut))) return true;
      if (to === from || !EXTRA.test(L[to - 1])) break;
    }
    if (from >= L.length || !EXTRA.test(L[from])) return false;
  }
}
// The messages of a run's answer, each checked: Slack's ids, and its ts in what was really read from the conversation it's
// listed under (so one of another conversation, or one the model made up, rejects the whole answer). altered: the
// conversations with a message whose text or person isn't what Slack returned.
function messagesOf(r, list) {
  const read = new Map(), altered = new Set();
  const from = (channel) => {
    if (!read.has(channel)) read.set(channel, r.ledger.of(["slack_read_channel", "slack_read_thread"], (i) => i.channel_id === channel).filter((c) => !c.isError).map((c) => ({ c, raw: rawOf(c) })));
    return read.get(channel);
  };
  const messages = arr(list).map((m) => {
    if (!m || typeof m !== "object") throw misshapen(r, "The read run's answer had a message that isn't one");
    const channel = str(m.channel).trim(), ts = str(m.ts).trim(), th = str(m.thread_ts).trim(), user = str(m.user).trim(), text = str(m.text);
    if (!CHANNEL.test(channel) || !TS.test(ts) || (th && !TS.test(th)) || (user && !USER.test(user))) throw misshapen(r, "The read run's answer had a message without Slack's ids");
    const calls = from(channel), own = calls.flatMap(({ c, raw }) => raw.filter((x) => x.ts === ts).map((x) => ({ ...x, in: str(c.input.message_ts) || null })));
    if (!own.length) throw invented(r, "a message");
    if (th && th !== ts && !calls.some(({ c }) => c.input.message_ts === th || tsIn(c.text, th))) throw invented(r, "a thread");
    // The same person and the same words, as one of the reads gave them. A person whose id a read doesn't show can't be told.
    const same = own.some((x) => (x.user ? x.user === user || (x.bot && !user) : !user || holds(x.head, user)) && sameText(text, x));
    if (!same) altered.add(channel);
    // Its thread is the one it was read in; the author's name and "a bot sent it" only as the read says them.
    const parent = own.map((x) => x.thread ?? x.in).find((p) => p && p !== ts) ?? (th && th !== ts && own.some((x) => holds(x.head, th)) ? th : null);
    const author = label(m.author, 80);
    return { channel, ts, thread: parent, user: user || null, author: author && own.some((x) => x.head.includes(author)) ? author : null, text: text.slice(0, 4000), bot: m.bot === true && own.some((x) => x.bot),
      replies: Number.isInteger(m.replies) && m.replies > 0 ? Math.min(m.replies, 100000) : 0 };
  });
  return { messages, altered };
}
// Whether the reads of a conversation returned a person's message the run didn't list. counts: which of a call's messages it
// had to list.
function leftOut(r, channel, messages, counts = () => true) {
  const listed = new Set(messages.filter((m) => m.channel === channel).map((m) => m.ts));
  return r.ledger.of(["slack_read_channel", "slack_read_thread"], (i) => i.channel_id === channel).filter((c) => !c.isError)
    .some((c) => rawOf(c).some((x) => !x.bot && !listed.has(x.ts) && counts(x, c)));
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

// Whether a page names a next one: a cursor in the answer's own paging fields, never in a message's text.
const paging = (o) => Object.entries(o ?? {}).some(([k, v]) => (typeof v === "string" ? (/cursor/i.test(k) ? v !== "" : /pagination/i.test(k) && /cursor[^A-Za-z0-9]{1,12}[A-Za-z0-9+/=_-]{6,}/i.test(v))
  : /metadata|pagination|paging/i.test(k) && v && typeof v === "object" && paging(v)));
const cursorLeft = (c) => Boolean(c) && paging(outer(c));

// An approved watch's read: what each selected conversation holds over its own times (`reads`: [{ channel, oldest, latest? }],
// Slack ts, both left out themselves), and replies since threadsAfter in threads that have them: those the channel read
// shows, and the older threads the caller still follows (`threads`: [{ channel, ts }], from the source's position, so a
// late reply to a message read on an earlier check is found). { me, messages: [{ channel, ts, thread, user, author, text,
// bot, replies }], errors: [{ channel, error }], partial: [channel], cut: [channel], more, usage, calls }, or RunError.
// partial: the conversations whose answer isn't what Slack returned (a message left out, or with other words or another
// person; a followed thread not opened, or not read to its end): nothing of them is to be used. cut: the conversations
// with more in that time than WATCH_PAGES pages held: slack_read_channel answers newest first, so what's missing is
// their oldest part. more: threads were left unread. threadsBefore: only replies before it (a shorter stretch of time).
export const WATCH_PAGES = 3, WATCH_THREADS = 30, WATCH_PAGE = 100;
export async function watch(account, { reads, threadsAfter = null, threadsBefore = null, threads = [] }, opts = {}) {
  const asks = arr(reads).filter((x) => CHANNEL.test(str(x?.channel)) && TS.test(str(x?.oldest)));
  const ids = asks.map((x) => x.channel);
  const known = threadsAfter ? arr(threads).filter((x) => ids.includes(x?.channel) && TS.test(str(x?.ts))).map((x) => ({ channel_id: x.channel, message_ts: x.ts })) : [];
  const times = (x) => ({ channel_id: x.channel, oldest: x.oldest, ...(x.latest ? { latest: x.latest } : {}) });
  const spec = { op: "watch", profile: { tool: "slack_read_user_profile", args: {} },
    channels: asks.map((x) => ({ tool: "slack_read_channel", args: { ...times(x), limit: WATCH_PAGE, response_format: "detailed" } })),
    pagesPerChannel: WATCH_PAGES, threads: threadsAfter ? { tool: "slack_read_thread", repliesAfter: threadsAfter, ...(threadsBefore ? { repliesBefore: threadsBefore } : {}), max: WATCH_THREADS, known } : null };
  // A thread it may open: one the caller follows, or one of a message it just read in that very conversation.
  const mayOpen = (ts, input, ledger) => TS.test(str(ts)) && (known.some((k) => k.channel_id === input.channel_id && k.message_ts === ts)
    || ledger.of("slack_read_channel", (i) => i.channel_id === input.channel_id).some((c) => !c.isError && tsIn(c.text, ts)));
  const rules = [PROFILE_RULE, ...asks.map((x) => ({ tool: "slack_read_channel", args: times(x), page: "cursor", loose: { limit: WATCH_PAGE, response_format: null } })),
    ...(threadsAfter ? [{ tool: "slack_read_thread", args: { channel_id: (c) => ids.includes(c), message_ts: mayOpen, oldest: threadsAfter, ...(threadsBefore ? { latest: threadsBefore } : {}) }, page: "cursor", loose: { limit: 1000, response_format: null } }] : [])];
  const schema = { type: "object", required: ["me", "messages"], properties: {
    me: PROFILE,
    messages: { type: "array", items: { type: "object", required: ["channel", "ts", "text"], properties: {
      channel: { type: "string" }, ts: { type: "string" }, thread_ts: { type: "string" }, user: { type: "string" }, author: { type: "string" }, text: { type: "string" }, bot: { type: "boolean" },
      replies: { type: "integer" } } } },
    errors: { type: "array", items: { type: "object", required: ["channel", "error"], properties: { channel: { type: "string" }, error: { type: "string" } } } },
    cut: { type: "array", items: { type: "string" } }, more: { type: "boolean" } } };
  const words = `${PROFILE_WORDS} Then, for each conversation in the task, call slack_read_channel with exactly its arguments; if the answer gives a next-page cursor, call it again with the same arguments and that cursor, at most pagesPerChannel pages a conversation, and list the conversation's channel id in cut if a cursor is left after them. ` +
    (threadsAfter ? `For each thread in threads.known, and for a message whose thread has a reply after repliesAfter (a Slack ts), call slack_read_thread with its channel_id and message_ts and oldest set to repliesAfter${threadsBefore ? " and latest set to repliesBefore" : ""}, for at most max threads (more: true if any are left), and list the replies after repliesAfter with thread_ts set to the parent message's ts. ` : "Don't read threads. ") +
    "List every message as it was given: its channel id, its ts, its thread_ts if it's a reply, the author's user id and name, whether a bot sent it, how many replies its thread has (replies, 0 if none), and its text copied word for word (the first 500 characters). " +
    "A conversation that can't be read goes in errors with Slack's error code (for example channel_not_found, not_in_channel). Never read a conversation the task doesn't list.";
  const r = await readRun({ ...opts, account, service: "slack", op: "watch", task: { words, spec, rules }, schema });
  const me = meOf(r, r.output?.me);
  const { messages, altered } = messagesOf(r, r.output.messages);
  const errors = arr(r.output.errors).filter((e) => CHANNEL.test(str(e?.channel))).map((e) => ({ channel: e.channel, error: str(e.error).replace(/[^a-z0-9_]/gi, "").slice(0, 40) || "unreadable" }));
  // Cut short: as the run says, or as its calls show (every page used and full, or the last page naming a cursor nobody
  // asked with). Said once too often costs one more read; never said, the oldest messages would be passed over.
  const cut = ids.filter((id) => {
    if (errors.some((e) => e.channel === id)) return false;
    if (arr(r.output.cut).includes(id)) return true;
    const pages = r.ledger.of("slack_read_channel", (i) => i.channel_id === id).filter((c) => !c.isError);
    return cursorLeft(pages.at(-1)) || messages.filter((m) => m.channel === id && !m.thread).length >= WATCH_PAGES * WATCH_PAGE;
  });
  // What the run left out or worded differently, conversation by conversation, told from what its calls returned.
  const opened = (id, ts) => r.ledger.of("slack_read_thread", (i) => i.channel_id === id && i.message_ts === ts);
  const full = new Set(r.ledger.of("slack_read_thread").map((c) => `${c.input.channel_id} ${c.input.message_ts}`)).size >= WATCH_THREADS;
  const toOpen = [...known.map((k) => [k.channel_id, k.message_ts]), ...(threadsAfter ? messages.filter((m) => !m.thread && m.replies > 0 && Number(m.ts) > Number(threadsAfter)).map((m) => [m.channel, m.ts]) : [])];
  const unopened = toOpen.filter(([id, ts]) => !opened(id, ts).length), more = r.output.more === true || (full && unopened.length > 0);
  const partial = asks.filter((x) => {
    const id = x.channel;
    if (errors.some((e) => e.channel === id)) return false;
    // A read's edge isn't asked for; a thread's answer starts with the message it's on.
    const mine = (m, c) => (c.tool === "slack_read_thread" ? m.ts !== c.input.message_ts && Number(m.ts) > Number(threadsAfter) && !(Number(m.ts) >= Number(threadsBefore ?? Infinity))
      : Number(m.ts) > Number(x.oldest) && !(Number(m.ts) >= Number(x.latest ?? Infinity)));
    return altered.has(id) || !r.ledger.of("slack_read_channel", (i) => i.channel_id === id).some((c) => !c.isError) || leftOut(r, id, messages, mine)
      || (!more && unopened.some(([c]) => c === id)) || toOpen.concat(messages.filter((m) => m.thread).map((m) => [m.channel, m.thread])).some(([c, ts]) => c === id && cursorLeft(opened(c, ts).filter((k) => !k.isError).at(-1)));
  }).map((x) => x.channel);
  return { me, messages, errors, partial, cut, more, usage: r.usage, calls: r.calls, toolErrors: r.errors };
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
  const { messages, altered } = messagesOf(r, r.output.messages);
  const error = str(r.output.error).replace(/[^a-z0-9_]/gi, "").slice(0, 40) || null;
  const pages = r.ledger.of("slack_read_channel", (i) => i.channel_id === channel).filter((c) => !c.isError);
  // Handed to an agent once: one message left out, or with other words or another person, and nothing of it is.
  if (altered.size) throw invented(r, "a message with other words");
  if (!error && (!pages.length || leftOut(r, channel, messages))) throw shortened(r, "a message");
  return { me, messages, more: r.output.more === true || cursorLeft(pages.at(-1)), error, usage: r.usage, calls: r.calls, toolErrors: r.errors };
}
