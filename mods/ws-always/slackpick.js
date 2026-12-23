// What Slack's picker on a connected account holds and says (main.js slackForm draws it): people and channels from one
// search, any mix of them, none of them needed for another. No gpui and nothing asked here, so node can test it.
//
// Picking a person picks your DM with them. Only Slack knows that DM's own id, which its messages' links need, so the pick
// waits while one short read run looks it up (connectors/cli.js talks: names and ids, never a message). All the waiting ones
// go in one run, one run at a time; what's picked already stays whatever comes back.
//
// Beside what every picker's form holds (connfacts.js): chans { "<conversation id>": name }, kinds { "<conversation id>":
// "dm" | "group" | "private" } (none for a plain channel), waits [{ ask: "<person id>", name, failed? }], looking (the look-up
// under way, its own ticket), dms { "<person id>": "<their DM's id>" } as found so far (kept with the read, so its people
// show as picked when it's opened again), who and handles (people of one name, below), link (a Slack link in the box, below),
// sure (the workspace's own address, once it's been looked up again: linkLook), said (the last look-up's words), everyone and
// people (whose messages count in the channels).
import { talkKind, talkWords, hasChannels, kindsOf, dmsOf, andWords } from "./alwaysfacts.js";
import { REGRANT, markPeople } from "./connfacts.js";

const arr = (v) => (Array.isArray(v) ? v : []);
const LOOKS_AT_ONCE = 10; // what one run looks up (connectors/slack.js TALKS_MAX)
export const PICKS_MAX = 200; // and what one read can hold (alwaysfacts.js)
const FULL = `${PICKS_MAX} conversations at most in one read. Add another read for more.`;
const TALK_ID = /^[CGD][A-Z0-9]{6,}$/;

const talk = (f) => ({ channels: f.chans, kinds: f.kinds });
const count = (f) => Object.keys(f.chans).length + arr(f.waits).length;
const theDms = (names) => `your ${names.length > 1 ? "DMs" : "DM"} with ${andWords(names)}`;
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const KINDS = { group: "Group DM", private: "Private channel", channel: "Channel" };

// A person's name, with what tells them apart where two found have the same one (connfacts markPeople), so a pick says which.
export const personName = (u) => `${u.displayName}${u.mark ? ` (${u.mark})` : ""}`;

// What a search found, people first: [{ id, person, name, more (what tells two of one name apart), kind }]. Made once per answer.
export function foundRows(f) {
  const d = f.browse?.data;
  if (!d) return [];
  return (d.rows ??= [...arr(d.users).map((u) => ({ id: u.id, person: u, name: u.displayName, more: u.mark ?? "", kind: "Your DM" })),
    ...arr(d.channels).map((c) => ({ id: c.id, person: null, name: c.kind === "private" ? `🔒 ${c.name}` : `#${c.name}`, more: "", kind: `${c.kind === "private" ? "Private channel" : "Channel"}${c.archived ? ", archived" : ""}`, channel: c }))]);
}
export const isOn = (f, x) => (x.person ? arr(f.waits).some((w) => w.ask === x.id) || Object.hasOwn(f.chans, f.dms?.[x.id] ?? "") : Object.hasOwn(f.chans, x.id));

function put(f, id, kind, name) {
  f.chans[id] = name;
  if (kind === "channel") delete f.kinds[id]; else f.kinds[id] = kind;
}
// A picked conversation, or a waiting one, taken out.
export function takeOut(f, key) {
  f.said = null;
  pickedPeople(f); // whose DM it is stays known, for a link to it later
  if (f.link?.state === "full") f.link.state = "new";
  f.waits = arr(f.waits).filter((w) => w.ask !== key);
  delete f.chans[key]; delete f.kinds[key];
}
// A row of what was found pressed: picked, or taken out again.
export function press(f, x) {
  f.said = null;
  if (isOn(f, x)) { takeOut(f, x.id); if (x.person && f.dms?.[x.id]) takeOut(f, f.dms[x.id]); return; }
  if (count(f) >= PICKS_MAX) { f.said = FULL; return; }
  if (!x.person) { put(f, x.id, x.channel.kind === "private" ? "private" : "channel", x.channel.name); return; }
  const known = f.dms?.[x.id];
  if (known) put(f, known, "dm", personName(x.person)); else f.waits = [...arr(f.waits), { ask: x.id, name: personName(x.person) }];
  met(f, x.person);
}
// The same for somebody whose messages count in the channels.
export function pressWho(f, x) {
  if (Object.hasOwn(f.people, x.id)) delete f.people[x.id]; else { f.people[x.id] = personName(x.person); met(f, x.person); }
}

