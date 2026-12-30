// When a phone rings, and for what. Pure: no clock (`now` is given, in ms), no file, nothing sent. The order for each change:
//
//   mark()  what waits -> which of it is new since last time. Its marks are written down before anything is sent, or a
//           worker that starts anew gives the same question another `v`, and the phone rings twice.
//   plan()  what one phone is sent now: a ring, a state (silent), or nothing.
//   sent()  only once Google took it. A plan that wasn't sent changes nothing, so the next one rings for the same.
//
// An item is { key, kind, what, is, ws, place, name, since, to, turn, sign, count?, ask?, qs?, anew?, title?, rests?, with?, ends? }. Its `k` says whose alert it is,
// its `v` which question, round or failure. A phone rings once for each pair. qs: a spec's questions, each as a hash: it's new
// when one is among them that wasn't there before, never for one that was answered. null: they can't be read. anew: when a Not now
// on it ended because it changed: it's new if it was marked before that. rests: it doesn't begin to ring now, and stands only on a phone
// where it rang (an agent's hours are over). with: the keys of an agent's own question that is the same thing as this task's: a phone
// that gets that one, which can be answered, doesn't get this one. ends: which turn of its agent a task's result came with (endOf): a phone
// that gets the task's doesn't get that agent's being done with the same turn.
//
//   Mark   { v, is, sign, turn, since, seen, gone, kind?, w?, n?, qs?, answered?, unseen?, ends? }: seen: when this v began. gone: when it was
//          first missed, or null. w: whose it is, as a hash. n: its count. qs: the questions it had. unseen: it was missed at the first look
//          after a time in which nobody looked, so nobody knows since when. sign: the last one that could be read. answered: a phone answered it, so the next one is new, also the same words. ends: as the item had it when this v began; later its agent may be further.
//   Phone  what alertbook.js keeps. Written here: { c, last, rung: { k: v }, hush: { k: v }, rings: [ms], manyAt, stateDue,
//          stood, burst: { n, at }, later? }. later: turned on while it wasn't known what waits: true, or the workspaces (as w) whose specs
//          weren't read. What's found there first counts as rung, too. hush: counts as rung, but the phone never rang for it. stood: a hash of what was last
//          sent. burst: how many states may go at once, and since when that holds.
import { short } from "./alertseal.js";

const MINUTE = 60000;
export const BACK = 2 * MINUTE;     // back within this: it's the same
// A run that failed stays the same one however late it's back: while the background runner is off, an older list is read, and
// all it says of old failures would ring again. The bell keeps a failure for seven days. The same for what an always-on agent found:
// its file says by its sign what is another one, and one that couldn't be read for a while isn't.
const RAN = 8 * 24 * 60 * MINUTE;
const ASKED = 50;                   // how many of a spec's questions a mark remembers
export const isLasting = (kind) => kind === "runs" || kind === "agents";
const backFor = (kind) => (isLasting(kind) ? RAN : BACK);
// Whether a phone gets this kind. One that never said a word of "agents" is an older app, which couldn't show it.
export const gets = (phone, kind) => (kind === "agents" ? phone.kinds?.agents === true : phone.kinds?.[kind] !== false);
// A turn of an agent that ended: its item's key, and the engine's count.
export const endOf = (key, turn) => `${short(key, 11)} ${turn}`;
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

// Whose a mark is (its w), never as the workspace's own name or id: alerts.json says neither of what waits.
export const whose = (ws) => short(fold(ws), 8);

function isNew(m, item, turn, now, blind) {
  if (!m || m.is !== item.is) return true;
  if (m.gone !== null && now - m.gone > backFor(item.kind)) return true;
  if (item.qs && m.qs && item.qs.some((q) => !m.qs.includes(q))) return true;
  if (item.anew != null && item.anew > m.seen) return true;
  if (item.sign != null && m.sign !== null && String(item.sign) !== m.sign) return true;
  if (m.answered && (m.gone !== null || m.since !== (item.since ?? null))) return true;
  return !sameTurn(m, item.sign, turn, now, blind || m.unseen === true);
}

