// The assistant's two messages of the day in its chat, given by whoever runs the checks (alwaysrun.js deliver), marked under the
// lock before they're said, so there's one of each a day whichever window or the runner does it. No model writes them.
//
//   morning  at its time (assistfacts morningAt: the one set, else when its hours begin), or as soon after it as the Mac is awake
//            and it isn't paused: what needs you, what it did by itself since the last one, and what's new in Needs you. Those
//            rows are on the turn (inbox), never in its text, so no later prompt holds them (assistchat.js)
//   evening  as every always-on agent's, with the messages that made no task
// With nothing new either is one line, and raises no notice.
import { dayKey, summaryDue, summaryWhen, daySummary } from "./alwaysfacts.js";
import { isOpen, morningAt, rowsOf, askedLook, stateWords, agoWords, line, newsLine, newsOf, newLine } from "./assistfacts.js";
import { INBOX_FIRST } from "./assistchat.js";

const arr = (v) => (Array.isArray(v) ? v : []);
const NAMED = 5, SEEN_MAX = 300;
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const atTime = (t, now) => { const d = new Date(now); d.setHours(0, minutes(t), 0, 0); return d.getTime(); };

// The agent with the time its morning message comes today, which summaryWhen and the notices' hours go by.
export const withMorning = (a, now) => ({ ...a, summaries: { ...a.summaries, morning: morningAt(a, now) } });
// The message that's due: "morning", "evening" or null. After a long sleep only the evening one comes.
export function dayDue(a, st, who, now) {
  const evening = a.summaries?.evening ?? null, day = dayKey(now), t = morningAt(a, now);
  if (summaryDue({ ...a, summaries: { morning: null, evening } }, st, now)) return "evening";
  if (!who.by.morning || !t || st?.summaries?.morning === day || now < atTime(t, now) || (evening && now >= atTime(evening, now))) return null;
  // Made the assistant after that time today: its first one comes tomorrow.
  if ((who.since ?? 0) > atTime(t, now)) return null;
  return summaryWhen({ ...a, summaries: { morning: t } }, "morning", now) ? "morning" : null;
}

