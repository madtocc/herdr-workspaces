// Gmail through a Claude account's claude.ai Gmail connector (Google's own Gmail MCP server, gmailmcp.googleapis.com/mcp/v1):
// the reads Herdr asks for, each one read run (claude.js readRun) with only that operation's read tools (connfacts
// READ_TOOLS.gmail), and what Herdr accepts back. Every answer is checked here before anything uses it: ids in Gmail's
// shapes, dates that parse, names cut to size, nothing else kept. The model only transcribes what the tools return, and is
// held to the task whatever a message says: each call's search, page token and message id are compared with the task's as
// it's made (`rules`, guard.js), and every label and message listed must be in what the tools returned for that very search
// or message, with the labels Gmail gave it. Nothing here adds or removes a label or marks a message read: the tools that
// do (update_message_labels, label_*/unlabel_*, trash_*, …) are never allowed, and the three read tools used are marked
// read-only in Google's reference (search_threads, list_labels, get_message).
//
// Who the account is: Google's Gmail server has no profile tool and doesn't name the account, so it's told by the account's
// own sent mail: search_threads "in:sent" (SENT_THREADS threads, metadata only: no subject, no text; enough of them that
// a week of writing from another of its addresses doesn't change which one it uses most), the sender of each message
// labeled SENT. A mailbox can send as more than one address (send-as aliases), so an address among them proves nothing by
// itself: another mailbox may send as it too. Adding keeps every address seen and which one was used most
// (identity.senders, identity.top), and the person says which is the account's when there's more than one. A check of a
// known account (expect: its identity) passes while the mail still comes from those addresses only, the same one most;
// a new address, or another one used most, comes back as `unsure` (connfacts gmailSenders): nothing is read through it
// until the person confirms it's the same mailbox. An account that has never sent mail can't be told this way.
// Every run starts with it, so each read is checked against the account it was added as.
//
//   identity(account, { expect })              { identity }
//   browse(account, { expect })                the identity, then list_labels: names, ids and kinds, never a message
//   watch(account, { labels, after, expect })  the identity, list_labels (is each selected label still there, under the
//                                              same name), then search_threads per label (metadata only: ids, dates,
//                                              labels; never a subject, text or attachment), 50 threads a page,
//                                              LIST_PAGES pages
//   open(account, { ids, expect })             the identity, then get_message in MINIMAL format for each new message
//                                              (sender, subject, Gmail's snippet, date, labels; never the body or an
//                                              attachment, never another message of its conversation)
import { readRun, RunError, listRefused, invented, shortened, misshapen } from "./claude.js";
import { holds, outer, pagesLeft } from "./guard.js";
import { GOOGLE_EMAIL, GMAIL_ORIGIN, label, gmailLabelOk, gmailSenders } from "../connfacts.js";

const MESSAGE_ID = /^[A-Za-z0-9_-]{6,64}$/;
export const LIST_PAGES = 3, PAGE_SIZE = 50, OPEN_MAX = 20;
const str = (v) => (typeof v === "string" ? v : "");
const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);