// marks: { k: Mark } from last time. answered: the keys of what a phone answered since then. blind: whether there was a time
// since then in which nobody looked. unread: the workspaces whose specs and decisions can't be read now, which isn't "gone".
// Answers { marks, items, held }: the new marks, the items with their k and v, and what stands in the unread ones, for plan().
export function mark(marks, items, now, answered = new Set(), blind = false, unread = []) {
  const dark = new Set(unread.map(whose)), held = [];
  const next = {}, out = [], said = new Set([...answered].map((key) => short(key, 11)));
  for (const item of items) {
    const k = short(item.key, 11);
    if (next[k]) continue; // two under one key would take each other's place for ever, and ring each time
    const old = marks[k], turn = item.turn ?? 0, sign = item.sign == null ? null : String(item.sign), since = item.since ?? null;
    const m = old && { ...old, ...(said.has(k) ? { answered: true } : {}) };
    if (isNew(m, item, turn, now, blind)) {
      const seen = Math.max(now, (old?.seen ?? 0) + 1); // the counter: never the same for one key, also when the clock went back
      next[k] = { v: short(JSON.stringify([item.key, item.is, sign, turn, seen]), 8), is: item.is, sign, turn, since, seen, gone: null, ...(item.ends && { ends: item.ends }) };
    } else { const { unseen: _was, ...rest } = m; next[k] = { ...rest, sign: sign ?? m.sign, turn, since, gone: null }; }
    if (item.kind === "specs" || isLasting(item.kind)) Object.assign(next[k], { kind: item.kind, w: whose(item.ws), ...(item.count && { n: item.count }) });
    if (item.qs !== undefined) {
      const had = m?.qs ?? [], qs = item.qs && item.qs.slice(0, ASKED);
      next[k].qs = qs ? [...had.filter((q) => !qs.includes(q)), ...qs].slice(-ASKED) : m?.qs ?? null;
    }
    const { ends: _now, ...its } = item;
    out.push({ ...its, k, v: next[k].v, ...(next[k].ends && { ends: next[k].ends }) });
  }
  for (const [k, old] of Object.entries(marks)) {
    if (next[k]) continue;
    if (old.kind === "specs" && dark.has(old.w)) {
      next[k] = old;
      if (old.gone === null) held.push({ k, v: old.v, kind: old.kind, w: old.w, ...(old.n && { count: old.n }) });
      continue;
    }
    const gone = Math.min(old.gone ?? now, now); // later than now: the clock went back, and its two minutes begin again
    if (now - gone <= backFor(old.kind)) next[k] = { ...old, gone, ...(blind ? { unseen: true } : {}), ...(said.has(k) ? { answered: true } : {}) };
  }
  return { marks: next, items: out, held };
}

// What a phone keeps of things whose mark is gone goes, too. To be called after mark(), for each phone.
export function tidy(phone, marks) {
  const kept = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([k, v]) => marks[k]?.v === v));
  return { ...phone, rung: kept(phone.rung), hush: kept(phone.hush) };
}

// The number of the next message, whatever is in it: the phone drops one that isn't above the last.
export const nextC = (phone, now) => Math.max(now, (phone.c ?? 0) + 1);

const within = (at, now, ms) => at != null && at <= now && now - at < ms; // a time to come is from before the clock went back
// With the words' own q and which asking it is, or how many questions: words that came late, other ones, or a number that's another one now, are told
// too. Not to a phone that gets none of them (bare).
const standsAs = (list, bare) => list.length ? short(JSON.stringify(list.map((x) => [x.k, x.v, x.ring, bare === true ? null : x.ask ? [x.ask.q, x.ask.s] : x.count ?? null]).sort((a, b) => (a[0] < b[0] ? -1 : 1))), 16) : "";

// How many states may go now, and when there's one more.
function room(burst, now) {
  if (!burst) return { n: BURST, at: now };
  if (burst.at > now) return { n: Math.max(1, burst.n), at: now };
  const more = Math.floor((now - burst.at) / EACH), n = Math.min(BURST, burst.n + more);
  return { n, at: n === BURST ? now : burst.at + more * EACH };
}

