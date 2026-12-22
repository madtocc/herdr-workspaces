// Slack through a Claude account's claude.ai Slack connector: the three reads Herdr asks for, each one read run
// (claude.js readRun) with only that operation's read tools (connfacts READ_TOOLS.slack), and what Herdr accepts back.
// Every answer is checked here before anything uses it: ids in Slack's shapes, names cut to size, nothing else kept.
// The model only transcribes what the tools return, and is held to the task whatever a message says: each call's
// conversation, thread, times and search words are compared with the task's as it's made (`rules`, guard.js), and every
// message, conversation and person listed must be in what the tools returned for that very conversation or search.
//
//   identity(account)                 slack_read_user_profile for the account itself: { user, userName, teamName, email }
//   browse(account, { query, after }) the profile, then slack_search_channels and slack_search_users for the words
//                                     (names and ids, never a message). Slack's connector has no "list everything", and
//                                     its search never finds a DM or a group DM.
//   talks(account, { ids })           the profile, then slack_read_channel on each id from a time that hasn't come: what it
//                                     opens (a person's id: your DM with them), never a message
//   watch(account, { reads, threadsAfter, threads })   the profile, slack_read_channel on each selected
//                                     conversation over its own times, slack_read_thread on threads with replies since
//                                     threadsAfter: the messages, transcribed, with each conversation's error if any.
// Slack's answers are kept in memory until the run's is checked, and a message is handed over with their words and
// their person, never the run's copy. Only where an answer can't be read message by message is the copy compared with it.
// A message Herdr can't match is given up alone; the others are handed over (messagesOf).
import { readRun, RunError, listRefused, invented, shortened, reworded, misshapen } from "./claude.js";
import { holds, outer } from "./guard.js";
import { slackIdentityOf, label } from "../connfacts.js";

const CHANNEL = /^[CGD][A-Z0-9]{6,}$/, USER = /^[UW][A-Z0-9]{6,}$/, TS = /^\d{1,12}\.\d{1,6}$/;
const ORIGIN = /^https:\/\/([a-z0-9-]+)\.slack\.com\b/;
const str = (v) => (typeof v === "string" ? v : "");
const arr = (v) => (Array.isArray(v) ? v : []);

const PROFILE = { type: "object", properties: { user: { type: "string" }, userName: { type: "string" }, teamName: { type: "string" }, email: { type: "string" } }, required: ["user"] };
const PROFILE_WORDS = "Call slack_read_user_profile once with no user_id (the signed-in person). In `me`, copy its User ID as user, its Display Name (else Real Name) as userName, its Organization Name as teamName and its Email as email.";

const PROFILE_RULE = { tool: "slack_read_user_profile", args: {}, loose: { response_format: null, include_locale: null } };