const when = (t, now) => {
  const hm = `${String(new Date(t).getHours()).padStart(2, "0")}:${String(new Date(t).getMinutes()).padStart(2, "0")}`, w = agoWords(t, now);
  return /^at /.test(w) ? hm : `${w} at ${hm}`;
};
const named = (l) => `${l.slice(0, NAMED).map((r) => `“${line(r.title, 120)}”`).join(", ")}${l.length > NAMED ? ` and ${l.length - NAMED} more` : ""}`;
const joined = (l) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l.at(-1)}` : l[0] ?? "");

// What it did by itself after since, from its tasks: never what a press or the chat asked for.
export function byItself(file, bodies, since) {
  const rows = Object.values(file.tasks).filter((r) => r.state !== "away"), after = (t) => Number(t ?? 0) > since;
  const own = (x) => x && !x.chat && !x.pressed && after(x.at);
  const looks = rows.filter((r) => after(bodies[r.id]?.look?.doneAt) && !askedLook(r));
  // A reply that says what was looked up is one thing with it.
  return { replies: rows.filter((r) => !looks.includes(r) && (own(bodies[r.id]?.reply) || own(bodies[r.id]?.reply?.newer))), looks,
    settled: rows.filter((r) => r.state === "done" && r.doneBy === "check" && after(r.doneAt)) };
}

// A row of Needs you, as told apart from another day's: one to try stays the same while its boxes are ticked.
const keyOf = (g, r) => `${g.key}|${r.url ?? r.target?.terminal ?? `${r.target?.ws ?? ""}${r.target?.name ?? ""}`}|${g.key === "review" ? "" : r.text}`.slice(0, 160);
// The rows of view (assistchat inboxView, whole) that weren't there last time, without the assistant's own tasks, nor the agents and
// the cards it started for them (tasks: its tasks), since the message names those itself: { view, keys }.
export function newRows(view, seen, a, tasks = []) {
  const runs = tasks.map((r) => r.run).filter(Boolean), agents = new Set(runs.map((r) => r.terminal).filter(Boolean)), cards = new Set(runs.filter((r) => r.card).map((r) => `ws-switcher.show/board/${r.card.ws}/${r.card.id}/reveal`));
  const mine = `ws-switcher.show/agent/${a.ws}/${a.id}`, its = (x) => x?.name === mine || String(x?.name ?? "").startsWith(`${mine}/`) || (x?.kind === "agent" && agents.has(x.terminal)) || cards.has(x?.name), had = new Set(arr(seen)), keys = [], groups = [];
  for (const g of view.groups) {
    const rows = g.rows.filter((r) => !its(r.target)), fresh = rows.filter((r) => !had.has(keyOf(g, r)));
    keys.push(...rows.map((r) => keyOf(g, r)));
    if (fresh.length) groups.push({ ...g, n: fresh.length, rows: fresh.slice(0, INBOX_FIRST) });
  }
  return { keys: keys.slice(0, SEEN_MAX), view: { at: view.at, n: groups.reduce((n, g) => n + g.n, 0), groups, notes: view.notes } };
}

// The tasks one of these messages may speak of or count: which workspaces it's about goes by them (alwaysphone.js aboutOf).
const toldOf = (file, since) => Object.values(file?.tasks ?? {}).filter((r) => isOpen(r) || (r.updated ?? 0) > since);

// { text, changed, label, inbox?, noted, told, inboxOf? }: noted is kept with the state's summaries for the next one.
// st: the state with its tasks as findings (for what couldn't be read); bodies: of the tasks changed since; inbox: Needs you whole, or
// null when it couldn't be read.
export function morningMessage(a, st, { file, bodies, who, inbox, now }) {
  const was = st.summaries ?? {}, since = Number(was.toldAt ?? who.since ?? 0), first = !was.toldAt, day = daySummary(a, st, "morning", now);
  const needs = rowsOf(file, { first: NAMED }).needs, did = byItself(file, bodies, since), n = needs.count, got = inbox ? newRows(inbox, was.inbox, a, Object.values(file.tasks)) : null;
  const some = (l, one, many) => (l.length ? [`${l.length === 1 ? one : many(l.length)} (${named(l)})`] : []);
  const things = [...some(did.replies, "wrote a reply", (k) => `wrote ${k} replies`), ...some(did.looks, "looked something up", (k) => `looked ${k} things up`), ...some(did.settled, "saw that one thing is settled", (k) => `saw that ${k} things are settled`)];
  const fresh = Object.values(file.tasks).some((r) => r.state === "needs" && (r.updated ?? 0) > since), noted = { toldAt: now, ...(got ? { inbox: got.keys } : {}) };
  const from = { told: toldOf(file, since), inboxOf: inbox?.about ?? [] }, missed = inbox ? "" : "Needs you couldn't be read just now.", label = "Morning message";
  if (!things.length && !fresh && !got?.view.n && !day.gap) {
    const text = [`Good morning. ${first ? "Nothing new" : `Nothing new since ${when(since, now)}`}. ${n ? `${n === 1 ? "One thing still needs" : `${n} things still need`} you.` : "Nothing needs you."}`, missed].filter(Boolean).join(" ");
    return { text, changed: false, label, noted, ...from };
  }
  const text = [`Good morning.${things.length ? ` Since ${when(since, now)} I ${joined(things)}.` : ""}`,
    n ? `${n === 1 ? "One thing needs" : `${n} things need`} you: ${needs.rows.map((r) => `“${line(r.title, 120)}”${r.run || r.why === "found" || r.replied ? ` (${stateWords(r).replace(/[.]$/, "").replace(/^./, (c) => c.toLowerCase())})` : ""}`).join(", ")}${n > needs.rows.length ? ` and ${n - needs.rows.length} more` : ""}.` : "No task needs you.",
    day.dueLine, ...day.cover, missed, got?.view.n ? newLine(got.view.n) : ""].filter(Boolean).join("\n");
  return { text, changed: true, label, noted, ...from, ...(got?.view.n ? { inbox: got.view } : {}) };
}
// The evening one: every agent's own, with the news. st, file as above.
export function eveningMessage(a, st, file, now) {
  const sum = daySummary(a, st, "evening", now), from = Number(st.summaries?.newsAt ?? 0), news = newsLine(file, from), since = Number(st.summaries?.lastAt ?? 0);
  const noted = { newsAt: now, morning: dayKey(now) }, told = { told: toldOf(file, since), news: newsOf(file, from) };
  if (sum.changed || news) return { ...sum, text: news ? `${sum.text}\n${news}` : sum.text, changed: true, noted, ...told };
  return { ...sum, text: `Evening summary, ${dayKey(now)}: nothing new${since ? ` since ${when(since, now)}` : ""}.`, noted, ...told };
}
