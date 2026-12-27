// When a phone rings, and for what. Pure: no clock (`now` is given, in ms), no file, nothing sent. The order for each change:
//
//   mark()  what waits -> which of it is new since last time. Its marks are written down before anything is sent, or a
//           worker that starts anew gives the same question another `v`, and the phone rings twice.
//   plan()  what one phone is sent now: a ring, a state (silent), or nothing.
//   sent()  only once Google took it. A plan that wasn't sent changes nothing, so the next one rings for the same.
//
// An item is { key, kind, what, is, ws, place, name, since, to, turn, sign, count?, ask? }. Its `k` says whose alert it is, its
// `v` which question, round or failure. A phone rings once for each pair.
//
//   Mark   { v, is, sign, turn, since, seen, gone, answered?, unseen? }: seen: when this v began. gone: when it was first missed,
//          or null. unseen: it was missed at the first look after a time in which nobody looked, so nobody knows since when.
//          sign: the last one that could be read. answered: a phone answered it, so the next one is new, also the same words.
//   Phone  what alertbook.js keeps. Written here: { c, last, rung: { k: v }, hush: { k: v }, rings: [ms], manyAt, stateDue,
//          stood, burst: { n, at } }. hush: counts as rung, but the phone never rang for it. stood: a hash of what was last
//          sent. burst: how many states may go at once, and since when that holds.
import { short } from "./alertseal.js";

const MINUTE = 60000;
export const BACK = 2 * MINUTE;     // back within this: it's the same
const FLICKER = 10000;              // gone for less than this: nobody ended a turn and began another one in it
const FEW = 3;                      // more than these within a minute ring as one, with their number
const AFTER = 9 * MINUTE;           // a ring lives for ten minutes at Google, so a state follows before that
const BURST = 20, EACH = 3 * MINUTE; // Google passes on so many states at once, then one in this time
const fold = (id) => String(id).normalize("NFC").toLowerCase();

// The engine counts a turn each time an agent stops working, also when it stops at a question. So one that goes back and forth
// between working and its question is one further each time, and only one that ended in between is two further or more.
// While it flickers, several of these may pass between two looks. One further after a longer while is also what a second
// question looks like, once the first was answered on the Mac: it's the same only when both could be read and say the same.
// blind: nobody looked for a while, so how long it was away isn't known, and only the turns say something.
const sameTurn = (m, sign, turn, now, blind) => (!blind && (m.gone === null || now - m.gone < FLICKER)) || turn === m.turn
  || (turn === m.turn + 1 && sign != null && String(sign) === m.sign);

function isNew(m, item, turn, now, blind) {
  if (!m || m.is !== item.is) return true;
  if (m.gone !== null && now - m.gone > BACK) return true;
  if (item.sign != null && m.sign !== null && String(item.sign) !== m.sign) return true;
  if (m.answered && (m.gone !== null || m.since !== (item.since ?? null))) return true;
  return !sameTurn(m, item.sign, turn, now, blind || m.unseen === true);
}

// marks: { k: Mark } from last time. answered: the keys of what a phone answered since then. blind: whether there was a time
// since then in which nobody looked.
// Answers { marks, items }: the new marks, and the items with their k and v.
export function mark(marks, items, now, answered = new Set(), blind = false) {
  const next = {}, out = [], said = new Set([...answered].map((key) => short(key, 11)));
  for (const item of items) {
    const k = short(item.key, 11);
    if (next[k]) continue; // two under one key would take each other's place for ever, and ring each time
    const old = marks[k], turn = item.turn ?? 0, sign = item.sign == null ? null : String(item.sign), since = item.since ?? null;
    const m = old && { ...old, ...(said.has(k) ? { answered: true } : {}) };
    if (isNew(m, item, turn, now, blind)) {
      const seen = Math.max(now, (old?.seen ?? 0) + 1); // the counter: never the same for one key, also when the clock went back
      next[k] = { v: short(JSON.stringify([item.key, item.is, sign, turn, seen]), 8), is: item.is, sign, turn, since, seen, gone: null };
    } else { const { unseen: _was, ...rest } = m; next[k] = { ...rest, sign: sign ?? m.sign, turn, since, gone: null }; }
    out.push({ ...item, k, v: next[k].v });
  }
  for (const [k, old] of Object.entries(marks)) {
    if (next[k]) continue;
    const gone = Math.min(old.gone ?? now, now); // later than now: the clock went back, and its two minutes begin again
    if (now - gone <= BACK) next[k] = { ...old, gone, ...(blind ? { unseen: true } : {}), ...(said.has(k) ? { answered: true } : {}) };
  }
  return { marks: next, items: out };
}