// --- people of one name ---
// Two people can share a name: on one page of a search, on two, or picked from two searches. Each is told apart by their
// handle. The search's own run reads it for those on one page; what's still missing comes with the next look-up, by id alone.
// Until then, or when it can't be read, a title no other of them has or the end of their id does (connfacts markPeople).
//   who      { "<person id>": { id, displayName, title, name, mark } }: everybody picked here, as listed (name: the handle)
//   handles  { "<person id>": "avery" }: those read so far ("": asked for, and not there)
const USER_ID = /^[UW][A-Z0-9]{6,}$/, MARKED = /^(.+) \((@[^\s()]{1,80}|ID ending [A-Z0-9]{4})\)$/; // a name as a saved read has it
function met(f, { id, displayName, title, name, mark }) { (f.who ??= {})[id] = { id, displayName, title, name, mark }; tellApart(f); }
// Everybody picked, for their DM or for what they write in the channels.
function pickedPeople(f) {
  const out = new Map(), who = (f.who ??= {});
  const add = (id, name) => { const m = MARKED.exec(name); if (!out.has(id)) out.set(id, (who[id] ??= { id, displayName: m?.[1] ?? name, name: /^@(.*)/.exec(m?.[2])?.[1], mark: m?.[2] })); };
  for (const [id, dm] of Object.entries(f.dms ?? {})) if (Object.hasOwn(f.chans, dm)) add(id, f.chans[dm]);
  for (const w of arr(f.waits)) add(w.ask, w.name);
  for (const [id, name] of Object.entries(f.people ?? {})) add(id, name);
  return [...out.values()];
}
// Those of one name marked, with the handles known so far: [everybody listed or picked, the DMs picked (a DM that a link added
// has a name somebody typed and no person, so it's only looked at beside them)]. Each a Map by id; a mark: they share a name.
function sharing(f, picks) {
  const all = new Map(), known = new Set(Object.values(f.dms ?? {})), handle = (u, had) => had?.name || u.name || f.handles?.[u.id] || "";
  for (const u of [...arr(f.browse?.data?.users), ...picks]) all.set(u.id, { ...u, ...all.get(u.id), name: handle(u, all.get(u.id)) });
  const dms = [...picks.filter((p) => Object.hasOwn(f.chans, f.dms?.[p.id] ?? "")).map((p) => all.get(p.id)),
    ...Object.keys(f.chans).filter((id) => talkKind(talk(f), id) === "dm" && !known.has(id)).map((id) => ({ id, displayName: f.chans[id] }))];
  return [[...all.values()], dms].map((l) => new Map(markPeople(l).map((u) => [u.id, u])));
}
// The names in the list and among the picks, told apart. A pick that was told apart once stays so.
export function tellApart(f) {
  const d = f.browse?.data, picks = pickedPeople(f), [all, dms] = sharing(f, picks);
  if (d?.users) { d.users = d.users.map((u) => all.get(u.id)); d.rows = null; }
  for (const p of picks) {
    const u = all.get(p.id), dm = f.dms?.[p.id], wait = arr(f.waits).find((w) => w.ask === p.id);
    p.mark = u.mark ?? dms.get(p.id)?.mark ?? (p.mark && u.name ? `@${u.name}` : p.mark);
    if (Object.hasOwn(f.chans, dm ?? "")) f.chans[dm] = personName(p);
    if (wait) wait.name = personName(p);
    if (Object.hasOwn(f.people ?? {}, p.id)) f.people[p.id] = personName(p);
  }
}
// Whose handles are still to be read, each asked for once.
const noHandle = (f) => [...new Set(sharing(f, pickedPeople(f)).flatMap((l) => [...l.values()]).filter((u) => u.mark && !u.name && USER_ID.test(u.id) && !Object.hasOwn(f.handles ?? {}, u.id)).map((u) => u.id))].slice(0, LOOKS_AT_ONCE);