// away: true once the Mac is locked or untouched for long enough. Answers { send: "ring" | "state" | null, c, list, n, many,
// rungs, again, also, rest }. held: what mark() said of it. also: the keys of those that stand on this phone. They
// don't ring now, and nothing counts as changed because of them (rest: the same for sent()). list: the items with `ring`, whole,
// those that ring first, then the newest. rungs: { k: v } of what begins to ring with it. again: the time (ms, as `now`) to plan once more though nothing has changed, once this one was sent.
export function plan(phone, items, { now, away, held: dark = [] }) {
  const none = { send: null, c: null, list: [], n: 0, many: false, rungs: {}, again: null, also: [], rest: [] };
  if (!phone.fid || !phone.key || phone.may !== true) return none;
  const off = new Set((phone.off ?? []).map(fold)), rung = phone.rung ?? {}, hush = phone.hush ?? {};
  const its = items.filter((x) => !off.has(fold(x.ws)) && gets(phone, x.kind) && (!x.rests || rung[x.k] === x.v));
  const asked = new Set(its.filter((x) => x.kind === "asks" && x.is === "asks").map((x) => x.key)), told = new Set(its.map((x) => x.ends).filter(Boolean));
  const mine = its.filter((x) => !x.with?.some((key) => asked.has(key)) && !(x.kind === "done" && told.has(endOf(x.key, x.turn))));
  const offs = new Set([...off].map(whose)), kept = dark.filter((x) => !offs.has(x.w) && gets(phone, x.kind));

  const fresh = phone.quiet && away !== true ? [] : mine.filter((x) => rung[x.k] !== x.v);
  const held = fresh.length > 0 && within(phone.manyAt, now, MINUTE);
  const ring = fresh.length > 0 && !held;
  const many = ring && (phone.rings ?? []).filter((at) => within(at, now, MINUTE)).length + fresh.length > FEW;
  const rungs = ring ? Object.fromEntries(fresh.map((x) => [x.k, x.v])) : {};

  const rang = (x) => rung[x.k] === x.v && hush[x.k] !== x.v;
  const list = mine.map((x) => ({ ...x, ring: rungs[x.k] === x.v || rang(x) }))
    .sort((a, b) => b.ring - a.ring || (b.since ?? 0) - (a.since ?? 0) || (a.k < b.k ? -1 : 1));
  // More than nine minutes ahead: the clock went back, and nobody knows how long ago the ring was.
  const due = phone.stateDue ?? null, isDue = due !== null && (due <= now || due > now + AFTER);
  const rest = kept.map((x) => ({ k: x.k, v: x.v, ring: rang(x), count: x.count }));
  const wanted = !ring && (isDue || standsAs([...list, ...rest], phone.bare) !== (phone.stood ?? ""));
  const { n: left, at } = room(phone.burst, now), state = wanted && left > 0;

  const times = [];
  if (held) times.push(phone.manyAt + MINUTE);
  if (ring) times.push(now + AFTER);
  else if (wanted && !state) times.push(at + EACH);
  else if (!state && due !== null) times.push(due);
  return { send: ring ? "ring" : state ? "state" : null, c: ring || state ? nextC(phone, now) : null, list, n: list.length, many, rungs, again: times.length ? Math.min(...times) : null, also: rest.map((x) => x.k), rest };
}

// Google took it: the phone afterwards.
export function sent(phone, plan, now) {
  if (!plan.send) return phone;
  const ring = plan.send === "ring", states = room(phone.burst, now);
  return {
    ...phone, c: Math.max(plan.c, phone.c ?? 0), last: now, stood: standsAs([...plan.list, ...(plan.rest ?? [])], phone.bare),
    rung: { ...phone.rung, ...plan.rungs },
    rings: [...(phone.rings ?? []).filter((at) => within(at, now, MINUTE)), ...Object.keys(plan.rungs).map(() => now)],
    manyAt: plan.many ? now : phone.manyAt ?? null,
    stateDue: ring ? now + AFTER : null,
    burst: ring ? phone.burst ?? null : { n: Math.max(0, states.n - 1), at: states.at },
  };
}

// These count as rung, and the phone never rang for them.
export function counted(phone, items) {
  const all = Object.fromEntries(items.filter((x) => phone.rung?.[x.k] !== x.v).map((x) => [x.k, x.v]));
  return { ...phone, rung: { ...phone.rung, ...all }, hush: { ...phone.hush, ...all } };
}

// A task's question and its agent's own are one thing: rang one of them on this phone, the other has rung, too. So when the agent's is put
// away on the Mac, the task's stands without a ring, and the agent's that's found only after the task's (its tab wasn't known yet) as
// well: the task was changed since it began to ask, else it's the next question. The same for a task's result and its agent's being done
// with that turn, by their marks: the task's is kept for days, so also when it was dealt with before the agent counted as done. After mark(), for each phone.
export function joined(phone, items, marks) {
  const rung = { ...phone.rung }, hush = { ...phone.hush }, by = new Map(items.map((x) => [x.key, x]));
  const counts = (to, from) => { rung[to.k] = to.v; if (hush[from.k] === from.v) hush[to.k] = to.v; };
  for (const x of items) for (const key of x.with ?? []) {
    const k = short(key, 11), its = marks[k]?.is === "asks" ? { k, v: marks[k].v } : null, there = by.get(key);
    if (its && rung[k] === its.v && rung[x.k] !== x.v) counts(x, its);
    else if (its && there && rung[k] === undefined && rung[x.k] === x.v && (x.since ?? 0) >= (there.since ?? Infinity)) counts(its, x);
  }
  for (const [k, m] of Object.entries(marks)) {
    const at = m.ends?.split(" ")[0], d = marks[at];
    if (d?.is !== "done" || `${at} ${d.sign}` !== m.ends) continue;
    const its = { k, v: m.v }, done = { k: at, v: d.v };
    if (rung[k] === m.v && rung[at] !== d.v) counts(done, its);
    else if (rung[at] === d.v && rung[k] !== m.v) counts(its, done);
  }
  return { ...phone, rung, hush };
}

// Alerts were just turned on, on a phone in somebody's hand: what waits counts as rung, and never rings there. With its new
// key the phone counts anew, too.
export function rungAll(phone, items) {
  const all = Object.fromEntries(items.map((x) => [x.k, x.v]));
  return { ...phone, c: 0, rung: all, hush: { ...all }, rings: [], manyAt: null, stateDue: null, stood: "" };
}