// Who the account is in Slack, from the run's `me`, as the profile tool really returned it for the signed-in person (a
// search can read other people's profiles too: never one of those): the connections' identity shape.
function meOf(r, o) {
  const id = slackIdentityOf(o);
  if (!id) throw misshapen(r, "Slack's connector didn't say which account this is");
  if (!r.ledger.has(id.user, "slack_read_user_profile", (i) => !i.user_id)) throw invented(r, "an account");
  return id;
}
// A message's ts as the connector gives it, or as its link does (p1766318400000100).
const tsIn = (text, ts) => holds(text, ts) || holds(text, `p${ts.replace(".", "")}`);
// --- what a read really returned: whose words are handed over ---
// The lines Slack's connector puts over a message. A line that starts with ">" is never one: it's a message's text.
const TS_LINE = /^[^\w>]{0,6}message[ _]?ts\W{1,4}(\d{6,12}\.\d{1,6})\b/i, RULE = /^[^\w>]*(={3}|-{3}|#{2} )/, FIELD = /^[^\w>]{0,4}[A-Za-z][A-Za-z ]{0,20}:/;
const lastUser = (s) => [...s.matchAll(/\b([UW][A-Z0-9]{6,})\b/g)].at(-1)?.[1] ?? null;
// A name without the address Slack's connector writes after it ("Sam <sam@example.com>"): it's never handed over.
const unmailed = (s) => s.slice(0, 600).replace(/<[^<>\s]*@[^<>\s]*>/g, " ");
// The person's name over a message: what stands before their id ("=== Message from Sam <…> (U…) at … ==="). The id is found
// first, and only a line's first 400 characters are matched (a name and an address): in an answer without Slack's marks, a
// person can write a line of any length in the same layout.
function nameIn(head) {
  for (const l of head.split("\n")) {
    const id = [...l.matchAll(/\([UW][A-Z0-9]{6,}\)/g)].at(-1);
    const name = id && id.index <= 400 ? /(?:\bfrom\b|\b(?:author|user|sender)\s*:)(.+)$/i.exec(l.slice(0, id.index))?.[1] : null;
    if (name) return label(unmailed(name).replace(/^[\s:*_]+|[\s*_]+$/g, ""), 80) || null;
  }
  return null;
}
// Who a header names, where its lines are surely Slack's own: { user, bot }. An app's messages have a person's kind of id,
// and an address at slack-bots.com; Slackbot has no address.
function senderOf(head) {
  const m = [...head.matchAll(/(?:<([^<>\s]*)>\s*)?\(([A-Z][A-Z0-9]{6,})\)/g)].at(-1), id = m?.[2] ?? "";
  return { user: USER.test(id) ? id : id ? null : lastUser(head), bot: /@slack-bots\.com$/i.test(m?.[1] ?? "") || id.startsWith("B") || id === "USLACKBOT" };
}
// What Slack itself writes in a person's name when they join, leave or rename a conversation: not a message of theirs.
const NOTICE = /^<@([UW][A-Z0-9]{6,})(?:\|[^>]*)?> has (?:(?:joined|left) the (?:channel|group)\.?(?: by invitation from <@[^>]*>\.?)?|renamed the (?:channel|group) from .+)$/;
// A message's text where every line of it is marked ("> "): { text, replies }, without the marks and without the lines the
// connector ends it with: how many replies its thread has, then its reactions and its files, one line each. A message that
// is only files says how many.
const AFTER = [/^Reactions: .*\(\d+\)\s*$/, /^Files: ?.*\(ID: F[A-Z0-9]{6,}\b[^()]*\)\s*$/];
function markedText(body) {
  const L = body.filter((l) => l.startsWith(">")).map((l) => l.replace(/^> ?/, ""));
  const blank = () => { while (L.length && !L.at(-1).trim()) L.pop(); };
  let files = 0;
  blank();
  for (let left = AFTER; ;) {
    const re = left.find((x) => x.test(L.at(-1) ?? ""));
    if (!re) break;
    if (re === AFTER[1]) files = L.at(-1).match(/\(ID: F[A-Z0-9]{6,}\b/g).length;
    left = left.filter((x) => x !== re);
    L.pop();
  }
  const replies = /^Thread: \d+ repl(?:y|ies)(?: \(latest: .*\))?\s*$/.test(L.at(-1) ?? "");
  if (replies) L.pop();
  blank();
  return { text: L.join("\n") || (files ? `(${files > 1 ? `${files} files` : "a file"}, no words)` : ""), replies };
}
// The best run of entries in the order Slack gives them (down: newest first), from the first one: { list: [entry],
// listed: how many of them the run listed }. Slack's own are always in order; one quoted inside a message is older or
// newer than its place. Between entries that can't all stand, in this order:
//   - the most messages the run listed (copies: the run's, by ts), so no number of quoted ones takes a real one's place;
//   - of two with one ts, the one where Slack's own is: the last going down, the first going up (a quote comes after it);
//   - the most of the others; then the newer (a message quotes what came before it).
// top: the ts of a thread's message, which can stand over its replies whatever their order.
const LISTED = 1e10, PLACED = 1e5;
function inOrder(list, down, copies, top = null) {
  const place = new Map(), time = (i) => (down && i === 0 && list[0].ts === top ? Infinity : list[i].t);
  for (const x of list) if (down || !place.has(x.ts)) place.set(x.ts, x);
  const worth = list.map((x) => (copies.has(x.ts) ? LISTED + (place.get(x.ts) === x ? PLACED : 0) : 1)), best = worth.map((n) => ({ n, next: -1 }));
  for (let i = list.length - 1; i >= 0; i--) {
    for (let j = i + 1; j < list.length; j++) {
      if (down ? !(list[j].t < time(i)) : !(list[j].t > time(i))) continue;
      const b = best[i], n = best[j].n + worth[i], t = list[b.next]?.t;
      if (n > b.n || (n === b.n && (list[j].t > t || (list[j].t === t && down)))) best[i] = { n, next: j };
    }
  }
  const out = [];
  for (let i = list.length ? 0 : -1; i >= 0; i = best[i].next) out.push(list[i]);
  return { list: out, listed: Math.floor((best[0]?.n ?? 0) / LISTED) };
}
// The messages in one answer of slack_read_channel or slack_read_thread: { list: [{ ts, user, name, bot, head, body, thread,
// host }], quotes: [ts], sure } (head: the lines over its text, body: its text's lines, host: the message before it).
// Slack's connector gives JSON whose `messages` is one text (seen in December 2026), each message a header and its text:
//   === Message from Sam <sam@example.com> (U…) at 2026-12-15 08:59:09 -03 ===     (a thread: "--- Reply 1 of 5 ---", then
//   Message TS: 1766318400.000100                                                    "From: Sam <…> (U…)" and "Time: …")
//   > a line of its text
//   > Thread: 5 replies (latest: …)
//   > Reactions: eyes (1)
// Every line of a text starts with ">" and no header line does, so what's a message is certain (sure): one quoted in
// another's text is that one's text (its ts is in quotes, for a run that lists it).
// An answer without those marks is read by the same header lines, as messages in a list (an array), or, worded another way,
// by each ts in it, with the whole answer as its text (any: true). copies: the run's copy of each message it listed.
//   quotes   Without the marks, a message can hold the connector's own layout, which would read as a message by the person
//            it names. The first message is always Slack's own; after it, one without the lines
//            Slack puts over a message, outside the time asked for, out of Slack's order, or that the run's own copy shows
//            inside the message before it, is that message's text and stays in it. A channel's answer is newest first, as
//            its tool says; a thread's tool doesn't say, so it's the order more of the messages the run listed follow,
//            oldest first when that doesn't tell (never by the others: a quote could turn it round).
function rawOf(c, copies = new Map()) {
  const o = outer(c);
  if (Array.isArray(o?.messages)) {
    return { quotes: [], list: o.messages.filter((m) => m && typeof m === "object" && TS.test(str(m.ts ?? m.message_ts))).map((m) => ({ ts: m.ts ?? m.message_ts, json: true, host: null,
      user: [m.user, m.user?.id, m.user_id].find((u) => USER.test(str(u))) ?? null, name: null, system: Boolean(m.subtype), bot: Boolean(m.bot_id || m.bot || m.is_bot) || m.subtype === "bot_message",
      head: JSON.stringify({ ...m, text: undefined }), body: [str(m.text)], thread: TS.test(str(m.thread_ts)) ? m.thread_ts : null, replies: Number(m.reply_count) > 0 })) };
  }
  const text = typeof o?.messages === "string" ? o.messages : c.text, lines = text.split("\n");
  const at = lines.flatMap((l, i) => (TS_LINE.test(l) ? [i] : []));
  const marked = lines.filter((l) => l.startsWith(">")), others = lines.filter((l) => !l.startsWith(">"));
  const sure = marked.length > 0 && others.every((l) => !l.trim() || RULE.test(l) || FIELD.test(l));
  const inText = [...new Set(marked.flatMap((l) => [...l.matchAll(/\b(\d{6,12}\.\d{1,6})\b/g)].map((m) => m[1])))];
  if (at.length) {
    // A message starts at the lines over its ts: up to the ruled one ("=== Message from …"), or the fields next to it.
    const all = at.map((i, k) => {
      let s = i;
      while (s > (at[k - 1] ?? -1) + 1 && i - s < 5) { if (RULE.test(lines[s - 1])) { s--; break; } if (!FIELD.test(lines[s - 1])) break; s--; }
      const ts = TS_LINE.exec(lines[i])[1];
      return { i, s, ts, t: Number(ts), over: i > s, ruled: i > s && RULE.test(lines[s]) };
    });
    if (sure) {
      const list = all.map((x, k) => {
        const head = lines.slice(x.s, x.i).join("\n"), body = markedText(lines.slice(x.i + 1, all[k + 1]?.s ?? lines.length)), who = senderOf(head);
        return { ts: x.ts, sure, user: who.user, name: nameIn(head), bot: who.bot || NOTICE.exec(body.text)?.[1] === (who.user ?? ""), head, body: [body.text], thread: null, host: null, replies: body.replies };
      });
      return { list, sure, quotes: inText.filter((ts) => !list.some((x) => x.ts === ts)) };
    }
    const first = all[0], inThread = c.tool === "slack_read_thread";
    const low = Number(inThread ? c.input.message_ts : c.input.oldest) || 0, high = Number(c.input.latest) || Infinity;
    const may = all.filter((x) => x === first || ((x.over || !first.over) && (inThread || x.ruled || !first.ruled) && x.t >= low && x.t <= high));
    const down = inOrder(may, true, copies, inThread ? c.input.message_ts : null), up = inThread ? inOrder(may, false, copies) : null;
    const kept = [];
    for (const x of (up && up.listed >= down.listed ? up : down).list) {
      const h = kept.at(-1), said = h ? copies.get(h.ts)?.split("\n").some((l) => TS_LINE.exec(l)?.[1] === x.ts) : false;
      // Shown inside the copy of the message before, and not because that one quotes it apart from Slack's own.
      if (!said || all.some((q) => q.i > h.i && q.i < x.i && q.ts === x.ts)) kept.push(x);
    }
    const list = kept.map((x, k) => {
      const head = lines.slice(x.s, x.i).join("\n"), body = lines.slice(x.i + 1, kept[k + 1]?.s ?? lines.length);
      return { ts: x.ts, user: lastUser(head), name: nameIn(head), bot: /\bbot\b|\(B[A-Z0-9]{6,}\)/i.test(head), head, body, thread: null, replies: body.some((l) => /^\W{0,4}(thread|repl(y|ies))\b[^\n]*[1-9]/i.test(l)) };
    });
    list.forEach((x, k) => { x.host = list[k - 1] ?? null; });
    return { list, quotes: [...new Set([...all.map((x) => x.ts), ...inText])].filter((ts) => !kept.some((x) => x.ts === ts)) };
  }
  const asked = Object.values(c.input).map(String), own = others.join("\n");
  const found = [...own.matchAll(/\b(\d{10}\.\d{6})\b/g)].map((m) => m[1]).concat([...own.matchAll(/\bp(\d{10})(\d{6})\b/g)].map((m) => `${m[1]}.${m[2]}`));
  return { quotes: inText.filter((ts) => !found.includes(ts)), list: [...new Set(found)].filter((ts) => !asked.includes(ts)).map((ts) => ({ ts, user: null, name: null, bot: false, head: text, body: [text], thread: null, host: null, any: true })) };
}
// A text without what a copy may word differently: a link's address beside its words, spaces, Slack's marks, quote and
// dash shapes, escapes.
const bare = (s) => s.replace(/<(?:https?:|mailto:)[^<>|\s]*\|([^<>]*)>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").normalize("NFKC").replace(/[\u2018\u2019\u201b]/g, "'").replace(/[\u201c\u201d]/g, "\"")
  .replace(/[\u2010-\u2015]/g, "-").replace(/[\s*_~`<>\u200b-\u200d\ufe0e\ufe0f\ufeff]+/g, "");
// A line Slack's connector adds around a message's text (how many replies, reactions, files), not the text itself.
const EXTRA = /^\W{0,4}(thread|repl(y|ies)|reactions?|files?|attachments?|permalink|link|edited)\b[^:\n]{0,30}:|^\s*$/i, EXTRAS = 8;
// A copy this long can be a longer message's beginning (a run copies the first 500 characters, counted loosely).
const LONG = 300;
// A message's own words, from its body without Slack's marks. The connector's lines before and after the text are left out
// only where the run's copy shows they aren't the text.
function wordsOf(copy, body) {
  let a = 0, z = body.length;
  while (a < z && !body[a].trim()) a++;
  while (z > a && !body[z - 1].trim()) z--;
  const L = body.slice(a, z), g = bare(copy), cut = g.replace(/\.{3}$/, "");
  let begins = null;
  for (let from = 0; from <= EXTRAS; from++) {
    for (let to = L.length; to >= from && L.length - to <= EXTRAS; to--) {
      const text = L.slice(from, to).join("\n"), b = bare(text);
      if (b === g) return text.trim();
      if (cut && begins == null && b.startsWith(cut)) begins = text.trim();
      if (to === from || !EXTRA.test(L[to - 1])) break;
    }
    if (from >= L.length || !EXTRA.test(L[from])) break;
  }
  return begins ?? L.join("\n");
}
// The messages of a run's answer: { messages, unmatched, missed }. Each has Slack's ids, and its ts is in what was really
// read from the conversation it's listed under (one of another conversation, or one the model made up, rejects the whole
// answer); its person, name and words are Slack's own.
//   unmatched  [{ channel, ts, why }]: messages given up, each alone: listed as one although it's inside another's text
//              (quoted), or with words or a person that can't be matched with an answer Herdr can't read by message (words).
//   missed     what Slack returned and the run didn't list, among those `counts` (x, call) names: { messages: those Slack's
//              answer gives whole, unmatched: those it doesn't (they may be the rest of the long message before them), apps:
//              those surely an app's, never handed over, but a person may answer one }.
function messagesOf(r, list, counts = () => true) {
  const copies = new Map(), read = new Map(), unmatched = [], listed = new Set();
  for (const m of arr(list)) {
    if (!m || typeof m !== "object") throw misshapen(r, "The read run's answer had a message that isn't one");
    const channel = str(m.channel).trim(), ts = str(m.ts).trim();
    if (!CHANNEL.test(channel) || !TS.test(ts)) throw misshapen(r, "The read run's answer had a message without Slack's ids");
    if (!copies.has(channel)) copies.set(channel, new Map());
    copies.get(channel).set(ts, str(m.text));
    listed.add(`${channel} ${ts}`);
  }
  for (const c of r.ledger.of(["slack_read_channel", "slack_read_thread"]).filter((x) => !x.isError)) {
    const id = str(c.input.channel_id);
    if (!read.has(id)) read.set(id, []);
    read.get(id).push({ c, ...rawOf(c, copies.get(id)) });
  }
  // Its thread is the one it was read in; the author's name and "not a person's message" (bot) only as the read says them.
  const made = (channel, own, m) => {
    const x = own.find((y) => !y.any && y.user) ?? own.find((y) => !y.any) ?? own[0], ts = x.ts, th = str(m?.thread_ts).trim(), author = label(unmailed(str(m?.author)), 80);
    const parent = own.map((y) => y.thread ?? y.in).find((p) => p && p !== ts) ?? (th && th !== ts && own.some((y) => holds(y.head, th)) ? th : null);
    return { channel, ts, thread: parent, user: (x.any ? str(m?.user).trim() : x.user) || null, author: x.name ?? (author && own.some((y) => y.head.includes(author)) ? author : null),
      text: (x.any ? str(m?.text) : x.sure ? x.body[0] : wordsOf(str(m?.text), x.body)).slice(0, 4000), bot: own.some((y) => y.bot && (y.sure || m?.bot === true)),
      replies: Number.isInteger(m?.replies) && m.replies > 0 ? Math.min(m.replies, 100000) : 0 };
  };
  const ownOf = (channel, ts) => (read.get(channel) ?? []).flatMap(({ c, list: l }) => l.filter((x) => x.ts === ts).map((x) => ({ ...x, in: str(c.input.message_ts) || null })));
  const messages = [];
  for (const m of arr(list)) {
    const channel = str(m.channel).trim(), ts = str(m.ts).trim(), th = str(m.thread_ts).trim(), user = str(m.user).trim();
    if ((th && !TS.test(th)) || (user && !USER.test(user))) throw misshapen(r, "The read run's answer had a message without Slack's ids");
    const calls = read.get(channel) ?? [], own = ownOf(channel, ts);
    if (!own.length && calls.some((x) => x.quotes.includes(ts))) { unmatched.push({ channel, ts, why: "quoted" }); continue; }
    if (!own.length) throw invented(r, "a message");
    if (th && th !== ts && !calls.some(({ c }) => c.input.message_ts === th || tsIn(c.text, th))) throw invented(r, "a thread");
    // Slack's answer names its person (or that it has none); read as one text, the copy's person and words must be in it.
    const told = own.some((x) => (x.any ? (user ? holds(x.head, user) : m.bot === true) && bare(x.body[0]).includes(bare(str(m.text)).replace(/\.{3}$/, "")) : x.user || x.bot || x.json));
    if (told) messages.push(made(channel, own, m)); else unmatched.push({ channel, ts, why: "words" });
  }
  const missed = { messages: [], unmatched: [], apps: [] };
  for (const [channel, calls] of read) for (const { c, list: l, quotes, sure } of calls) {
    for (const x of l) {
      const key = `${channel} ${x.ts}`;
      if (x.bot && (x.sure || x.json) && !listed.has(key) && counts(x, c)) { listed.add(key); missed.apps.push({ ...made(channel, ownOf(channel, x.ts), null), unopened: x.replies === true }); continue; }
      if (x.bot || (!x.user && x.system) || listed.has(key) || !counts(x, c)) continue;
      listed.add(key);
      // Without Slack's marks, it may be text of the nearest message before it that the run listed: when that one's copy names
      // it, or is as long as a longer message's beginning. With none listed before it, only the first message is surely one.
      let h = x.host;
      while (h && !copies.get(channel)?.has(h.ts)) h = h.host;
      const copy = h ? copies.get(channel).get(h.ts) : null, inside = x.sure ? false : copy == null ? x.host != null : copy.includes(x.ts) || copy.length >= LONG;
      if (x.any || !x.user || inside) missed.unmatched.push({ channel, ts: x.ts, why: "left out" });
      else missed.messages.push({ ...made(channel, ownOf(channel, x.ts), null), unopened: x.replies === true });
    }
    // Taken as inside another message, though it has a time of its own in what was asked for: said, in case it was one.
    // Where it surely is a quote, there's nothing to say.
    for (const ts of sure ? [] : quotes) if (!listed.has(`${channel} ${ts}`) && counts({ ts }, c) && !ownOf(channel, ts).length) { listed.add(`${channel} ${ts}`); missed.unmatched.push({ channel, ts, why: "quoted" }); }
  }
  return { messages, unmatched, missed };
}
// What a channel search returned, section by section: [{ id, name }] (each has a "Name: #x" line and a link that ends in
// the conversation's id). Empty when the connector words its answer another way.
const sectionsOf = (text) => text.split(/\n(?=#{2,} |-{3,})/);
const foundChannels = (text) => sectionsOf(text).map((s) => ({ id: /\/archives\/([CGD][A-Z0-9]{6,})/.exec(s)?.[1] ?? null, name: /^Name: *#?(.+?) *$/m.exec(s)?.[1] ?? null, private: /^Channel Type: *private/m.test(s) })).filter((x) => x.id && x.name);
// What a people search returned, person by person: [{ id, name, title, team }] (team: the workspace in their own link, the
// section's last one, so nothing a person writes about themselves stands for it). Empty when it's worded another way.
function foundPeople(text) {
  const line = (s, k) => new RegExp(`^${k}: *(.+?) *$`, "m").exec(s)?.[1] ?? null;
  return sectionsOf(text).map((s) => {
    const id = /^User ID: *([UW][A-Z0-9]{6,}) *$/m.exec(s)?.[1] ?? null, at = [...s.matchAll(/^Permalink: .*?https:\/\/([a-z0-9-]+)\.slack\.com\/team\/([UW][A-Z0-9]{6,})/gm)].at(-1);
    return { id, name: line(s, "Name"), title: line(s, "Title"), team: at && at[2] === id ? at[1] : null };
  }).filter((x) => x.id && x.name);
}
// The handles of people whose profiles the run read: { "<user id>": "avery" }.
const handlesOf = (r) => new Map(r.ledger.of("slack_read_user_profile", (i) => Boolean(i.user_id)).filter((c) => !c.isError)
  .flatMap((c) => { const id = str(c.input.user_id), name = /^Username: *@?([^\s]{1,80}) *$/m.exec(c.text)?.[1]; return name && new RegExp(`^User ID: *${id}\\b`, "m").test(c.text) ? [[id, name]] : []; }));

export async function identity(account, opts = {}) {
  const r = await readRun({ ...opts, account, service: "slack", op: "identity",
    task: { words: PROFILE_WORDS.replace("In `me`, copy", "Copy"), spec: { op: "identity", tool: "slack_read_user_profile", args: {} }, rules: [PROFILE_RULE] }, schema: PROFILE });
  const id = meOf(r, r.output);
  return { identity: id, usage: r.usage, calls: r.calls };
}

// Setup's search: channels and people whose names match the words (20 each a page; after: the cursors an earlier answer
// gave). Names and ids only: { me, channels: [{ id, name, kind: "public" | "private", archived? }], users: [{ id, name (the
// handle, when it was read), displayName, title? }], origin, peopleOrigin, … }. A person's name, title and link are read
// from Slack's answer itself. People who share a name get their handles, from their profiles in the same run, so they can be
// told apart. The workspace's address comes from the channels' links, or (peopleOrigin) from the people's.
const PROFILES_MAX = 10;
export async function browse(account, { query, after = null } = {}, opts = {}) {
  const q = label(query, 80);
  if (!q) throw new RunError("usage", "Type a channel's or a person's name to search for");
  const keywords = q.split(/\s+/).filter(Boolean).slice(0, 6);
  const spec = { op: "browse", profile: { tool: "slack_read_user_profile", args: {} },
    channels: { tool: "slack_search_channels", args: { keywords, natural_language_query: q, channel_types: "public_channel,private_channel", limit: 20, response_format: "detailed", ...(after?.ch ? { cursor: after.ch } : {}) } },
    people: { tool: "slack_search_users", args: { keywords, natural_language_query: q, limit: 20, response_format: "detailed", ...(after?.us ? { cursor: after.us } : {}) } },
    sameName: { tool: "slack_read_user_profile", most: PROFILES_MAX } };
  const schema = { type: "object", required: ["me", "channels", "people"], properties: {
    me: PROFILE,
    channels: { type: "array", items: { type: "object", required: ["id", "name"], properties: { id: { type: "string" }, name: { type: "string" }, permalink: { type: "string" }, private: { type: "boolean" }, archived: { type: "boolean" } } } },
    channelsCursor: { type: "string" },
    people: { type: "array", items: { type: "object", required: ["id"], properties: { id: { type: "string" }, name: { type: "string" }, displayName: { type: "string" } } } },
    peopleCursor: { type: "string" },
    errors: { type: "array", items: { type: "string" } } } };
  const words = `${PROFILE_WORDS} Then call slack_search_channels once and slack_search_users once with exactly the arguments in the task. ` +
    "List every channel the search returned (its id, its name without #, its Permalink, whether it's private or archived) and every person (user id, username, display name). " +
    `If two or more of the people found have the same Name, call slack_read_user_profile once for each of those, with their User ID as user_id (${PROFILES_MAX} at most); otherwise never call it with a user_id. ` +
    "Copy a next-page cursor if a search gave one; leave it out otherwise. Never read a channel's messages.";
  const search = (x) => { const { limit, response_format, ...args } = x.args; return { tool: x.tool, args, loose: { limit, response_format: null } }; };
  const twin = { ...PROFILE_RULE, args: { user_id: (v, _i, ledger) => USER.test(str(v)) && ledger.has(v, "slack_search_users") } };
  const r = await readRun({ ...opts, account, service: "slack", op: "browse", task: { words, spec, rules: [PROFILE_RULE, twin, search(spec.channels), search(spec.people)] }, schema });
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
    channels.push({ id, name, kind: c.private || named.some((x) => x.id === id && x.private) ? "private" : "public", member: true, ...(c.archived ? { archived: true } : {}) });
  }
  const people = r.ledger.of("slack_search_users").filter((c) => !c.isError).flatMap((c) => foundPeople(c.text)), handles = handlesOf(r);
  const users = [];
  for (const u of arr(r.output.people)) {
    const id = str(u?.id).trim();
    if (!USER.test(id) || users.some((x) => x.id === id) || users.length >= 200) continue;
    if (!r.ledger.has(id, "slack_search_users")) throw invented(r, "a person");
    const x = people.find((p) => p.id === id);
    users.push(x ? { id, name: label(handles.get(id), 80), displayName: label(x.name, 80) || id, ...(label(x.title, 80) ? { title: label(x.title, 80) } : {}) }
      : { id, name: label(u.name, 80), displayName: label(u.displayName || u.name, 80) || id });
  }
  const refused = listRefused(r, channels.length + users.length);
  if (refused === "rate") throw new RunError("rate", "Slack is rate limiting this account", { usage: r.usage });
  if (refused) throw new RunError("no_permission", "Slack refused the search (missing permission)", { usage: r.usage });
  const cur = (v, tool) => (typeof v === "string" && v.length > 0 && v.length <= 1200 && !/[\u0000-\u001f]/.test(v) && r.ledger.of(tool).some((c) => c.text.includes(v)) ? v : null);
  // One address only: links to two workspaces mean the answer can't be trusted for links.
  const one = (set) => (set.size === 1 ? `https://${[...set][0]}.slack.com` : null);
  const origin = one(domains), peopleOrigin = one(new Set(people.map((p) => p.team).filter(Boolean)));
  return { me, channels, users, origin, peopleOrigin, cursors: { ch: cur(r.output.channelsCursor, "slack_search_channels"), us: cur(r.output.peopleCursor, "slack_search_users") }, usage: r.usage, calls: r.calls };
}

// What each id opens on the account, for a person or a conversation picked in Setup: { me, talks: [{ ask, id, kind: "dm" |
// "group" | "channel", name }], missing: [{ ask, why }] }. slack_read_channel answers with the conversation's own line
// first, and asked from a time that hasn't come it has no message to return. A person's id opens your DM with them, and
// that line has the DM's own id, which its messages' links need. A group DM's line has no name and its id can start with C.
// Everything is read from that line in Slack's answer, never from the run's words.
export const TALKS_MAX = 10;
const AHEAD = "4102444800.000000"; // 1 January 2100
const TALK_LINE = /^\s*Channel: (DM|Group DM|#(\S.{0,99}?)) \(([CGD][A-Z0-9]{6,})\)[^\n]*(?:\n|$)/;
export async function talks(account, { ids } = {}, opts = {}) {
  const asked = [...new Set(arr(ids).map((x) => str(x).trim()))];
  if (!asked.length || asked.length > TALKS_MAX || !asked.every((x) => USER.test(x) || CHANNEL.test(x))) throw new RunError("usage", `Name 1 to ${TALKS_MAX} people or conversations by their Slack ids`);
  const spec = { op: "talks", profile: { tool: "slack_read_user_profile", args: {} }, reads: asked.map((id) => ({ tool: "slack_read_channel", args: { channel_id: id, oldest: AHEAD, limit: 1, response_format: "concise" } })) };
  const words = `${PROFILE_WORDS} Then call slack_read_channel once for each entry in the task's reads, with exactly its arguments. They ask for a time that hasn't come, so no message comes back: that's expected. ` +
    "An error is an answer too: go on with the next one. List nothing else; `read` is how many you called.";
  const r = await readRun({ ...opts, account, service: "slack", op: "talks", schema: { type: "object", required: ["me"], properties: { me: PROFILE, read: { type: "integer" } } },
    task: { words, spec, rules: [PROFILE_RULE, ...spec.reads.map(({ tool, args }) => { const { limit, response_format, ...rest } = args; return { tool, args: rest, loose: { limit, response_format: null } }; })] } });
  const me = meOf(r, r.output?.me), got = { me, talks: [], missing: [], usage: r.usage, calls: r.calls };
  for (const ask of asked) {
    const c = r.ledger.of("slack_read_channel", (i) => str(i.channel_id) === ask).at(-1);
    if (!c) throw misshapen(r, "The read run didn't look every conversation up");
    if (c.isError && /rate_?limit/i.test(c.text)) throw new RunError("rate", "Slack is rate limiting this account", { usage: r.usage });
    const o = c.isError ? null : outer(c), m = o ? TALK_LINE.exec(typeof o.messages === "string" ? o.messages : "") : TALK_LINE.exec(c.isError ? "" : c.text);
    const kind = !m ? null : m[1] === "DM" ? "dm" : m[1] === "Group DM" ? "group" : "channel";
    if (!c.isError && !m) throw misshapen(r, "Slack's connector didn't say which conversation it opened");
    // A person's id opens a DM, a conversation's id itself: anything else isn't what was asked for.
    if (!m || (USER.test(ask) ? kind !== "dm" : m[3] !== ask)) got.missing.push({ ask, why: /missing_scope|not_allowed|access_denied|permission/i.test(c.isError ? c.text : "") ? "no_permission" : "not_found" });
    else got.talks.push({ ask, id: m[3], kind, ...(kind === "channel" ? { name: label(m[2], 80) } : {}) });
  }
  return got;
}

// Whether a page names a next one: a cursor in the answer's own paging fields, never in a message's text.
const paging = (o) => Object.entries(o ?? {}).some(([k, v]) => (typeof v === "string" ? (/cursor/i.test(k) ? v !== "" : /pagination/i.test(k) && /cursor[^A-Za-z0-9]{1,12}[A-Za-z0-9+/=_-]{6,}/i.test(v))
  : /metadata|pagination|paging/i.test(k) && v && typeof v === "object" && paging(v)));
const cursorLeft = (c) => Boolean(c) && paging(outer(c));

// An approved watch's read: what each selected conversation holds over its own times (`reads`: [{ channel, oldest, latest? }],
// Slack ts, both left out themselves), and replies since threadsAfter in threads that have them: those the channel read
// shows, and the older threads the caller still follows (`threads`: [{ channel, ts }], from the source's position, so a
// late reply to a message read on an earlier check is found). { me, messages: [{ channel, ts, thread, user, author, text,
// bot, replies }], errors: [{ channel, error }], partial: [channel], unmatched: [{ channel, ts }], cut: [channel],
// more, unopened: [{ channel, ts }], usage, calls }, or RunError. The messages are Slack's own words, with those the run
// left out. unmatched: messages given up, each alone (messagesOf). partial: the conversations with nothing to use: not
// read, a followed thread not opened or not read to its end, or no message Herdr could match. cut: the conversations with
// more in that time than WATCH_PAGES pages held: slack_read_channel answers newest first, so what's missing is their
// oldest part. more: threads were left unread (unopened: those known of). threadsBefore: only replies before it (a shorter
// stretch of time).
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
  // What a call was asked for: a read's edges weren't, and a thread's answer starts with the message it's on.
  const mine = (m, c) => {
    const x = asks.find((a) => a.channel === c.input.channel_id), t = Number(m.ts);
    if (c.tool === "slack_read_thread") return Boolean(x) && m.ts !== c.input.message_ts && t > Number(threadsAfter) && !(t >= Number(threadsBefore ?? Infinity));
    return Boolean(x) && t > Number(x.oldest) && !(t >= Number(x.latest ?? Infinity));
  };
  const { messages: listed, unmatched: refused, missed } = messagesOf(r, r.output.messages, mine);
  const left = [...missed.messages, ...missed.apps];
  const messages = [...listed, ...left.map(({ unopened: _, ...m }) => m)], unmatched = [...refused, ...missed.unmatched].map(({ channel, ts }) => ({ channel, ts }));
  const errors = arr(r.output.errors).filter((e) => CHANNEL.test(str(e?.channel))).map((e) => ({ channel: e.channel, error: str(e.error).replace(/[^a-z0-9_]/gi, "").slice(0, 40) || "unreadable" }));
  // Cut short: as the run says, or as its calls show (every page used and full, or the last page naming a cursor nobody
  // asked with). Said once too often costs one more read; never said, the oldest messages would be passed over.
  const cut = ids.filter((id) => {
    if (errors.some((e) => e.channel === id)) return false;
    if (arr(r.output.cut).includes(id)) return true;
    const pages = r.ledger.of("slack_read_channel", (i) => i.channel_id === id).filter((c) => !c.isError);
    return cursorLeft(pages.at(-1)) || messages.filter((m) => m.channel === id && !m.thread).length >= WATCH_PAGES * WATCH_PAGE;
  });
  // What the run left unread, conversation by conversation, told from its calls.
  const opened = (id, ts) => r.ledger.of("slack_read_thread", (i) => i.channel_id === id && i.message_ts === ts);
  const full = new Set(r.ledger.of("slack_read_thread").map((c) => `${c.input.channel_id} ${c.input.message_ts}`)).size >= WATCH_THREADS;
  const toOpen = [...known.map((k) => [k.channel_id, k.message_ts]), ...(threadsAfter ? messages.filter((m) => !m.thread && m.replies > 0 && Number(m.ts) > Number(threadsAfter)).map((m) => [m.channel, m.ts]) : [])];
  const unopened = toOpen.filter(([id, ts]) => !opened(id, ts).length), more = r.output.more === true || (full && unopened.length > 0);
  const partial = asks.filter((x) => {
    const id = x.channel;
    if (errors.some((e) => e.channel === id)) return false;
    return !r.ledger.of("slack_read_channel", (i) => i.channel_id === id).some((c) => !c.isError)
      || (unmatched.some((m) => m.channel === id) && !messages.some((m) => m.channel === id))
      || (!more && unopened.some(([c]) => c === id)) || toOpen.concat(messages.filter((m) => m.thread).map((m) => [m.channel, m.thread])).some(([c, ts]) => c === id && cursorLeft(opened(c, ts).filter((k) => !k.isError).at(-1)));
  }).map((x) => x.channel);
  // A message the run left out can have replies it didn't look for.
  const alone = left.filter((m) => m.unopened && !m.thread && !opened(m.channel, m.ts).length).map((m) => [m.channel, m.ts]);
  return { me, messages, errors, partial, unmatched, cut, more, unopened: [...unopened, ...alone].map(([channel, ts]) => ({ channel, ts })), usage: r.usage, calls: r.calls, toolErrors: r.errors };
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
  const { messages, unmatched, missed } = messagesOf(r, r.output.messages);
  const error = str(r.output.error).replace(/[^a-z0-9_]/gi, "").slice(0, 40) || null;
  const pages = r.ledger.of("slack_read_channel", (i) => i.channel_id === channel).filter((c) => !c.isError);
  // Handed to an agent once: with a message left out, or one that can't be matched with Slack's answer, nothing of it is.
  // One quoted inside another message is there already, in that message's text.
  if (unmatched.some((m) => m.why === "words")) throw reworded(r, "a message");
  if (!error && (!pages.length || missed.messages.length || missed.unmatched.some((m) => m.why === "left out"))) throw shortened(r, "a message");
  return { me, messages, more: r.output.more === true || cursorLeft(pages.at(-1)), error, usage: r.usage, calls: r.calls, toolErrors: r.errors };
}
