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
// show as picked when it's opened again), said (the last look-up's words), everyone and people (whose messages count in the
// channels).
import { talkKind, talkWords, hasChannels, kindsOf, dmsOf, andWords } from "./alwaysfacts.js";
import { REGRANT } from "./connfacts.js";

const arr = (v) => (Array.isArray(v) ? v : []);
const LOOKS_AT_ONCE = 10; // what one run looks up (connectors/slack.js TALKS_MAX)
export const PICKS_MAX = 200; // and what one read can hold (alwaysfacts.js)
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
  f.waits = arr(f.waits).filter((w) => w.ask !== key);
  delete f.chans[key]; delete f.kinds[key];
}
// A row of what was found pressed: picked, or taken out again. Returns whether a DM is left to look up.
export function press(f, x) {
  f.said = null;
  if (isOn(f, x)) { takeOut(f, x.id); if (x.person && f.dms?.[x.id]) takeOut(f, f.dms[x.id]); return false; }
  if (count(f) >= PICKS_MAX) { f.said = `${PICKS_MAX} conversations at most in one read. Add another read for more.`; return false; }
  if (!x.person) { put(f, x.id, x.channel.kind === "private" ? "private" : "channel", x.channel.name); return false; }
  const known = f.dms?.[x.id];
  if (known) { put(f, known, "dm", personName(x.person)); return false; }
  f.waits = [...arr(f.waits), { ask: x.id, name: personName(x.person) }];
  return true;
}

// The next look-up's ticket ({ connection, asks }), or null when one is under way or nothing waits. again: the ones that
// failed as well (Try again).
export function lookTicket(f, { again = false } = {}) {
  if (!f?.connection || f.looking) return null;
  if (again) { f.waits = arr(f.waits).map(({ failed, ...w }) => w); f.said = null; }
  const asks = arr(f.waits).filter((w) => !w.failed).slice(0, LOOKS_AT_ONCE).map((w) => w.ask);
  return asks.length ? (f.looking = { connection: f.connection, asks }) : null;
}
// Its answer (cli.js talks, or { ok: false, error } when none came) into the form: each DM found is picked under its own id,
// a person Slack says you have no DM with isn't, and what couldn't be checked stays picked, waiting for Try again. One taken
// out meanwhile stays out, and an answer for an account no longer picked is dropped (connfacts pickAccount forgets the
// ticket). Whether it was taken.
export function takeLook(f, t, answer) {
  if (!f || !t || f.looking !== t) return false;
  f.looking = null;
  const mine = arr(f.waits).filter((w) => t.asks.includes(w.ask)), by = { twice: [], not_found: [], no_permission: [], failed: [] };
  for (const w of mine) {
    const of = (l) => arr(l).find((y) => y?.ask === w.ask), x = answer?.ok ? of(answer.talks) : null;
    if (x?.kind === "dm" && TALK_ID.test(String(x.id ?? ""))) {
      (f.dms ??= {})[w.ask] = x.id;
      if (Object.hasOwn(f.chans, x.id)) by.twice.push(w.name); else put(f, x.id, "dm", w.name);
      continue;
    }
    const why = answer?.ok ? of(answer.missing)?.why : "failed";
    (by[why] ?? by.failed).push(w.name);
    w.failed = why !== "not_found";
  }
  f.waits = arr(f.waits).filter((w) => !mine.includes(w) || w.failed);
  const none = by.not_found, failed = answer?.ok ? `Slack couldn't check ${theDms(by.failed)}` : String(answer?.error || "Slack couldn't be asked").replace(/[.\s]+$/, "");
  f.said = [none.length ? `You have no DM with ${none.length > 1 ? `${none.slice(0, -1).join(", ")} or ${none.at(-1)}` : none[0]} in Slack, so there is nothing to read.` : "",
    by.no_permission.length ? `Slack doesn't let this account open ${theDms(by.no_permission)}. ${REGRANT.slack}, then try again.` : "",
    by.failed.length ? `${failed}. What you picked stays.` : "",
    by.twice.length ? `${capital(theDms(by.twice))} ${by.twice.length > 1 ? "were" : "was"} picked already.` : ""].filter(Boolean).join(" ") || null;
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
// Why Add is off, in the words beside it (null: it can be pressed).
export function whyNot(f) {
  if (!f.connection) return "Pick a Slack account first.";
  const w = arr(f.waits), failed = w.filter((x) => x.failed).map((x) => x.name), rest = w.filter((x) => !x.failed).map((x) => x.name);
  if (rest.length) return `Checking ${theDms(rest)}…`;
  if (failed.length) return `Try again, or take ${theDms(failed)} out.`;
  if (!Object.keys(f.chans).length) return "Pick at least one person or channel first.";
  if (asksWho(f) && !f.everyone && !Object.keys(f.people).length) return "Add a person whose messages count, or pick Everyone.";
  return null;
}
// What's picked, as the read keeps it.
export function picked(f) {
  const kinds = kindsOf(f.kinds, f.chans), dms = dmsOf(f.dms, f.chans);
  return { channels: { ...f.chans }, ...(kinds ? { kinds } : {}), ...(dms ? { dms } : {}), people: asksWho(f) && !f.everyone ? { ...f.people } : {} };
}