// Gmail's own labels a watch can select, by the search operator that finds their mail (Gmail's search takes a user
// label's display name, never its id) and the name Setup shows. Drafts, Spam, Trash, Unread and Chat can't be selected.
export const SYSTEM_LABELS = {
  INBOX: ["in:inbox", "Inbox"], STARRED: ["is:starred", "Starred"], IMPORTANT: ["is:important", "Important"], SENT: ["in:sent", "Sent"],
  CATEGORY_PERSONAL: ["category:primary", "Primary"], CATEGORY_SOCIAL: ["category:social", "Social"], CATEGORY_PROMOTIONS: ["category:promotions", "Promotions"],
  CATEGORY_UPDATES: ["category:updates", "Updates"], CATEGORY_FORUMS: ["category:forums", "Forums"],
};
const systemId = (id) => /^[A-Z][A-Z_]*$/.test(id);
// The search for one selected label: Gmail's operator for its own labels; for one of the person's, label: and its name
// quoted (Gmail matches a user label by its display name). null: a label no search can name (a quote or a control
// character in its name, or one of Gmail's own that isn't listed above).
export function gmailQuery(id, name) {
  if (!gmailLabelOk(id)) return null;
  if (systemId(id)) return SYSTEM_LABELS[id]?.[0] ?? null;
  const n = str(name).trim();
  if (!n || n.length > 225 || /["\\\u0000-\u001f\u007f]/.test(n)) return null;
  return `label:"${n}"`;
}

const ME = { type: "object", required: ["sent"], properties: { sent: { type: "array", items: { type: "string" } } } };
export const SENT_THREADS = 25;
const IDENTITY_CALL = { tool: "search_threads", args: { query: "in:sent", pageSize: SENT_THREADS, view: "THREAD_VIEW_METADATA_ONLY" } };
const ME_WORDS = "First call search_threads once with exactly the identity call's arguments (the account's latest sent mail, metadata only). " +
  "In `me`, give as sent the sender address of every message in that answer whose labelIds include SENT, newest first.";
const NOT_ME = "Gmail's connector didn't say which account this is (Herdr reads the address from the account's sent mail: it needs one sent message)";

const ME_RULE = { tool: "search_threads", args: { query: "in:sent", view: "THREAD_VIEW_METADATA_ONLY" }, loose: { pageSize: SENT_THREADS } };
const isMe = (i) => i.query === "in:sent" && !i.pageToken;

// The messages a search really returned, each with its thread's id: [{ id, threadId, sender, date, labelIds }] (empty when
// Gmail's answer isn't JSON with a list of threads: nothing to compare the run's copy with).
const rawOf = (calls) => calls.filter((c) => !c.isError).flatMap((c) => arr(outer(c)?.threads).flatMap((t) => arr(t?.messages).filter((m) => obj(m) && str(m.id)).map((m) => ({ threadId: t.id, ...m }))));
const addressIn = (s) => (/<([^<>\s]+)>\s*$/.exec(str(s))?.[1] ?? str(s)).trim().toLowerCase();

// The account in a connection's identity shape: the senders the identity call really returned (the run's copy of them, `me`,
// only when that answer can't be read here). expect: the identity a known account was added with (it stays that one, or
// comes back `unsure` with why).
function meOf(r, expect = null) {
  const clean = (l) => l.filter((x) => GOOGLE_EMAIL.test(x)).slice(0, 5 * SENT_THREADS);
  const said = clean(arr(obj(r.output?.me)?.sent).map((x) => str(x).trim().toLowerCase()));
  if (!said.length) throw misshapen(r, NOT_ME);
  if (said.some((x) => !r.ledger.has(x, "search_threads", isMe, { fold: true }))) throw invented(r, "an account");
  const sent = clean(rawOf(r.ledger.of("search_threads", isMe).slice(0, 1)).filter((m) => arr(m.labelIds).includes("SENT")).map((m) => addressIn(m.sender)));
  return { team: "google.com", teamName: "Google", origin: GMAIL_ORIGIN, ...gmailSenders(sent.length ? sent : said, expect) };
}
// A message's labels: Gmail's own list of them. What the run copied must be in it (or, when its answer isn't JSON, in the
// answer the message came in).
function labelsOf(r, m, id, tool, test) {
  const plain = (l) => arr(l).map((v) => str(v)).filter((v) => /^[A-Za-z0-9_-]{1,64}$/.test(v)).slice(0, 50);
  const given = plain(m.labelIds), own = r.ledger.objects(id, tool, test).map((o) => o.labelIds).filter(Array.isArray);
  const has = own.find((l) => given.every((x) => l.includes(x)));
  if (own.length ? !has : given.some((x) => !r.ledger.has(x, tool, test))) throw invented(r, "a label");
  return has ? plain(has) : given;
}
// Whether those searches returned a message under a label that the run didn't list.
const leftOut = (calls, listed, labelId) => rawOf(calls).some((m) => !listed.some((x) => x.id === m.id) && (!Array.isArray(m.labelIds) || m.labelIds.includes(labelId)));
// A message's field as Gmail gave it, else the run's copy.
const fieldOf = (r, id, tool, test, key, copy) => { const v = r.ledger.objects(id, tool, test).map((o) => o[key]).find((x) => typeof x === "string"); return v ?? copy; };
export async function identity(account, { expect = null } = {}, opts = {}) {
  const r = await readRun({ ...opts, account, service: "gmail", op: "identity",
    task: { words: `${ME_WORDS} Call nothing else.`, spec: { op: "identity", identity: IDENTITY_CALL }, rules: [ME_RULE] }, schema: { type: "object", required: ["me"], properties: { me: ME } } });
  return { identity: meOf(r, expect), usage: r.usage, calls: r.calls };
}

// The names list_labels gave a label's id (none when its answer isn't JSON).
const nameOf = (r, id) => [...r.ledger.objects(id, "list_labels", undefined, "labelId"), ...r.ledger.objects(id, "list_labels")].map((o) => label(o.name, 80)).filter(Boolean);
const LABEL = { type: "object", required: ["id"], properties: { id: { type: "string" }, name: { type: "string" }, type: { type: "string" } } };
// Setup's list: the account's labels a watch can select, by id, name and kind (Gmail's own first, with plain names);
// never a message or a count. list_labels answers every label at once.
// list_labels has no pages of its own, but one run's answer can only carry so many: a run transcribes LABELS_PAGE of
// them from position `from` (in list_labels' order) and says how many there are, so Search further reaches the rest,
// one more run each. { me, labels, next: the position to go on from, or null when that was the last of them }.
export const LABELS_PAGE = 250;
export async function browse(account, { expect = null, from = 0 } = {}, opts = {}) {
  const at = Number.isInteger(from) && from >= 0 && from < 10000 ? from : 0;
  const spec = { op: "browse", identity: IDENTITY_CALL, labels: { tool: "list_labels", args: {}, from: at, max: LABELS_PAGE } };
  const schema = { type: "object", required: ["me", "labels", "total"], properties: { me: ME, labels: { type: "array", items: LABEL }, total: { type: "integer" }, errors: { type: "array", items: { type: "string" } } } };
  const words = `${ME_WORDS} Then call list_labels once. In total, give how many labels it returned. List the labels at positions from to from + max - 1 (counting from 0, in the order it returned them): ` +
    "each one's labelId as id, its name, and its labelType as type. Never list a message.";
  const r = await readRun({ ...opts, account, service: "gmail", op: "browse", task: { words, spec, rules: [ME_RULE, { tool: "list_labels", args: {} }] }, schema });
  const me = meOf(r, expect);
  const labels = [];
  const given = arr(r.output.labels);
  for (const x of given.slice(0, LABELS_PAGE)) {
    const id = str(x?.id).trim();
    if (!gmailLabelOk(id) || labels.some((l) => l.id === id)) continue;
    const system = systemId(id) || /^system$/i.test(str(x.type));
    const name = system ? SYSTEM_LABELS[id]?.[1] : label(x.name, 80);
    if (!name || !gmailQuery(id, system ? null : str(x.name))) continue;
    // One the list returned, under the name it returned for that id.
    const was = system ? [] : nameOf(r, id);
    if (!r.ledger.has(id, "list_labels") || (was.length && !was.includes(name))) throw invented(r, "a label");
    labels.push({ id, name, system });
  }
  const refused = listRefused(r, given.length);
  if (refused === "rate") throw new RunError("rate", "Gmail is rate limiting this account", { usage: r.usage });
  if (refused) throw new RunError("no_permission", "Gmail refused the list of labels (missing permission)", { usage: r.usage });
  labels.sort((a, b) => Number(b.system) - Number(a.system) || a.name.localeCompare(b.name));
  const total = Number.isInteger(r.output.total) && r.output.total >= 0 ? Math.min(r.output.total, 10000) : given.length;
  return { me, labels, next: at + LABELS_PAGE < total && given.length > 0 ? at + LABELS_PAGE : null, usage: r.usage, calls: r.calls };
}

// A label's error in one word: what Gmail said, as Herdr's gap words.
const errWord = (s) => {
  const v = str(s).toLowerCase();
  return /rate|quota|too many|429/.test(v) ? "rate" : /not.?found|404|410|gone|deleted|invalid.?label/.test(v) ? "not_found" : /forbidden|403|permission|denied|insufficient|access/.test(v) ? "no_permission" : "unreadable";
};
const minuteOf = (d) => { const t = Date.parse(str(d)); return Number.isNaN(t) ? null : Math.floor(t / 60e3); };

// An approved watch's list: each selected label's messages received from `after` (Gmail's YYYY/MM/DD), as ids, threads,
// dates and labels only. labels: [{ id, name, query }] (gmailQuery). { me, labels: { [id]: { found, name } }, results:
// { [id]: { error, truncated, partial, messages: [{ id, thread, minute, labelIds }] } }, usage, calls }. partial: the run
// left out a message Gmail returned under that label, or never made its search. The caller checks every result against
// the selection.
export async function watch(account, { labels, after, expect = null }, opts = {}) {
  const asks = arr(labels).filter((l) => gmailLabelOk(l?.id) && str(l?.query));
  const spec = { op: "watch", identity: IDENTITY_CALL, labels: { tool: "list_labels", args: {}, ids: asks.map((l) => l.id) }, pagesPerLabel: LIST_PAGES,
    searches: asks.map((l) => ({ label: l.id, tool: "search_threads", args: { query: `${l.query} after:${after}`, pageSize: PAGE_SIZE, view: "THREAD_VIEW_METADATA_ONLY" } })) };
  const schema = { type: "object", required: ["me", "labels", "results"], properties: {
    me: ME,
    labels: { type: "array", items: { type: "object", required: ["id", "found"], properties: { id: { type: "string" }, name: { type: "string" }, found: { type: "boolean" } } } },
    results: { type: "array", items: { type: "object", required: ["label"], properties: {
      label: { type: "string" }, truncated: { type: "boolean" }, error: { type: "string" },
      messages: { type: "array", items: { type: "object", required: ["id", "thread"], properties: { id: { type: "string" }, thread: { type: "string" }, date: { type: "string" }, labelIds: { type: "array", items: { type: "string" } } } } } } } } } };
  const words = `${ME_WORDS} Then call list_labels once; in labels, give each of the task's label ids: found true with its current name when list_labels has that labelId, found false when it doesn't. ` +
    "Then, for each search in the task, call search_threads with exactly its arguments; while an answer gives a nextPageToken, call it again with the same arguments and that pageToken, at most pagesPerLabel calls a search. " +
    "In results, give each search its label, truncated: true if a nextPageToken was left, or error with Gmail's error if it couldn't be read, and as messages every message of every thread those calls returned: " +
    "its id, its thread's id as thread, its date as given, and its labelIds. Never call get_thread, never read a label the task doesn't list.";
  const searches = spec.searches.map((x) => ({ tool: "search_threads", args: { query: x.args.query, view: x.args.view }, page: "pageToken", loose: { pageSize: PAGE_SIZE } }));
  const r = await readRun({ ...opts, account, service: "gmail", op: "watch", task: { words, spec, rules: [ME_RULE, { tool: "list_labels", args: {} }, ...searches] }, schema });
  const me = meOf(r, expect);
  const found = {};
  for (const l of arr(r.output.labels)) {
    const id = str(l?.id).trim();
    if (!gmailLabelOk(id)) throw misshapen(r, "The read run's answer named a label without Gmail's id");
    // Found and its name, or not found, as list_labels has it.
    const has = r.ledger.has(id, "list_labels"), was = nameOf(r, id);
    if (has !== (l.found !== false) || (has && was.length && !was.includes(label(l.name, 80)))) throw invented(r, "a label");
    found[id] = { found: l.found !== false, name: label(l.name, 225) || null };
  }
  const results = {};
  for (const x of arr(r.output.results)) {
    const id = str(x?.label).trim();
    if (!gmailLabelOk(id)) throw misshapen(r, "The read run's answer named a label without Gmail's id");
    const messages = [];
    const query = spec.searches.find((s) => s.label === id)?.args.query ?? null, own = (i) => query !== null && i.query === query;
    for (const m of arr(x.messages)) {
      const mid = str(m?.id).trim(), thread = str(m?.thread).trim();
      if (!MESSAGE_ID.test(mid) || !MESSAGE_ID.test(thread)) throw misshapen(r, "The read run's answer had a message without Gmail's ids");
      if (!r.ledger.has(mid, "search_threads", own) || !r.ledger.has(thread, "search_threads", own)) throw invented(r, "a message");
      const labelIds = labelsOf(r, m, mid, "search_threads", own);
      messages.push({ id: mid, thread, minute: minuteOf(fieldOf(r, mid, "search_threads", own, "date", m.date)), labelIds });
    }
    // Cut short, or with a message left out: as Gmail's own answers say, whatever the run does.
    const calls = r.ledger.of("search_threads", own);
    results[id] = { error: str(x.error) ? errWord(x.error) : null, truncated: x.truncated === true || pagesLeft(calls),
      partial: !calls.some((c) => !c.isError) || leftOut(calls, messages, id), messages };
  }
  return { me, labels: found, results, usage: r.usage, calls: r.calls, toolErrors: r.errors };
}

// A one-time lookup the person allowed once, its first run: one page of one label's latest threads (search_threads,
// metadata only: ids, dates and labels; pageToken: where an earlier answer stopped), its run allowed only search_threads
// and get_message (opts.op "lookup"; the second run opens what Herdr picks with open()). label: { id, name, query }
// (gmailQuery). { me, messages: [{ id, thread, minute, labelIds }], next (Gmail's nextPageToken) , error, usage, calls }.
export async function recent(account, { label: l, pageSize, pageToken = null, expect = null }, opts = {}) {
  if (!gmailLabelOk(l?.id) || !str(l?.query)) throw new RunError("usage", "Not a label Gmail's search can name");
  const size = Math.max(1, Math.min(PAGE_SIZE, Number(pageSize) || 1));
  const spec = { op: "recent", identity: IDENTITY_CALL, search: { label: l.id, tool: "search_threads", args: { query: l.query, pageSize: size, view: "THREAD_VIEW_METADATA_ONLY", ...(pageToken ? { pageToken } : {}) } } };
  const schema = { type: "object", required: ["me", "messages"], properties: {
    me: ME,
    messages: { type: "array", items: { type: "object", required: ["id", "thread"], properties: { id: { type: "string" }, thread: { type: "string" }, date: { type: "string" }, labelIds: { type: "array", items: { type: "string" } } } } },
    nextPageToken: { type: "string" }, error: { type: "string" } } };
  const words = `${ME_WORDS} Then call search_threads once with exactly the search's arguments (one page; don't follow nextPageToken). ` +
    "As messages, give every message of every thread it returned: its id, its thread's id as thread, its date as given, and its labelIds. Copy its nextPageToken if it gave one. " +
    "If it couldn't be read, give Gmail's error in error. Never call get_message or anything else in this run.";
  const r = await readRun({ ...opts, account, service: "gmail", op: "lookup",
    task: { words, spec, rules: [ME_RULE, { tool: "search_threads", args: { query: l.query, view: spec.search.args.view, ...(pageToken ? { pageToken } : {}) }, loose: { pageSize: size } }] }, schema });
  const own = (i) => i.query === l.query && (i.pageToken || null) === (pageToken || null);
  const me = meOf(r, expect);
  const messages = [];
  for (const m of arr(r.output.messages)) {
    const mid = str(m?.id).trim(), thread = str(m?.thread).trim();
    if (!MESSAGE_ID.test(mid) || !MESSAGE_ID.test(thread)) throw misshapen(r, "The read run's answer had a message without Gmail's ids");
    if (messages.some((x) => x.id === mid)) continue;
    if (!r.ledger.has(mid, "search_threads", own) || !r.ledger.has(thread, "search_threads", own)) throw invented(r, "a message");
    messages.push({ id: mid, thread, minute: minuteOf(fieldOf(r, mid, "search_threads", own, "date", m.date)), labelIds: labelsOf(r, m, mid, "search_threads", own) });
  }
  // Its own search is the last one (the identity's asks for the same words when the label is Sent).
  const page = r.ledger.of("search_threads", own).slice(-1);
  if (!str(r.output.error) && leftOut(page, messages, l.id)) throw shortened(r, "a message");
  const said = str(r.output.nextPageToken), given = (page[0]?.isError ? "" : str(outer(page[0])?.nextPageToken)) || said, next = given && page.some((c) => c.text.includes(given)) ? given : "";
  return { me, messages, next: next && next.length <= 400 && /^[\x21-\x7e]+$/.test(next) ? next : null, error: str(r.output.error) ? errWord(r.output.error) : null, usage: r.usage, calls: r.calls };
}

// The new messages a watch found, each opened once in MINIMAL format: { me, messages: [{ id, found, error?, sender,
// senderName, subject, snippet, ms, labelIds }], usage, calls }. found false: Gmail has no such message any more
// (deleted, or gone to Trash); error: the get itself failed (asked again next check).
export async function open(account, { ids, expect = null }, { op = "watch", ...opts } = {}) {
  const asks = [...new Set(arr(ids).filter((x) => MESSAGE_ID.test(str(x))))].slice(0, OPEN_MAX);
  const spec = { op: "open", identity: IDENTITY_CALL, messages: asks.map((id) => ({ tool: "get_message", args: { messageId: id, messageFormat: "MINIMAL" } })) };
  const schema = { type: "object", required: ["me", "messages"], properties: { me: ME, messages: { type: "array", items: { type: "object", required: ["id"], properties: {
    id: { type: "string" }, found: { type: "boolean" }, error: { type: "string" }, sender: { type: "string" }, senderName: { type: "string" }, subject: { type: "string" },
    snippet: { type: "string" }, date: { type: "string" }, labelIds: { type: "array", items: { type: "string" } } } } } } };
  const words = `${ME_WORDS} Then call get_message once for each message in the task, with exactly its arguments (MINIMAL: no body, no attachment). ` +
    "List one answer per call: its id, found true, sender, senderName (the sender's display name from addressDisplayNames, if it has one), subject and snippet (each copied word for word, the first 300 characters), date as given, and labelIds. " +
    "When Gmail said it doesn't exist, set found to false; when the call failed otherwise, give its error. Call nothing else.";
  const r = await readRun({ ...opts, account, service: "gmail", op: op === "lookup" ? "lookup" : "watch",
    task: { words, spec, rules: [ME_RULE, { tool: "get_message", args: { messageId: (v) => asks.includes(v), messageFormat: "MINIMAL" } }] }, schema });
  const me = meOf(r, expect);
  const out = [];
  for (const m of arr(r.output.messages)) {
    const id = str(m?.id).trim();
    if (!asks.includes(id)) throw misshapen(r, "The read run's answer held a message it wasn't asked for");
    // Its own call's answer: what's listed under an id is what Gmail returned for it.
    const own = (i) => i.messageId === id, calls = r.ledger.of("get_message", own), returned = calls.some((c) => !c.isError && holds(c.text, id));
    if (!calls.length || (returned && m.found === false && !calls.some((c) => /not.?found|\b404\b|\b410\b/i.test(c.text)))) throw invented(r, "a message");
    if (m.found === false || (str(m.error) && errWord(m.error) === "not_found")) { out.push({ id, found: false }); continue; }
    if (str(m.error)) { out.push({ id, found: true, error: errWord(m.error) }); continue; }
    // The words are Gmail's own, whatever the run copied.
    const as = (key, copy) => fieldOf(r, id, "get_message", own, key, copy), t = Date.parse(str(as("date", m.date)));
    const from = addressIn(as("sender", "")), sender = GOOGLE_EMAIL.test(from) ? from : str(m.sender).trim().toLowerCase();
    if (!returned || (GOOGLE_EMAIL.test(sender) && !r.ledger.has(sender, "get_message", own, { fold: true }))) throw invented(r, "a message");
    // The sender's name too: one that isn't in that message's own answer is left out (its address stands).
    const name = str(m.senderName).trim(), named = name && calls.some((c) => !c.isError && holds(c.text, name));
    out.push({ id, found: true, sender: GOOGLE_EMAIL.test(sender) ? sender : label(m.sender, 120) || null, senderName: (named && label(name, 80)) || null,
      subject: str(as("subject", m.subject)).slice(0, 400), snippet: str(as("snippet", m.snippet)).slice(0, 600), ms: Number.isNaN(t) ? null : t,
      labelIds: labelsOf(r, m, id, "get_message", own) });
  }
  return { me, messages: out, usage: r.usage, calls: r.calls };
}