// What a phone keeps of things whose mark is gone goes, too. To be called after mark(), for each phone.
export function tidy(phone, marks) {
  const kept = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([k, v]) => marks[k]?.v === v));
  return { ...phone, rung: kept(phone.rung), hush: kept(phone.hush) };
}

// The number of the next message, whatever is in it: the phone drops one that isn't above the last.
export const nextC = (phone, now) => Math.max(now, (phone.c ?? 0) + 1);

const within = (at, now, ms) => at != null && at <= now && now - at < ms; // a time to come is from before the clock went back
// With the words' own q: words that came late, or other ones, are told too. Not to a phone that gets none (bare).
const standsAs = (list, bare) => list.length ? short(JSON.stringify(list.map((x) => [x.k, x.v, x.ring, bare === true ? null : x.ask?.q ?? null]).sort((a, b) => (a[0] < b[0] ? -1 : 1))), 16) : "";

// How many states may go now, and when there's one more.
function room(burst, now) {
  if (!burst) return { n: BURST, at: now };
  if (burst.at > now) return { n: Math.max(1, burst.n), at: now };
  const more = Math.floor((now - burst.at) / EACH), n = Math.min(BURST, burst.n + more);
  return { n, at: n === BURST ? now : burst.at + more * EACH };
}

// away: true once the Mac is locked or untouched for long enough. Answers { send: "ring" | "state" | null, c, list, n, many,
// rungs, again }. list: the items with `ring`, whole, those that ring first, then the newest. rungs: { k: v } of what begins
// to ring with it. again: the time (ms, as `now`) to plan once more though nothing has changed, once this one was sent.
export function plan(phone, items, { now, away }) {
  const none = { send: null, c: null, list: [], n: 0, many: false, rungs: {}, again: null };
  if (!phone.fid || !phone.key || phone.may !== true) return none;
  const off = new Set((phone.off ?? []).map(fold)), rung = phone.rung ?? {}, hush = phone.hush ?? {};
  const mine = items.filter((x) => !off.has(fold(x.ws)) && phone.kinds?.[x.kind] !== false);

  const fresh = phone.quiet && away !== true ? [] : mine.filter((x) => rung[x.k] !== x.v);
  const held = fresh.length > 0 && within(phone.manyAt, now, MINUTE);
  const ring = fresh.length > 0 && !held;
  const many = ring && (phone.rings ?? []).filter((at) => within(at, now, MINUTE)).length + fresh.length > FEW;
  const rungs = ring ? Object.fromEntries(fresh.map((x) => [x.k, x.v])) : {};

  const list = mine.map((x) => ({ ...x, ring: rungs[x.k] === x.v || (rung[x.k] === x.v && hush[x.k] !== x.v) }))
    .sort((a, b) => b.ring - a.ring || (b.since ?? 0) - (a.since ?? 0) || (a.k < b.k ? -1 : 1));
  // More than nine minutes ahead: the clock went back, and nobody knows how long ago the ring was.
  const due = phone.stateDue ?? null, isDue = due !== null && (due <= now || due > now + AFTER);
  const wanted = !ring && (isDue || standsAs(list, phone.bare) !== (phone.stood ?? ""));
  const { n: left, at } = room(phone.burst, now), state = wanted && left > 0;

  const times = [];
  if (held) times.push(phone.manyAt + MINUTE);
  if (ring) times.push(now + AFTER);
  else if (wanted && !state) times.push(at + EACH);
  else if (!state && due !== null) times.push(due);
  return { send: ring ? "ring" : state ? "state" : null, c: ring || state ? nextC(phone, now) : null, list, n: list.length, many, rungs, again: times.length ? Math.min(...times) : null };
}

// Google took it: the phone afterwards.
export function sent(phone, plan, now) {
  if (!plan.send) return phone;
  const ring = plan.send === "ring", states = room(phone.burst, now);
  return {
    ...phone, c: Math.max(plan.c, phone.c ?? 0), last: now, stood: standsAs(plan.list, phone.bare),
    rung: { ...phone.rung, ...plan.rungs },
    rings: [...(phone.rings ?? []).filter((at) => within(at, now, MINUTE)), ...Object.keys(plan.rungs).map(() => now)],
    manyAt: plan.many ? now : phone.manyAt ?? null,
    stateDue: ring ? now + AFTER : null,
    burst: ring ? phone.burst ?? null : { n: Math.max(0, states.n - 1), at: states.at },
  };
}

// Alerts were just turned on, on a phone in somebody's hand: what waits counts as rung, and never rings there. With its new
// key the phone counts anew, too.
export function rungAll(phone, items) {
  const all = Object.fromEntries(items.map((x) => [x.k, x.v]));
  return { ...phone, c: 0, rung: all, hush: { ...all }, rings: [], manyAt: null, stateDue: null, stood: "" };
}