// --- a pasted link ---
// The box takes a link too, to a channel, a DM or a group DM, or to a message in one: the only way to a group DM, which
// Slack's search doesn't find. link { id, host, state, kind?, why?, own? } is the one in the box now (host: the workspace in its
// address; null when the link doesn't say, as a browser's app.slack.com one). Of several pasted at once, the first; the others
// follow (restOf). state:
//   new      just pasted: looked at after a short pause, or on Enter
//   look     in the next look-up, or the one under way: what it opens (names and ids, never a message)
//   name     it opens a DM or a group DM (kind), which has no name: what to call it is asked
//   other    it's from another workspace · gone: this account can't open it · none: it isn't one to a conversation
//   full     the read has as many as it can hold
//   refused  Slack doesn't let this account open it · failed: it couldn't be checked (why, when that's known)
const SLACK_LINK = /(?<![\w.-])(?:(?:https?:\/\/)?(?:[a-z0-9-]+\.)*slack\.com\/|slack:\/\/)\S*?(?=https?:\/\/|\s|$)/i;
// The two shapes a link to a conversation has: its id in the path (Copy link, a browser's address, a huddle), or after a ? (one
// that opens the app).
const TALK_LINK = /^(?:https?:\/\/)?([a-z0-9.-]+)\.slack\.com\/(?:archives|messages|(?:client|huddle)\/[TE][A-Z0-9]+)\/([CGD][A-Z0-9]{6,})(?![A-Za-z0-9])/;
const APP_LINK = /^(?:(?:https?:\/\/)?(?:([a-z0-9.-]+)\.)?slack\.com\/app_redirect|slack:\/\/channel)\?(?:\S*&)?(?:channel|id)=([CGD][A-Z0-9]{6,})(?![A-Za-z0-9])/;
export function linkIn(text) {
  const s = SLACK_LINK.exec(String(text ?? ""))?.[0].replace(/^(?:\w+:\/\/)?[^/?]*/, (x) => x.toLowerCase());
  if (!s) return null;
  const m = TALK_LINK.exec(s) ?? APP_LINK.exec(s), host = m?.[1];
  return { id: m?.[2] ?? null, host: !host || host === "app" || host.includes(".") ? null : host };
}
// What the box holds once its first link is in the list: the links pasted with it, or nothing.
export function restOf(text) {
  const m = SLACK_LINK.exec(text), rest = m ? text.slice(m.index + m[0].length).trim() : "";
  return SLACK_LINK.test(rest) ? rest : "";
}
// The box says something else now. The link that's in it already stays as it stands.
export function linkTyped(f, text) {
  const l = linkIn(text);
  if (!l) f.link = null; else if (!f.link || f.link.id !== l.id || f.link.host !== l.host) f.link = { ...l, state: "new" };
}
// A new link judged: at once when Slack needn't be asked, else in the next look-up. origin: the account's workspace address,
// when it's known. A workspace can change its address, so before a first link is called another's, that look-up reads the
// account's own again (own). next: it follows another link pasted with it, so what was said of that look-up stays.
export function linkLook(f, origin, next = false) {
  const l = f.link, sure = f.sure?.connection === f.connection ? f.sure.origin : null;
  if (l?.state !== "new") return;
  if (!next) f.said = null;
  if (!l.id) l.state = "none"; else if (Object.hasOwn(f.chans, l.id)) hadIt(f); else if (count(f) >= PICKS_MAX) l.state = "full"; else if (elsewhere(l, sure)) l.state = "other";
  else Object.assign(l, { state: "look", own: elsewhere(l, origin) });
}
const elsewhere = (l, origin) => Boolean(l.host && origin && origin !== `https://${l.host}.slack.com`);
const hadIt = (f) => { say(f, `${talkWords(talk(f), f.link.id)} is in the list already.`); f.link = null; };
// Said beside what's said already: whatever the person does next clears it (press, takeOut, linkLook, Try again).
const say = (f, ...words) => { f.said = [...new Set([f.said, ...words].filter(Boolean))].join(" ") || null; };
// Whose DM this is, when a look-up found it for somebody picked here (null: nobody known).
const dmOf = (f, id) => { const u = f.who?.[Object.keys(f.dms ?? {}).find((x) => f.dms[x] === id)]; return u ? personName(u) : null; };
function takeLink(f, answer) {
  const l = f.link, of = (x) => (answer?.ok ? arr(x).find((y) => y?.ask === l.id) : null), x = of(answer?.talks);
  // Looked for and not found: the address that's known may be an old one, so the link is judged as if none were.
  if (answer?.ok && answer.own) l.own = false;
  if (elsewhere(l, answer?.ok && !l.own ? answer.origin : null)) { l.state = "other"; return; }
  if (!x || x.id !== l.id) { const why = of(answer?.missing)?.why; l.state = why === "not_found" ? "gone" : why === "no_permission" ? "refused" : "failed"; l.why = answer?.ok ? null : saidWhy(answer); return; }
  const name = x.kind === "channel" ? x.name || l.id : x.kind === "dm" ? dmOf(f, l.id) : null;
  if (Object.hasOwn(f.chans, l.id)) hadIt(f); else if (count(f) >= PICKS_MAX) l.state = "full"; else if (name) { put(f, l.id, x.kind, name); f.link = null; } else { l.state = "name"; l.kind = x.kind; }
}
const saidWhy = (answer) => String(answer?.error || "Slack couldn't be asked").replace(/[.\s]+$/, "");
// What to call a linked DM or group DM: why it can't be added under this name (null: it can), and adding it.
const called = (name) => String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 80).trim();
export function nameWhy(f, name) {
  const n = called(name), same = Object.keys(f.chans).find((id) => talkKind(talk(f), id) === f.link?.kind && f.chans[id].toLowerCase() === n.toLowerCase());
  return !n ? "Type a name first." : count(f) >= PICKS_MAX ? FULL : same ? `${talkWords(talk(f), same)} is in the list already. Give this one another name.` : null;
}
export function linkAdd(f, name) {
  if (f.link?.state !== "name" || nameWhy(f, name)) return false;
  put(f, f.link.id, f.link.kind, called(name)); f.link = null; f.said = null;
  return true;
}
// What the form says under a link: { text, tone, again?, regrant? }. account: its name in the workspace; me: who it is there;
// origin: its workspace's address, when it's known (without it, a link that opens nothing may be another workspace's).
export function linkSays(f, account, me, origin = f.origin) {
  const l = f.link;
  switch (l?.state) {
    case "name": return { text: l.kind === "dm" ? `That's a DM in ${account}. Who is it with?` : `That's a group DM in ${account}. What should it be called here?`, tone: "muted" };
    case "other": return { text: `That link is from another Slack workspace (${l.host}.slack.com). Paste one copied in ${account}.`, tone: "working" };
    case "full": return { text: FULL, tone: "working" };
    case "gone": return { text: `Slack can't open that conversation for ${account}: it's gone, ${l.host && (!origin || l.own) ? `${me} isn't in it, or it's from another Slack workspace (${l.host}.slack.com).` : `or ${me} isn't in it.`}${l.host ? "" : " This link doesn't say which workspace it's from. Slack's own Copy link gives one that does."}`, tone: "working" };
    case "none": return { text: "That link doesn't go to a conversation. Paste one to a channel, a DM or a group DM, or to a message in one.", tone: "working" };
    case "refused": return { text: `Slack doesn't let this account open that conversation. ${REGRANT.slack}, then try again.`, tone: "working", again: true, regrant: true };
    case "failed": return { text: `${l.why ?? "Slack couldn't check that link"}. What you picked stays.`, tone: "working", again: true };
    default: return { text: "Checking the link. About 10 seconds. It reads what the conversation is, never its messages.", tone: "muted" };
  }
}

// The next look-up's ticket ({ connection, asks, link, handles, own: the workspace's own address too }), or null when one is
// under way or nothing waits. again: what failed as well (Try again).
export function lookTicket(f, { again = false } = {}) {
  if (!f?.connection || f.looking) return null;
  if (again) {
    f.said = null;
    f.waits = arr(f.waits).map(({ failed, ...w }) => w);
    f.handles = Object.fromEntries(Object.entries(f.handles ?? {}).filter(([, h]) => h));
    if (["refused", "failed"].includes(f.link?.state)) f.link.state = "look";
  }
  const link = f.link?.state === "look" ? f.link : null, handles = noHandle(f);
  const asks = [...(link ? [link.id] : []), ...arr(f.waits).filter((w) => !w.failed).map((w) => w.ask)].slice(0, LOOKS_AT_ONCE);
  return asks.length || handles.length ? (f.looking = { connection: f.connection, asks, link, handles, own: Boolean(link?.own) }) : null;
}
// Its answer (cli.js talks, or { ok: false, error } when none came) into the form: each DM found is picked under its own id,
// a person Slack says you have no DM with isn't, and what couldn't be checked stays picked, waiting for Try again. A DM that's
// there already, from a link, gets their name. One taken out meanwhile stays out. What a link opens is added, or its name asked for, while that link is still the one in the box. An
// answer for an account no longer picked is dropped (connfacts pickAccount forgets the ticket). Whether it was taken.
export function takeLook(f, t, answer) {
  if (!f || !t || f.looking !== t) return false;
  f.looking = null;
  if (answer?.ok && answer.origin) f.origin = answer.origin;
  if (answer?.ok && t.own && answer.own) f.sure = { connection: t.connection, origin: f.origin };
  for (const id of t.handles) (f.handles ??= {})[id] = String((answer?.ok && answer.handles?.[id]) || "");
  if (t.handles.length) tellApart(f);
  const mine = arr(f.waits).filter((w) => t.asks.includes(w.ask)), by = { twice: [], named: [], not_found: [], no_permission: [], failed: [] };
  for (const w of mine) {
    const of = (l) => arr(l).find((y) => y?.ask === w.ask), x = answer?.ok ? of(answer.talks) : null;
    if (x?.kind === "dm" && TALK_ID.test(String(x.id ?? ""))) {
      (f.dms ??= {})[w.ask] = x.id;
      const had = Object.hasOwn(f.chans, x.id) ? f.chans[x.id] : null;
      if (had === w.name) by.twice.push(had); else if (had != null) by.named.push(`The DM called “${had}” is your DM with ${w.name}, so that's its name now.`);
      put(f, x.id, "dm", w.name);
      continue;
    }
    const why = answer?.ok ? of(answer.missing)?.why : "failed";
    (by[why] ?? by.failed).push(w.name);
    w.failed = why !== "not_found";
  }
  f.waits = arr(f.waits).filter((w) => !mine.includes(w) || w.failed);
  const none = by.not_found, failed = answer?.ok ? `Slack couldn't check ${theDms(by.failed)}` : saidWhy(answer);
  say(f, none.length ? `You have no DM with ${none.length > 1 ? `${none.slice(0, -1).join(", ")} or ${none.at(-1)}` : none[0]} in Slack, so there is nothing to read.` : "",
    by.no_permission.length ? `Slack doesn't let this account open ${theDms(by.no_permission)}. ${REGRANT.slack}, then try again.` : "",
    by.failed.length ? `${failed}. What you picked stays.` : "",
    by.twice.length ? `${capital(theDms(by.twice))} ${by.twice.length > 1 ? "were" : "was"} picked already.` : "", ...by.named);
  if (t.link && f.link === t.link) takeLink(f, answer);
  return true;
}
// What the form says about its look-ups: the last one's words, and whether a pick still waits for one that works (Try again
// is there as long as it does, whatever else was pressed since): { text, again }, or null.
export function saidNow(f) {
  const waiting = arr(f.waits).filter((w) => w.failed).map((w) => w.name);
  return !f.said && !waiting.length ? null : { text: f.said || `${capital(theDms(waiting))} ${waiting.length > 1 ? "aren't" : "isn't"} checked yet.`, again: waiting.length > 0 && !f.looking };
}

// What it will read, as the form lists it: DMs (the waiting ones too), group DMs, then channels: [{ key, name, kind, state }].
export function pickedRows(f) {
  const m = talk(f), ids = Object.keys(f.chans), of = (...k) => ids.filter((id) => k.includes(talkKind(m, id)));
  const row = (id) => { const k = talkKind(m, id); return { key: id, name: k === "group" ? f.chans[id] : talkWords(m, id), kind: KINDS[k] ?? "", state: null }; };
  return [...of("dm").map(row), ...arr(f.waits).map((w) => ({ key: w.ask, name: `DM with ${w.name}`, kind: w.failed ? "Not checked yet" : "Checking…", state: w.failed ? "failed" : "checking" })),
    ...of("group").map(row), ...of("channel", "private").map(row)];
}
// Whose messages count is asked for channels only.
export const asksWho = (f) => hasChannels(talk(f));
// Why Add is off, in the words beside it (null: it can be pressed). origin: the workspace's address, when it's known: what it
// finds links there.
export function whyNot(f, origin = f.origin) {
  if (!f.connection) return "Pick a Slack account first.";
  if (["new", "look"].includes(f.link?.state)) return "Checking the link…";
  if (f.link?.state === "name" && count(f)) return `Add the ${f.link.kind === "dm" ? "DM" : "group DM"} from the link first, or empty the box.`;
  if (["refused", "failed"].includes(f.link?.state)) return "Try the link again, or empty the box.";
  const w = arr(f.waits), failed = w.filter((x) => x.failed).map((x) => x.name), rest = w.filter((x) => !x.failed).map((x) => x.name);
  if (rest.length) return `Checking ${theDms(rest)}…`;
  if (failed.length) return `Try again, or take ${theDms(failed)} out.`;
  if (!Object.keys(f.chans).length) return "Pick at least one person or channel first.";
  if (asksWho(f) && !f.everyone && !Object.keys(f.people).length) return "Add a person whose messages count, or pick Everyone.";
  if (!origin) return "The account's Slack address isn't known yet. Search for a channel, or for your own name, so Slack shows it.";
  return null;
}
// What's picked, as the read keeps it.
export function picked(f) {
  const kinds = kindsOf(f.kinds, f.chans), dms = dmsOf(f.dms, f.chans);
  return { channels: { ...f.chans }, ...(kinds ? { kinds } : {}), ...(dms ? { dms } : {}), people: asksWho(f) && !f.everyone ? { ...f.people } : {} };
}
