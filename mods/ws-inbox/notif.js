// Notifications: the rules of the bell in the tab bar and its list. No imports, so `node` can
// test it. Copied, the same, in ws-switcher (which keeps the log and the badge) and
// ws-notifications (the list); scripts/sync-from-home.sh refuses copies that differ.
//
// What the list holds, newest first in two groups:
//   Needs you (pinned until it's resolved; a click goes there and leaves it): an agent waiting
//     on you (sub-agents too), an automation run waiting in its terminal, a check or a script nobody
//     allowed, a check that failed or a run that didn't start, a shell run that failed or a run that
//     timed out (while it's the automation's newest), a run missed while Herdr was closed, a card's
//     pull request failing, with changes asked for or conflicting while no agent works on it, and a run
//     held because its account needs a sign-in ("needs_auth", while it's the automation's newest; its
//     Open Accounts button opens Settings > Accounts: `button`).
//   Updates (unread until clicked, Mark all read or 7 days; then dimmed until Clear read): an
//     agent that used a Vault secret (quiet: logged here, never a toast; usageEvent), an agent that finished, an automation run that finished (not "nothing to do"; as the run's
//     `notify` level allows: a shell run only with results or all, none of any with none), a card's pull
//     request ready to merge, merged or closed, and a few things only the system says (a machine
//     needs a login, the background runner didn't start, Settings fell back), every error toast,
//     whole, a review that says a change Goes against a decision (Specs; in the blocked colour, while
//     it's still the latest answer for that decision and pull request: ws-switcher's tellfacts.js and
//     notiflog.js put it in the log and take it out), a spec criterion a review says differs and a line a
//     spec quotes gone from its document (Specs; in the warn colour, never the red dot, while it's still
//     so), and every toast that carries an undo (an Antigravity wipe's Put it back: undoOf), with its
//     button until the thing is put back, then "Put back “…”" (store.restored). A run that needs a look (failed, timed out, its check failed or isn't allowed, missed,
//     didn't start, or "no outcome": asked for its Outcome line and ended without one) is drawn in
//     the blocked colour wherever it is.
// Everything else (working or idle agents, runs still going, quiet or skipped checks, drafts,
// running checks, plain confirmations) stays out. Live things (agents, runs, pull requests'
// state) come from what Herdr and the runners publish; the rest is a log of events kept in
// ~/.herdr/notifications.json with what was read or dismissed.

export const NOTIF_FILE = ".herdr/notifications.json";
export const MAX_EVENTS = 50;
export const EXPIRE_MS = 7 * 86400e3;
export const ACT_KEY = "workspaces.notifications.act";
export const PUSH_KEY = "workspaces.notifications.push";
export const STORE_KEY = "workspaces.notifications.store";
export const QUIET_KEY = "workspaces.quiet"; // the quiet helpers' rows (quietfacts.js quietRows), read by notiflog.js
export const BADGE_KEY = "workspaces.notifications.badge";
// What an undo became, by its key (ws-agents writes it: { [key]: { state, why, title, at } }, state
// "running" | "waiting" | "done" | "failed"), and whether ws-agents is there to take a press ({ at },
// every 5 s; missing or older than 15 s: away).
export const RESTORES_KEY = "workspaces.agents.restores";
export const AGENTS_ALIVE_KEY = "workspaces.agents.alive";
// The same event said again within this long (a background runner's note shown as a toast too)
// is one event.
export const SAME_MS = 10 * 60e3;

// The spaces list's avatar colors, so a workspace mark matches (the MARK table every mod that
// draws a workspace mark has).
export const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
export const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

const own = (o, k) => o != null && typeof o === "object" && Object.hasOwn(o, k);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

// --- the log: { read: { id: when }, dismissed: { id or dedupe key: when }, restored: { undo key: when },
// events: [...] } ---

export const emptyStore = () => ({ read: {}, dismissed: {}, events: [] });
// The closes a phone made that were taken into this log ({ key: when }, takeCloses), so one that's forgotten
// since isn't taken again. Kept only once there is one, as `usage`.
const withHeard = (store, heard) => (heard && Object.keys(heard).length ? { ...store, heard } : store);
// `restored` only once there is a mark in it, as `usage`.
const withRestored = (store, restored) => (restored && Object.keys(restored).length ? { ...store, restored } : store);

// How far ~/.herdr/vault/usage.jsonl has been read: { at, keys } (the newest line's time, and the lines
// of that same millisecond already taken), or null before the first read.
function usageCursor(c) {
  return c && typeof c === "object" && typeof c.at === "number" && isFinite(c.at)
    ? { at: c.at, keys: (Array.isArray(c.keys) ? c.keys : []).filter((k) => typeof k === "string").slice(-50) } : null;
}
const withUsage = (store, usage) => (usage ? { ...store, usage } : store);
// Specs' gone quotes, by key, with when each was first seen gone ({ key: at }; tellfacts.js syncQuoteEvents),
// so a restart doesn't announce one again. Kept only once there is one, as `usage`.
function quoteMarks(q) {
  const out = {};
  for (const [k, v] of Object.entries(obj(q))) if (typeof k === "string" && k.startsWith("specq:") && typeof v === "number" && isFinite(v)) out[k] = v;
  return out;
}
const withQuotes = (store, quotes) => (quotes && Object.keys(quotes).length ? { ...store, quotes } : store);

// The file's text as a store; anything unreadable is an empty one.
export function parseStore(text) {
  let raw = null;
  try { raw = JSON.parse(String(text ?? "")); } catch { return emptyStore(); }
  const s = obj(raw);
  const times = (m) => Object.fromEntries(Object.entries(obj(m)).filter(([, v]) => typeof v === "number" && isFinite(v)));
  const events = (Array.isArray(s.events) ? s.events : []).filter((e) => e && typeof e === "object" && typeof e.id === "string" && typeof e.at === "number");
  return withHeard(withQuotes(withUsage(withRestored({ read: times(s.read), dismissed: times(s.dismissed), events }, times(s.restored)), usageCursor(s.usage)), quoteMarks(s.quotes)), times(s.heard));
}

// Older than 7 days goes (marks and events); at most MAX_EVENTS events, the newest.
export function pruneStore(store, now) {
  const s = store ?? emptyStore();
  const keep = (m) => Object.fromEntries(Object.entries(obj(m)).filter(([, at]) => now - at < EXPIRE_MS));
  const events = (s.events ?? []).filter((e) => now - e.at < EXPIRE_MS).sort((a, b) => b.at - a.at).slice(0, MAX_EVENTS);
  return withHeard(withQuotes(withUsage(withRestored({ read: keep(s.read), dismissed: keep(s.dismissed), events }, keep(s.restored)), usageCursor(s.usage)), quoteMarks(s.quotes)), keep(s.heard));
}

export const markRead = (store, id, now) => ({ ...store, read: { ...store.read, [id]: now } });
export function markAllRead(store, ids, now) {
  const read = { ...store.read };
  for (const id of ids ?? []) read[id] = now;
  return { ...store, read };
}
// Gone from the list: an event leaves the log; a live update (a finished run) is kept out by id.
export function dismissItem(store, id, now) {
  const ev = (store.events ?? []).find((e) => e.id === id);
  const dismissed = { ...store.dismissed, [id]: now, ...(ev?.dedupeKey ? { [ev.dedupeKey]: now } : {}) };
  return { ...store, dismissed, events: (store.events ?? []).filter((e) => e.id !== id) };
}
// The terminal whose question a key is closed for: an agent's or a helper's, or the one of a run that needs
// you. undefined: a key with no question to move past (a failed run is a row of its own); null: its run is gone.
function askerOf(key, runs) {
  const agent = /^(?:agent|sub):([^:]+):/.exec(key);
  if (agent) return agent[1];
  const run = /^run:([^:]+):needs$/.exec(key);
  if (!run) return undefined;
  const terminal = (runs ?? []).find((r) => r?.id === run[1])?.terminal;
  return terminal ? String(terminal) : null;
}
// Whether what c closed is still what's asked. now: the terminal as the core says it: since, when its status
// last changed (null when it isn't said), and turn, its finished turns. By the time where it's known: the very
// one the close was pressed on. Else by the turns. When neither can tell, the question shows.
export function stillAsked(c, now) {
  if (typeof now.since === "number") return typeof c.since === "number" ? now.since === c.since : now.since <= c.at;
  return typeof c.turn === "number" && now.turn === c.turn;
}
// What a phone closed (putawayfacts.js closes()), in this log: each close that still stands as if it was pressed
// in the bell at that time, so the same rows are gone and forgetEpisodes forgets them by the same rules (not by
// the tab's last change: another agent in it changes that too). One
// that's asked anew since isn't taken, and the mark of one that was taken goes. terminal(address): { since,
// turn }, or null when it isn't listed; runs: the automations' runs. The same store when nothing's different.
export function takeCloses(store, closes, { terminal, runs = [] }) {
  let s = store;
  for (const [key, c] of Object.entries(obj(closes))) {
    const taken = obj(s.heard)[key] >= c.at;
    // Forgotten since, or pressed in the bell since: the log's own affair.
    if (taken && obj(s.dismissed)[key] !== c.at) continue;
    const id = askerOf(key, runs), now = id ? terminal(id) : null;
    if (id !== undefined && !now) continue;
    const stands = id === undefined || stillAsked(c, now);
    if (!taken && stands) s = { ...dismissItem(s, key, Math.max(c.at, s.dismissed?.[key] ?? 0)), heard: { ...s.heard, [key]: c.at } };
    else if (taken && !stands) {
      const { [key]: _closed, ...dismissed } = s.dismissed, { [key]: _read, ...read } = obj(s.read);
      s = { ...s, dismissed, read };
    }
  }
  return s;
}
// Clear read: each of these (the read updates shown) dismissed.
export function clearRead(store, ids, now) {
  let s = store;
  for (const id of ids ?? []) s = dismissItem(s, id, now);
  return s;
}

// An event into the log, unless the same one (dedupe key) happened, was logged or was dismissed
// within SAME_MS (a background runner's note is logged, then shown as a toast that comes back here:
// its time is the note's, maybe hours old, so when it was logged counts too). An older one of the
// same key goes: the newer one is the news (unread again).
export function appendEvent(store, ev, now) {
  if (!ev || typeof ev.id !== "string") return store;
  const key = ev.dedupeKey ?? ev.id;
  const at = typeof ev.at === "number" ? ev.at : now;
  const near = (t) => typeof t === "number" && (Math.abs(at - t) < SAME_MS || Math.abs(now - t) < SAME_MS);
  if ((store.events ?? []).some((e) => e.id === ev.id || ((e.dedupeKey ?? e.id) === key && (near(e.at) || near(e.seenAt))))) return store;
  if (own(store.dismissed, key) && near(store.dismissed[key])) return store;
  const events = [{ ...ev, at, seenAt: now, dedupeKey: key }, ...(store.events ?? []).filter((e) => (e.dedupeKey ?? e.id) !== key)];
  return pruneStore({ ...store, events }, now);
}

// Two copies of the log (this one and the file's, written by another window meanwhile) as one: every
// mark (the later time), every event once (one the other copy logged too, a toast both windows showed:
// the same key within SAME_MS, as appendEvent() keeps it).
export function mergeStore(a, b) {
  const x = a ?? emptyStore(), y = b ?? emptyStore();
  const marks = (m, n) => { const out = { ...obj(m) }; for (const [k, v] of Object.entries(obj(n))) out[k] = Math.max(out[k] ?? 0, v); return out; };
  const dismissed = marks(x.dismissed, y.dismissed);
  const events = [...(x.events ?? [])];
  const same = (z, e) => z.id === e.id || ((z.dedupeKey ?? z.id) === (e.dedupeKey ?? e.id) && Math.abs((z.at ?? 0) - (e.at ?? 0)) < SAME_MS);
  for (const e of y.events ?? []) if (!events.some((z) => same(z, e))) events.push(e);
  // The usage cursor that has read further.
  const ux = usageCursor(x.usage), uy = usageCursor(y.usage);
  const usage = !ux ? uy : !uy ? ux : uy.at > ux.at ? uy : ux;
  // The gone quotes as this copy knows them (it read the specs last); the other's when this one has none.
  const quotes = own(x, "quotes") ? quoteMarks(x.quotes) : quoteMarks(y.quotes);
  return withHeard(withQuotes(withUsage(withRestored({ read: marks(x.read, y.read), dismissed, events: events.filter((e) => !own(dismissed, e.id)).sort((p, q) => q.at - p.at) }, marks(x.restored, y.restored)), usage), quotes), marks(x.heard, y.heard));
}

// --- Vault's usage notes: a secret used, as usage.jsonl says (CONTRACT: the CLI and the broker append) ---

export const USAGE_MERGE_MS = 10 * 60e3; // one secret, one agent, one target within this: one entry, counted
export const USAGE_BACK_MS = 86400e3;    // a read after a long gap (Herdr closed) goes back at most this far
export const USAGE_KEEP = 20;            // usage entries the log keeps
const clip = (v, n = 80) => { const t = String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const usageKey = (e) => `${e.at}|${e.scope ?? ""}|${e.name}|${e.agent ?? ""}|${e.terminal ?? ""}|${e.via ?? ""}|${e.target ?? ""}`;

// The usage lines (parsed: vaultfacts.js parseUsage) not taken yet, and where reading has got to.
// The first read (no cursor) takes none: what was there before isn't news. Never older than
// USAGE_BACK_MS. { fresh: [event], cursor }.
export function newUsage(events, cursor, now) {
  const list = (events ?? []).filter((e) => e && typeof e.at === "number" && typeof e.name === "string");
  const c = usageCursor(cursor);
  const newest = list.reduce((m, e) => Math.max(m, e.at), c?.at ?? -Infinity);
  const top = (at) => list.filter((e) => e.at === at).map(usageKey);
  if (!c) return { fresh: [], cursor: { at: isFinite(newest) ? newest : now, keys: isFinite(newest) ? top(newest) : [] } };
  const seen = new Set(c.keys);
  const fresh = list.filter((e) => (e.at > c.at || (e.at === c.at && !seen.has(usageKey(e)))) && e.at >= now - USAGE_BACK_MS).sort((a, b) => a.at - b.at);
  if (!fresh.length) return { fresh, cursor: c };
  const at = Math.max(c.at, newest);
  return { fresh, cursor: { at, keys: at === c.at ? [...c.keys, ...top(at).filter((k) => !seen.has(k))] : top(at) } };
}

// A use as a Bell entry, or null: note is what vaultfacts.js usageNote(event, level) gave (null: the
// notify level doesn't tell about it). Quiet: an Update the log keeps, never a toast. Only the
// secret's name, who used it and the host or command's name: never a value, a path or a header.
export function usageEvent(e, note) {
  if (!note || !e || typeof e.name !== "string" || typeof e.at !== "number") return null;
  const who = clip(e.agent, 40) || "Something";
  const name = clip(e.name, 64);
  const how = e.via === "run" ? `ran ${clip(e.target) || "a command"}` : `HTTP to ${clip(e.target) || "a host"}`;
  // A refused try (ok: false: refused, expired, denied, failed) is an entry of its own, never one use more.
  const key = `vault:${e.scope ?? ""}/${name}:${clip(e.agent, 40)}:${clip(e.terminal, 20)}:${e.via ?? ""}:${clip(e.target)}${e.ok === false ? ":refused" : ""}`;
  // A refused try says why, in usageNote's words (its body's first part; the workspace shows apart).
  const why = e.ok === false ? clip(String(note.body ?? "").split(" · ")[0], 100) : "";
  const detail = !why ? how : e.target && why.includes(clip(e.target)) ? why : `${why} · ${how}`;
  return {
    id: `ev:${key}@${e.at}`, dedupeKey: key, at: e.at, kind: "vault", quiet: true, count: 1,
    tone: e.ok === false ? "warn" : "dim", title: e.ok === false ? `${who} tried to use ${name}` : `${who} used ${name}`,
    how: detail, detail, ws: typeof e.ws === "string" && e.ws ? e.ws : null, place: "Secrets",
    target: { kind: "vault", ws: typeof e.ws === "string" && e.ws ? e.ws : null },
  };
}

// A usage entry into the log: the same secret, agent and target as an entry from within
// USAGE_MERGE_MS before is that entry, counted up (its id, so read stays read: it's quiet), else a new
// one. One dismissed within that time takes it too.
export function appendUsage(store, ev, now) {
  if (!ev || typeof ev.id !== "string") return store;
  const s = store ?? emptyStore();
  const key = ev.dedupeKey;
  const near = (t) => typeof t === "number" && ev.at - t < USAGE_MERGE_MS && ev.at - t >= -USAGE_MERGE_MS;
  if (own(s.dismissed, key) && near(s.dismissed[key])) return { ...s, dismissed: { ...s.dismissed, [key]: Math.max(s.dismissed[key], ev.at) } };
  const old = (s.events ?? []).find((e) => e.kind === "vault" && e.dedupeKey === key && near(e.lastAt ?? e.at));
  if (old) {
    const count = (old.count ?? 1) + 1;
    const merged = { ...old, count, lastAt: Math.max(old.lastAt ?? old.at, ev.at), detail: `${old.how ?? ev.how} · ${count} times` };
    return { ...s, events: (s.events ?? []).map((e) => (e === old ? merged : e)) };
  }
  // At most USAGE_KEEP of them, the newest, so they never push the log's other events out.
  let n = 0;
  const events = [{ ...ev, seenAt: now, lastAt: ev.at }, ...(s.events ?? [])].filter((e) => e.kind !== "vault" || ++n <= USAGE_KEEP);
  return pruneStore({ ...s, events }, now);
}

// A row is read or dismissed for that one time: once what it's about is over, its marks go, so the
// next time is news (a row again), never kept out for a week by an old dismissal. Only on a sign that
// it's over, never because something isn't listed (a restart lists nothing for a moment):
//   agent:<address>:<tab>:done       the agent seen working or idle again
//   agent:<address>:<tab>:blocked    the agent seen working, idle or done (it stopped needing you), or
//                                    its tab changed after the mark (it may have worked and stopped
//                                    again between two looks; after a restart Herdr doesn't know when
//                                    a tab changed, and the mark stays). Not a phone's close, which says
//                                    which question it was (takeCloses)
//   sub:<address>:blocked|error      the helper seen in another state
//   run:<id>:needs                   the run closed, or its agent seen working, idle or done (not stuck)
//   run:<id>:asked                   the run closed, or its agent seen working (it was answered)
//   prn:<file>:<label>:<number>      the card's pull request seen with another status (not while
//                                    GitHub can't be read: then it has none)
// A failed, timed-out or no-outcome run's row, and a failed check's, is run:<id>, and every run has an
// id of its own: dismissing one never hides the next. (Ids are stable across a restart, when Herdr
// forgets when a tab last changed.) agents: agents(); terminals: terminals(); runs:
// workspaces.automation.runs; prs: workspaces.prs; spaces: spaces() (each tab's changed_at). Returns
// the store, the same one if nothing went.
const OVER = new Set(["working", "idle", "done"]);
export function forgetEpisodes(store, agents, { terminals = [], runs = [], prs = null, spaces = [] } = {}) {
  const again = new Set();
  const changed = new Map();
  for (const sp of spaces ?? []) for (const c of sp?.tabs ?? []) if (c && typeof c.changed_at === "number") changed.set(c.id, c.changed_at);
  // A blocked mark (read or dismissed) made before its tab last changed.
  const stale = [];
  for (const a of agents ?? []) {
    if (a.status === "working" || a.status === "idle") again.add(`agent:${a.address}:${a.tab}:done`);
    if (OVER.has(a.status)) again.add(`agent:${a.address}:${a.tab}:blocked`);
    else if (changed.has(a.tab)) stale.push([`agent:${a.address}:${a.tab}:blocked`, changed.get(a.tab)]);
  }
  const s0 = store ?? emptyStore();
  for (const [k, at] of stale) {
    // A phone's close that was taken (heard) says which question it was: takeCloses ends it when that one is
    // gone, and whatever else happens in its tab (another agent there) is nothing to it.
    if (own(obj(s0.heard), k) && s0.dismissed?.[k] === s0.heard[k]) continue;
    for (const m of [s0.read, s0.dismissed]) if (own(obj(m), k) && m[k] < at) again.add(k);
  }
  for (const k of terminals ?? []) {
    if (!k || k.state !== "live" || !k.parent || !(OVER.has(k.status) || k.status === "blocked" || k.status === "error")) continue;
    if (k.status !== "blocked") again.add(`sub:${k.address}:blocked`);
    if (k.status !== "error") again.add(`sub:${k.address}:error`);
  }
  for (const r of runs ?? []) {
    if (!r || typeof r !== "object" || r.status !== "started") continue;
    const ag = r.terminal ? (agents ?? []).find((x) => x.address === r.terminal && (!r.tab || x.tab === r.tab)) : null;
    if (r.closed || (!r.stuck && OVER.has(ag?.status))) again.add(`run:${r.id}:needs`);
    if (r.closed || ag?.status === "working") again.add(`run:${r.id}:asked`);
  }
  // A pull request's marks other than the one it needs now (none: it's fine now).
  const prNow = [];
  if (prs && typeof prs === "object") {
    for (const [file, e] of Object.entries(prs)) {
      if (!e || typeof e.label !== "string" || !e.label) continue;
      prNow.push([`prn:${file}:`, own(NEEDS_PR, e.label) ? `prn:${file}:${e.label}:${e.number ?? ""}` : null]);
    }
  }
  const over = (k) => again.has(k) || (k.startsWith("prn:") && prNow.some(([pre, cur]) => k.startsWith(pre) && k !== cur));
  const drop = (m) => { const out = { ...obj(m) }; let n = 0; for (const k of Object.keys(out)) if (over(k)) { delete out[k]; n++; } return [out, n]; };
  const [read, a] = drop(store.read), [dismissed, b] = drop(store.dismissed);
  return a || b ? { ...store, read, dismissed } : store;
}

// --- which toasts are worth keeping ---

const trimDot = (s) => String(s ?? "").trim().replace(/\.$/, "");
const LOGIN = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/;
// The board card a toast's action opens: "ws-switcher.show/board/<workspace>/<card>".
const CARD_ACTION = /^ws-switcher\.show\/board\/([A-Za-z0-9][A-Za-z0-9._-]*)(?:\/([A-Za-z0-9][A-Za-z0-9._-]*))?$/;

// A notify() payload ({ title, body, level, action, at }, from ws-toast or a background runner's
// note) as an event for the log, or null when it isn't one: what live state already shows (agents,
// automation runs, pull requests that need someone are drawn from what's published), and noise.
// A notification's undo, checked: { label, name, key, command, ws, place, done, opens } or null. name
// is the mod command a press runs (ws-agents.restore/<backup folder>), key what its outcome is filed
// under (RESTORES_KEY), command the same thing to paste (the bell's fallback, never on the toast), done
// the words once it's put back ("In Antigravity and History again."), opens what a click on the
// put-back row runs ({ name, args }: History at that conversation, ws-switcher.history-at/…).
export function undoOf(u) {
  const o = obj(u);
  const str = (v, n) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
  const name = str(o.name, 200), key = str(o.key, 200);
  if (!name || !key) return null;
  const opensName = str(obj(o.opens).name, 300);
  const opens = opensName ? { name: opensName, args: obj(obj(o.opens).args) } : null;
  return { label: str(o.label, 40) ?? "Put it back", name, key, command: str(o.command, 1000), ws: str(o.ws, 100), place: str(o.place, 100), done: str(o.done, 200), opens };
}

// What a press shows, from the outcome filed under its key (ws-agents: { state: "running" | "done" |
// "failed", why, again, title, at }) and the press made here (pressedAt, or null):
//   "done"   put back by this press or another (why null): the toast closes, the row says "Put back"
//   "busy"   running, or pressed and nothing back yet, for up to PRESS_WAIT_MS ("Putting back…")
//   "note"   failed and it can be pressed again (again: true, "Close Antigravity first."): why, button
//   "said"   failed for good, or done before ("Already put back"): why, no button
//   "ready"  the button
// An outcome older than this press is the last press's, not this one's.
export const PRESS_WAIT_MS = 15000;
export function undoState(entry, pressedAt, now) {
  const e = entry && typeof entry === "object" ? entry : null;
  const fresh = e && (pressedAt == null || (e.at ?? 0) >= pressedAt);
  const why = fresh && e.why ? String(e.why) : null;
  if (fresh && e.state === "done") return why ? { state: "said", why } : { state: "done", why: null };
  if (fresh && e.state === "running") return { state: "busy", why: null };
  if (pressedAt != null && !fresh && now - pressedAt < PRESS_WAIT_MS) return { state: "busy", why: null };
  if (fresh && e.state === "failed") return e.again ? { state: "note", why: why ?? "Press it again." } : { state: "said", why: why ?? "It can't be put back." };
  return { state: "ready", why: null };
}

// The log's "put back" marks: an undo event whose key the outcome says is done gets one (when it was
// done), so the row still says "Put back" once Herdr restarts and the shared outcome is gone.
export function markRestored(store, restores, now) {
  const s = store ?? emptyStore();
  const r = obj(restores), restored = { ...obj(s.restored) };
  let changed = false;
  for (const ev of s.events ?? []) {
    const key = ev?.kind === "undo" ? ev.undo?.key : null;
    if (!key || own(restored, key) || obj(r[key]).state !== "done") continue;
    restored[key] = typeof r[key].at === "number" ? r[key].at : now;
    changed = true;
  }
  return changed ? { ...s, restored } : s;
}

export function classifyToast(toast) {
  const n = obj(toast);
  const title = String(n.title ?? "").trim();
  if (!title) return null;
  const body = String(n.body ?? "");
  const at = typeof n.at === "number" && isFinite(n.at) ? n.at : null;
  const act = n.action && typeof n.action.name === "string" ? n.action : null;
  const ev = (key, fields) => ({ id: `ev:${key}@${at ?? 0}`, dedupeKey: key, at, ...fields });
  // A machine that needs a login (herdr-core's own words).
  const login = LOGIN.exec(body.trim());
  if (login) return ev(`sys:login:${login[1]}`, { kind: "system", tone: "warn", title: `${login[1]} needs a login`, detail: `Run hc machine login ${login[1]}`, place: "Settings · Machines", target: { kind: "action", name: "ws-switcher.settings/machines" } });
  if (title === "The background runner didn't start") {
    return ev("sys:runner", { kind: "system", tone: "warn", title, detail: firstSentence(body) || "Herdr runs your automations itself while it's open", place: "Automations", target: { kind: "action", name: "mod.open", args: { name: "ws-automations" } } });
  }
  if (title === "Settings shows only the package's sections for now") {
    return ev("sys:settings", { kind: "system", tone: "warn", title: "Settings fell back to the package's sections", detail: "Herdr's Settings changed; the package needs an update", place: "Settings", target: { kind: "action", name: "ws-switcher.settings" } });
  }
  // A toast with an undo (a wipe's Put it back), whatever its level: kept with the button.
  const undo = undoOf(n.undo);
  if (undo) {
    return ev(`undo:${undo.key}`, {
      kind: "undo", tone: n.level === "error" ? "blocked" : "done", title: title.slice(0, 200), detail: body.replace(/\s+/g, " ").trim().slice(0, 2000),
      ws: undo.ws, place: undo.place ?? "Shown as a toast", undo, target: null,
    });
  }
  // A card's pull request: ready, merged, closed, or news nobody was told.
  const card = act ? CARD_ACTION.exec(act.name) : null;
  const ws = card?.[1] ?? null;
  const pr = (task, kind, fields) => {
    const number = Number(/#(\d+)/.exec(`${title} ${body}`)?.[1]) || null;
    const taskId = card?.[2] ?? task;
    return ev(`pr:${ws ?? "?"}:${taskId}:${kind}:${number ?? ""}`, {
      kind: "pr", ws, taskId, number, place: number ? `Board · PR #${number}` : "Board",
      target: ws ? { kind: "board", ws, taskId } : null, ...fields,
    });
  };
  let m;
  if ((m = /^(\S+) is ready to merge$/.exec(title))) return pr(m[1], "ready", { tone: "success", title, detail: trimDot(body.replace(/^Pull request #\d+:\s*/, "")) });
  if ((m = /^(\S+) merged$/.exec(title))) return pr(m[1], "merged", { tone: "done", title: `${m[1]} merged`, detail: trimDot(body) });
  if ((m = /^(\S+): pull request closed$/.exec(title))) return pr(m[1], "closed", { tone: "dim", title: `${m[1]}: pull request closed`, detail: trimDot(body) });
  if ((m = /^(\S+): pull request #\d+ needs someone$/.exec(title))) return pr(m[1], "needs", { tone: "warn", title, detail: trimDot(body) });
  // An error, kept whole (a toast shows a line of it for a few seconds), so a missed one can be read
  // later. Not one a live row already tells: Herdr's own "<agent> needs you" (level error, its action
  // agent.focus), the runner's toasts for a run that failed, stopped, timed out or didn't run (their
  // action opens the automation: ws-switcher.automation/<ws>/<name>, or mod.open of ws-automations),
  // and its "<automation> didn't start" (no action; the run's own row says it), and "<automation> needs
  // sign-in" (its action opens Settings > Accounts; the run's row says it, with Open Accounts).
  if (n.level === "error") {
    if (/ didn't start$/.test(title)) return null;
    if (/ needs sign-in$/.test(title) && act?.name === ACCOUNTS_ACTION) return null;
    if (act && (act.name === "agent.focus" || act.name.startsWith("ws-switcher.automation/") || (act.name === "mod.open" && obj(act.args).name === "ws-automations"))) return null;
    const whole = body.replace(/\s+/g, " ").trim();
    return ev(`err:${hashOf(`${title}\n${whole}`)}`, {
      kind: "error", tone: "blocked", title: title.slice(0, 200), detail: whole.slice(0, 2000), place: "Shown as a toast",
      target: act ? { kind: "action", name: act.name, args: obj(act.args) } : null,
    });
  }
  return null;
}
// A short, stable name for a text (FNV-1a), so an error's key stays small in the log.
function hashOf(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
const firstSentence = (s) => trimDot(String(s ?? "").split(/(?<=\.)\s/)[0] ?? "");

// --- the list ---

// Settings > Accounts, the switcher's command: a held run's Open Accounts, and its toast's click.
export const ACCOUNTS_ACTION = "ws-switcher.settings/accounts";

const NEEDS_PR = { "Checks failing": "checks failing", "Changes requested": "changes requested", Conflicts: "conflicts with its base" };

// Hand to agent on a card's pull request row (the bell and Needs you): the switcher's sidebar copy puts an agent on it
// (ws-switcher/prhands.js) and keeps each hand in shared HANDS_KEY, { [handKeyOf(key, number)]: hand }, where key is
// the pull request's key in workspaces.prs (the card's file, or "<file>#<repo>|<branch>") and a hand is
//   { key, number, ws, taskId, state, agent, terminal, tab, why, at, asking? }
// state: "starting" (its worktree or agent on the way; asking: its agent is asking something in its tab), "handed" (a new agent took it), "sent" (the card's open
// agent was told), "waiting" (that agent is in a turn or asking something: told at its prompt), "failed" (why).
// One per card and pull request at a time; the row reads it for its detail line, and has no button while it's on.
export const HANDS_KEY = "workspaces.prs.hands";
export const handKeyOf = (key, number) => `${key}@${number ?? ""}`;
export const HAND_ON = new Set(["starting", "handed", "sent", "waiting"]);
export const handOn = (h) => Boolean(h && typeof h === "object" && HAND_ON.has(h.state));
// The workspace's board agent (its board's `agent`, else claude): who a press starts (ws-worktrees/handfacts.js defaultAgent).
export const boardAgent = (def) => String((def?.board && typeof def.board === "object" && def.board.agent) || "claude");
// An agent's name as a row says it ("claude"), from Herdr's agents().
export const agentWord = (a) => String(a?.program?.key || a?.program?.name || "its agent");
// A hand's line, in its row's detail place: { text, tone } ("muted", or "blocked" for a failure), or null.
export function handNote(h) {
  if (!h || typeof h !== "object") return null;
  const who = String(h.agent || "an agent"), at = h.terminal ? ` · ${h.terminal}` : "";
  if (h.state === "starting" && h.asking) return { text: `${who} is asking something in its tab`, tone: "blocked" };
  if (h.state === "starting") return { text: `Starting ${who} in its worktree…`, tone: "muted" };
  if (h.state === "handed") return { text: `Handed to ${who}${at}`, tone: "muted" };
  if (h.state === "sent") return { text: `Sent to ${who}${at}`, tone: "muted" };
  if (h.state === "waiting") return { text: `Waiting for ${who}'s prompt to tell it`, tone: "muted" };
  if (h.state === "failed") return { text: String(h.why || "It didn't work."), tone: "blocked" };
  return null;
}

// A workspace's mark color: its own (a theme color's name or "#hex"), else its place in the list's.
export function wsColorOf(def, defs) {
  if (!def) return null;
  const c = def.color ?? PALETTE[Math.max(0, (defs ?? []).findIndex((d) => d.id === def.id)) % PALETTE.length];
  return String(c).startsWith("#") ? c : MARK[c] ?? c;
}

// What a terminal's title says when it tells more than the program's name (not a path or a prompt).
function telling(title, program) {
  const s = String(title ?? "").replace(/[⠀-⣿✳✶✻✽✢·*⠂⠐]\s*/gu, "").trim();
  if (!s || s === program?.name || s.toLowerCase() === String(program?.key ?? "").toLowerCase()) return "";
  if (/^[~/]|^[A-Za-z]:\\/.test(s) || s.includes("@")) return "";
  return s;
}

// The card a pull request's entry is (workspaces.prs is keyed by the task's file).
function cardOf(file, e) {
  const ws = e?.ws ?? /\/workspaces\/([^/]+)\/tasks\/[^/]+$/.exec(file)?.[1] ?? null;
  const taskId = e?.taskId ?? /([^/]+)\.md$/.exec(file)?.[1] ?? null;
  return { ws, taskId };
}

// The unified list, as the bell shows it. Live data as Herdr's functions give it (agents, terminals,
// spaces), the switcher's shared state (defs, assigned, runs: workspaces.automation.runs, automations:
// workspaces.automations, prs: workspaces.prs), the log (store, with `live`: id -> when first seen) and
// features (Settings > Features; a missing key is on). Each item:
//   { id, group: "needs"|"updates", tone, title, detail, ws, wsName, wsColor, place, at, unread, pinned,
//     gone, goneNote, fallbackLabel, target, allow?, reply?, investigate?, hand?, handNote? }
// allow (a check or a script nobody allowed): { ws, name, part, text, shell, folder } (allowOf), with asked: since when
// the runner has asked about it (null when an older one didn't say); reply (an
// agent waiting on you): { address, name } (replyOf). The list opens either in place on its row.
// investigate (a run that ended badly: failed, timed out, no outcome, its check failed; its tab closed):
// { ws, runId }, for its Investigate button (a reviewer told about the run, started by the switcher).
// hand (a card's pull request that needs someone, no hand on for it): { key, number, label, ws, taskId, tip }, for its
// Hand to agent button; handNote ({ text, tone }): the hand that's on or failed, as its detail says it (handNote()).
// target: { kind: "agent", terminal } | { kind: "tab", tab } | { kind: "history", ws, runId }
//   | { kind: "board", ws, taskId } | { kind: "automation", ws, name } | { kind: "vault", ws } | { kind: "action", name, args }
//   | null. goneNote: what's no longer there ("Tab closed"); with a fallbackLabel a click does that
// ("Open in History"), else the row is gone (gone: true) and a click does nothing.
export function buildItems({ agents = [], terminals = [], spaces = [], defs = [], assigned = {}, runs = [], automations = {}, prs = null, hands = null, store = null, restores = null, features = {}, always = null, quiet = [], looked = null, now = Date.now() } = {}) {
  const on = (k) => obj(features)[k] !== false;
  if (!on("notifications")) return [];
  const s = store ?? emptyStore();
  const read = obj(s.read), dismissed = obj(s.dismissed), live = obj(s.live);
  const defOf = (id) => (defs ?? []).find((d) => d.id === id && !d.error) ?? null;
  const wsInfo = (ws) => { const d = defOf(ws); return { ws: d ? ws : null, wsName: d?.name ?? "", wsColor: wsColorOf(d, defs) }; };
  const tabs = new Map(), spaceOfTab = new Map();
  for (const sp of spaces ?? []) for (const c of sp.tabs ?? []) { tabs.set(c.id, c); spaceOfTab.set(c.id, sp); }
  const liveTerms = new Map((terminals ?? []).filter((x) => x.state === "live").map((x) => [String(x.address), x]));
  const seen = (id, fallback) => (typeof live[id] === "number" ? live[id] : fallback ?? now);
  const items = [];
  // looked: { workspace: when its runs were looked at last } (putawayfacts.js seen), on the Automations screen or a phone: an update
  // about a run that ended before is read. What needs the person stays.
  const lookedAt = (it) => it.id.startsWith("run:") && it.at <= (own(obj(looked), it.ws) ? looked[it.ws] : -1);
  const add = (it) => { if (!own(dismissed, it.id)) items.push({ gone: false, goneNote: null, fallbackLabel: null, pinned: it.group === "needs", unread: it.group === "needs" || !(own(read, it.id) || lookedAt(it)), detail: "", place: "", ...it }); };

  // Automation runs: the ones still going whose agent is in the list are shown as the run. A finished
  // run is one row, run:<id>, from its open stage to its closed one, so a read or a dismissal carries
  // over; a run the runner closes by itself (it reports its outcome, the automation doesn't keep it, no
  // card) is listed only once it's closed and its outcome is known (a "nothing to do" one never is).
  const runTerms = new Set();
  if (on("automations")) {
    const newest = new Map();
    for (const r of runs ?? []) { const k = `${r.ws}/${r.name}`; if (!newest.has(k) || (newest.get(k).at ?? 0) < (r.at ?? 0)) newest.set(k, r); }
    // The newest run of each automation that has ended (waiting for a slot or still going doesn't
    // count): a failure or a timeout stays pinned while it's that.
    const newestEnded = new Map();
    for (const r of runs ?? []) {
      if (!r || r.status === "queued" || r.status === "running" || (r.status === "started" && !r.closed)) continue;
      const k = `${r.ws}/${r.name}`;
      if (!newestEnded.has(k) || (newestEnded.get(k).at ?? 0) < (r.at ?? 0)) newestEnded.set(k, r);
    }
    const once = new Set(); // a global automation's row said once for every workspace
    const rowed = new Set(); // what waits to be allowed and has its row from its newest run ("*/<name>": a global one)
    // A check or a script nobody allowed. allow: what the row's Allow would allow, as the runner's record has it
    // now (allowOf). A shell automation's script (made outside Herdr, or changed on disk) goes before its check.
    const allowRow = (a, { ws, id, at, cmd }) => {
      const global = a.scope === "global", script = a.scriptAllowed === false;
      return { id, group: "needs", tone: "blocked", title: script ? `Allow ${a.name}'s script?` : `Allow ${a.name}'s check?`,
        detail: script ? "Added outside Herdr · waiting for approval" : `${a.check ?? cmd ?? ""} · waiting for approval`,
        ...(global ? { ws: null, wsName: "", wsColor: null, place: "Every workspace · Automations" } : { ...wsInfo(ws), place: "Automations" }),
        at, asked: a.askedAt ?? null, target: { kind: "automation", ws: global ? "*" : ws, name: a.name }, allow: allowOf(a, { ws, def: defOf(ws), global, script }) };
    };
    for (const r of runs ?? []) {
      if (!r || typeof r !== "object") continue;
      const a = ((automations ?? {})[r.ws] ?? []).find((x) => x.name === r.name) ?? null;
      const latest = newest.get(`${r.ws}/${r.name}`) === r;
      const auto = { kind: "automation", ws: r.ws, name: r.name };
      const base = { ...wsInfo(r.ws), place: "Automations" };
      if (r.status === "started" && !r.closed) {
        const ag = r.terminal ? (agents ?? []).find((x) => x.address === r.terminal && (!r.tab || x.tab === r.tab)) : null;
        if (ag) runTerms.add(`${ag.address} ${ag.tab}`);
        const tabThere = Boolean(r.tab && tabs.has(r.tab));
        const go = tabThere ? { kind: "tab", tab: r.tab } : { kind: "history", ws: r.ws, runId: r.id };
        if (r.stuck || ag?.status === "blocked") {
          add({ id: `run:${r.id}:needs`, group: "needs", tone: "blocked", title: `${r.name} needs you`, ...base,
            detail: r.stuck && ag?.status !== "blocked" ? "Its agent is asking something before it starts" : "Its agent is waiting for you",
            at: tabs.get(r.tab)?.changed_at ?? r.at ?? now, target: go, reply: replyOf(r.terminal, ag?.program?.name ?? r.name) });
        } else if (ag?.status === "done" && !(r.reports && !a?.keep && !r.card)) {
          // A run that keeps its tab (keep, or a card's): the runner reads its outcome line when its first
          // turn ends (turnOutcome at turnDone; "none": it ended without one, it asked you something,
          // say). That holds only for that turn: while its tab hasn't changed since (Herdr forgets when
          // after a restart: then it's taken as that turn). "none" needs you, as History says it while
          // the tab is open; "failed" is a failure (Needs you too); the rest, or a later turn, finished as before.
          const tab = tabs.get(r.tab);
          const first = Boolean(r.turnDone && r.turnOutcome) && (tab?.changed_at == null || tab.changed_at <= r.turnDone);
          if (first && r.turnOutcome === "none") {
            add({ id: `run:${r.id}:asked`, group: "needs", tone: "blocked", title: `${r.name} needs you`, ...base,
              detail: "Its agent stopped without saying how it went", at: r.turnDone, target: go });
          } else {
            const failed = first && r.turnOutcome === "failed";
            // A failure is pinned under Needs you, as a failed shell run's is (the red badge).
            add({ id: `run:${r.id}`, group: failed ? "needs" : "updates", tone: failed ? "blocked" : "done", title: `${r.name} ${failed ? "failed" : "finished"}`, ...base,
              detail: r.summary ?? r.why ?? "", at: tab?.changed_at ?? r.at ?? now, target: go });
          }
        }
        continue;
      }
      if (r.status === "started" && r.closed) {
        if (now - r.closed >= EXPIRE_MS) continue;
        if (r.outcome === "nothing to do") continue;
        // Its tab went before it said how it ended (closed by hand, or gone with a restart): nothing to tell.
        if (r.closedWhy === "gone") continue;
        const history = on("history");
        const level = r.notify ?? (r.kind === "shell" ? "problems" : "results");
        const failed = r.outcome === "failed" || r.timedOut === true;
        // A failed shell run, or any run stopped by its timeout: pinned while it's the newest that ended.
        if (failed && (r.kind === "shell" || r.timedOut)) {
          if (level === "none" || newestEnded.get(`${r.ws}/${r.name}`) !== r) continue;
          const shell = r.kind === "shell";
          add({ id: `run:${r.id}`, group: "needs", tone: "blocked", ...base, place: shell ? "Automations · Shell" : "Automations", investigate: { ws: r.ws, runId: r.id },
            // A script the runner stopped (it stopped itself, say) has no exit code: "stopped", not "exit ?".
            // herdr-ws-secret refused before the script started (r.vault: the kind): the summary says why.
            title: r.vault ? `${r.name} didn't run` : r.timedOut ? `${r.name} timed out` : shell && (r.closedWhy === "stopped" || r.exitCode == null) ? `${r.name} stopped` : `${r.name} failed (exit ${r.exitCode})`,
            detail: shell ? trimDot(r.summary || r.note || "") : "Stopped after timeout",
            at: r.closed, target: history ? { kind: "history", ws: r.ws, runId: r.id } : auto });
          continue;
        }
        // Asked for its Outcome line and ended its turn without one (it asked you something, say): how it
        // went isn't known, so it reads "no outcome", as in History, never "finished". Like a failure, it
        // needs a look (the blocked colour) and the "problems" level shows it.
        const unknown = !failed && r.kind !== "shell" && Boolean(r.reports) && !r.outcome;
        // What finished as the run's level says: a shell run only with results or all; none, never.
        if (level === "none" || (!failed && !unknown && level === "problems")) continue;
        const it = { ...base, ...(r.kind === "shell" ? { place: "Automations · Shell" } : {}), at: r.closed, target: history ? { kind: "history", ws: r.ws, runId: r.id } : null };
        add({ id: `run:${r.id}`, group: "updates", tone: failed || unknown ? "blocked" : "done", title: unknown ? `${r.name}: no outcome` : `${r.name} ${failed ? "failed" : "finished"}`, ...it,
          ...(failed || unknown ? { investigate: { ws: r.ws, runId: r.id } } : {}),
          detail: r.summary ?? "", ...(r.summary ? {} : history ? { goneNote: "Tab closed", fallbackLabel: "Open in History" } : { gone: true, goneNote: "Tab closed" }) });
        continue;
      }
      // What kept a run from starting: only while it's the automation's newest entry and the automation
      // is still there and on. A check nobody allowed stays pinned until it's allowed; a failing check
      // too, for 7 days; a run that didn't start or didn't run is an update (7 days, dismissable).
      if (!latest || !a || a.enabled === false) continue;
      const global = a.scope === "global";
      // A global one's check is allowed once for every workspace, and a miss is logged in each at the
      // same moment: one row, for every workspace.
      const every = global ? { ws: null, wsName: "", wsColor: null, place: "Every workspace · Automations" } : base;
      const everyGo = global ? { kind: "automation", ws: "*", name: r.name } : auto;
      if (r.status === "waiting" && a.allowed !== true) {
        if (global) { if (once.has(`waiting/${r.name}`)) continue; once.add(`waiting/${r.name}`); }
        rowed.add(`${global ? "*" : r.ws}/${r.name}`);
        // Each wait is a row of its own, so a closed one comes back at the next: one workspace's by its
        // run id, an every-workspace one's by its entry's minute (as a miss's).
        add(allowRow(a, { ws: r.ws, id: global ? `run:*/${r.name}:waiting:${Math.floor((r.at ?? 0) / 60e3)}` : `run:${r.id}`, at: r.at ?? now, cmd: r.cmd }));
        continue;
      }
      if (now - (r.at ?? 0) >= EXPIRE_MS) continue;
      // Held before it started: the account it would start on is signed out (or gone). Needs you until a
      // run after it starts or it's 7 days old; a global one's once, for every workspace, per account.
      if (r.status === "needs_auth") {
        const key = `auth/${r.name}/${r.agent ?? ""}:${r.account ?? ""}`;
        if (global) { if (once.has(key)) continue; once.add(key); }
        add({ id: global ? `run:*/${r.name}:auth:${Math.floor((r.at ?? 0) / 60e3)}` : `run:${r.id}`, group: "needs", tone: "blocked", title: `${r.name} needs sign-in`,
          detail: trimDot(r.note ?? `${r.accountLabel ?? "Its account"} is signed out`), ...every, at: r.at ?? now, target: everyGo,
          button: { label: "Open Accounts", tip: "Sign in again in Settings > Accounts", target: { kind: "action", name: ACCOUNTS_ACTION, args: {} } } });
        continue;
      }
      if (r.status === "failed" && r.check) {
        add({ id: `run:${r.id}`, group: "needs", tone: "blocked", title: `${r.name}'s check failed`, detail: trimDot(r.what ?? r.note ?? ""), ...base, at: r.at ?? now, target: auto, investigate: { ws: r.ws, runId: r.id } });
      } else if (r.status === "failed") {
        add({ id: `run:${r.id}`, group: "updates", tone: "blocked", title: `${r.name} didn't start`, detail: trimDot(r.note ?? r.what ?? ""), ...base, at: r.at ?? now, target: auto });
      } else if (r.status === "missed") {
        const key = `missed/${r.name}/${Math.floor((r.at ?? 0) / 60e3)}`;
        if (global) { if (once.has(key)) continue; once.add(key); }
        add({ id: global ? `run:*/${r.name}:missed:${Math.floor((r.at ?? 0) / 60e3)}` : `run:${r.id}`, group: "updates", tone: "blocked", title: `${r.name} didn't run`, detail: trimDot(r.why ?? "Missed while Herdr was closed"), ...every, at: r.at ?? now, target: everyGo });
      }
    }
    // What waits to be allowed and hasn't been held back by it yet (askedAt: the runner asked about it): a row from
    // then on, not only once its first start was missed. Closed, it's a row again when it comes due (its run's, above).
    for (const [ws, autos] of Object.entries(obj(automations))) {
      for (const a of Array.isArray(autos) ? autos : []) {
        if (!a || a.allowed !== false || typeof a.askedAt !== "number" || a.enabled === false) continue;
        const key = `${a.scope === "global" ? "*" : ws}/${a.name}`;
        if (rowed.has(key)) continue;
        rowed.add(key);
        add(allowRow(a, { ws, id: `allow:${key}:${a.askedAt}`, at: a.askedAt }));
      }
    }
  }

  // Agents waiting on you or finished, everywhere (an automation run's agent is its run above).
  // The agent of one of the assistant's tasks is told as that task, below.
  const told = new Set(obj(always).assistant?.live ? (always.assistant.adopt ?? []).filter((x) => x?.needs).map((x) => String(x.terminal)) : []);
  for (const ag of agents ?? []) {
    if (ag.status !== "blocked" && ag.status !== "done") continue;
    if (told.has(String(ag.address))) continue;
    if (runTerms.has(`${ag.address} ${ag.tab}`)) continue;
    const tab = tabs.get(ag.tab), sp = spaceOfTab.get(ag.tab);
    const name = ag.program?.name || "An agent";
    const blocked = ag.status === "blocked";
    const tabName = tab?.named ? tab.name : null;
    const id = `agent:${ag.address}:${ag.tab}:${ag.status}`;
    add({
      id, group: blocked ? "needs" : "updates", tone: blocked ? "blocked" : "done",
      title: `${name} ${blocked ? "needs you" : "finished"}`, detail: telling(ag.title, ag.program),
      ...wsInfo(assigned?.[ag.space]), place: [sp?.name ?? ag.space_name, tabName].filter(Boolean).join(" · "),
      at: tab?.changed_at ?? seen(id), target: { kind: "agent", terminal: ag.address }, reply: blocked ? replyOf(ag.address, name) : null,
    });
  }
  // Sub-agents without a pane (not in agents()): waiting on you, or stopped with an error.
  const listed = new Set((agents ?? []).map((x) => String(x.address)));
  for (const k of liveTerms.values()) {
    if (!k.parent || listed.has(String(k.address)) || (k.status !== "blocked" && k.status !== "error")) continue;
    let root = k, guard = 0;
    while (root.parent && liveTerms.has(String(root.parent)) && guard++ < 20) root = liveTerms.get(String(root.parent));
    const ra = (agents ?? []).find((x) => x.address === root.address) ?? null;
    const id = `sub:${k.address}:${k.status}`;
    const who = k.program?.name ?? k.labels?.["hc.name"] ?? k.name ?? "A helper";
    add({
      id, group: "needs", tone: "blocked", title: k.status === "error" ? `${who} stopped with an error` : `${who} needs you`,
      detail: ra ? `A helper of ${ra.program?.name ?? "an agent"}` : "A helper agent", ...wsInfo(ra ? assigned?.[ra.space] : null),
      place: ra?.space_name ?? "", at: seen(id), target: { kind: "agent", terminal: String(k.address) },
      reply: k.status === "blocked" ? replyOf(k.address, who) : null,
    });
  }

  // Helpers that have done nothing for a while, and nobody above them is left to tell (quietfacts.js quietRows). An answer
  // isn't offered: Herdr types nothing into one. Each time it goes quiet is a row of its own. One that has ended, or asks
  // since, leaves at once.
  for (const q of quiet ?? []) {
    const k = liveTerms.get(String(q?.terminal));
    if (!k || k.status === "blocked" || k.status === "error" || !k.status) continue;
    let root = k, guard = 0;
    while (root.parent && liveTerms.has(String(root.parent)) && guard++ < 20) root = liveTerms.get(String(root.parent));
    // Its own place, or that of whoever is above it when it has none, or none in a workspace.
    const [own, top] = [k, root].map((t) => (agents ?? []).find((x) => String(x.address) === String(t.address)) ?? null), ra = own && (assigned?.[own.space] || !top) ? own : top;
    const nameOf = (t) => t?.labels?.["hc.name"] ?? t?.program?.name, d = new Date(q.since), hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    add({
      id: `quiet:${k.address}:${q.since}`, group: "needs", tone: "blocked", title: `${q.name || nameOf(k) || "A helper"} has gone quiet`,
      detail: `Quiet since ${hm} · ${q.ofName || nameOf(liveTerms.get(String(q.of))) ? `A helper of ${q.ofName || nameOf(liveTerms.get(String(q.of)))}` : "A helper agent"}`, ...wsInfo(ra ? assigned?.[ra.space] : null),
      place: ra?.space_name ?? "", at: q.at, target: { kind: "agent", terminal: String(k.address) }, reply: null,
    });
  }

  // Cards' pull requests that need someone while no agent works on them. Each has Hand to agent (`hand`) while no
  // hand is on for it (hands: HANDS_KEY): the board agent started in its worktree, or its open agent told again.
  // A hand that's on stands in the detail's place (handNote), and while the agent it handed to works, the row
  // leaves the list as a working card agent's does.
  const needsCard = new Set();
  if (on("board") && prs && typeof prs === "object") {
    for (const [file, e] of Object.entries(prs)) {
      // A message to the card's agent is on its way (prs.js): it's being handled, not news yet.
      if (!e || !own(NEEDS_PR, e.label) || e.waking) continue;
      const { ws, taskId } = cardOf(file, e);
      const ag = e.terminal ? (agents ?? []).find((x) => x.address === e.terminal && (!e.tab || x.tab === e.tab)) : null;
      if (ag?.status === "working") continue;
      const h = obj(hands)[handKeyOf(file, e.number)] ?? null;
      const handing = handOn(h);
      if (handing && h.terminal && (agents ?? []).some((x) => x.address === h.terminal && (!h.tab || x.tab === h.tab) && x.status === "working")) continue;
      needsCard.add(`${ws}/${taskId}`);
      const id = `prn:${file}:${e.label}:${e.number ?? ""}`;
      const note = handNote(h);
      const who = ag ? agentWord(ag) : boardAgent(defOf(ws));
      add({
        id, group: "needs", tone: "blocked", title: `${taskId}: ${NEEDS_PR[e.label]}`,
        detail: note?.text ?? (ag ? "Its agent isn't working on it" : "Nobody is working on it"), ...(note ? { handNote: note } : {}),
        ...wsInfo(ws), place: `Board · PR #${e.number}`,
        // An agent the hand started that's asking something: a click goes to its tab, to answer it.
        at: seen(id), target: handing && h.asking && h.tab ? { kind: "tab", tab: h.tab } : ag ? { kind: "agent", terminal: ag.address } : { kind: "board", ws, taskId },
        ...(handing || e.number == null ? {} : { hand: { key: file, number: e.number, label: e.label, ws, taskId,
          tip: ag ? `Tell ${who} (${ag.address}) again to fix it and push` : `Start ${who} in its worktree to fix it and push` } }),
      });
    }
  }

  // The log: what only an event said.
  for (const ev of s.events ?? []) {
    if (!ev || typeof ev !== "object" || now - ev.at >= EXPIRE_MS) continue;
    let gone = {};
    if (ev.kind === "pr") {
      if (!on("board")) continue;
      if (ev.dedupeKey?.includes(":needs:") && needsCard.has(`${ev.ws}/${ev.taskId}`)) continue;
      if (prs && typeof prs === "object" && ev.ws && !Object.entries(prs).some(([f, e]) => { const c = cardOf(f, e); return c.ws === ev.ws && c.taskId === ev.taskId; })) {
        gone = { gone: true, goneNote: "Card removed" };
      }
    }
    if (ev.target?.kind === "tab" && !tabs.has(ev.target.tab)) gone = { gone: true, goneNote: "Tab closed" };
    if (ev.target?.kind === "agent" && !liveTerms.has(String(ev.target.terminal))) gone = { gone: true, goneNote: "Agent ended" };
    if (ev.target?.kind === "action" && ev.target.args?.name === "ws-automations" && !on("automations")) continue;
    if (ev.kind === "vault" && !on("vault")) continue;
    if (ev.kind === "specs" && (!on("specs") || defOf(ev.ws)?.specs !== true)) continue; // Specs off, or off in its workspace
    if (ev.kind === "undo" && ev.undo?.key) {
      const u = ev.undo, entry = obj(restores)[u.key];
      const doneAt = own(obj(s.restored), u.key) ? s.restored[u.key] : obj(entry).state === "done" ? entry.at ?? now : null;
      if (doneAt != null) {
        const name = obj(entry).title || /“(.+)”/.exec(ev.title)?.[1] || "";
        add({ id: ev.id, group: "updates", tone: "done", title: name ? `Put back “${name}”` : "Put back", detail: u.done ?? "", ...wsInfo(ev.ws), place: ev.place ?? "", at: doneAt, target: u.opens ? { kind: "action", name: u.opens.name, args: u.opens.args } : null, undo: null });
      } else {
        add({ id: ev.id, group: "updates", tone: ev.tone ?? "done", title: ev.title, detail: [ev.detail, u.command ? `Or: ${u.command}` : ""].filter(Boolean).join(" "), ...wsInfo(ev.ws), place: ev.place ?? "", at: ev.at, target: null, undo: { label: u.label, name: u.name, key: u.key } });
      }
      continue;
    }
    add({ id: ev.id, group: "updates", tone: ev.tone ?? "done", title: ev.title, detail: ev.detail ?? "", ...wsInfo(ev.ws), place: ev.place ?? "", at: ev.kind === "vault" ? ev.lastAt ?? ev.at : ev.at, target: ev.target ?? null, ...gone });
  }

  // Always-on agents' live items (shared "workspaces.always", alwaysfacts.js projectAgent: active findings and
  // failing sources, never a trial's): one Needs you row each, opening the agent's saved report.
  // Dismissing the row only hides it here; the finding stays open until handled or resolved.
  for (const w of Object.values(obj(obj(always).ws))) {
    for (const ag of Array.isArray(w?.agents) ? w.agents : []) {
      if (!ag || ag.mode !== "live") continue;
      for (const it of Array.isArray(ag.items) ? ag.items : []) {
        if (!it?.key || !defOf(it.ws)) continue;
        add({ id: it.key, group: "needs", tone: "blocked", title: `${it.agentName}: ${it.title}`, detail: [it.reason, it.next ? `Next: ${it.next}` : ""].filter(Boolean).join(" "),
          ...wsInfo(it.of ?? it.ws), place: "Always-on agent", at: Number(it.at) || now,
          target: { kind: "action", name: `ws-switcher.show/agent/${it.ws}/${it.agent}${it.findingId ? `/${it.findingId}` : ""}` } });
      }
    }
  }

  const needs = items.filter((x) => x.group === "needs").sort((a, b) => b.at - a.at);
  const updates = items.filter((x) => x.group === "updates" && now - x.at < EXPIRE_MS)
    .sort((a, b) => (a.unread === b.unread ? b.at - a.at : a.unread ? -1 : 1));
  return [...needs, ...updates];
}

// --- what the bell and the list show ---

// The badge: everything that needs you plus the unread updates; red when anything needs you,
// blue for updates only, none at 0.
export function badgeOf(items) {
  const needs = (items ?? []).filter((x) => x.group === "needs").length;
  const unread = (items ?? []).filter((x) => x.group === "updates" && x.unread).length;
  const count = needs + unread;
  return { count, needs, unread, tone: needs ? "blocked" : unread ? "done" : null, label: count > 99 ? "99+" : count ? String(count) : "" };
}

// The scope chips show only when items are in more than one workspace and one is shown.
export function hasMultiWs(items, activeWs) {
  if (!activeWs) return false;
  return new Set((items ?? []).map((x) => x.ws ?? "").filter(Boolean)).size > 1;
}
// scope: "all" or "current" (the shown workspace's).
export const filterScope = (items, scope, activeWs) => (scope === "current" && activeWs ? (items ?? []).filter((x) => x.ws === activeWs) : items ?? []);

// The summary under the title: [{ text, tone }] ("2 need you · 3 unread", "0 unread · 4 recent").
// Unread updates in the blocked colour (an error, a run that failed or has no outcome, one that didn't
// start or run) are counted apart, in red, before the other unread: "2 failed · 1 unread". The badge
// stays blue for them: red is for Needs you.
export function summaryOf(items) {
  const needs = items.filter((x) => x.group === "needs").length;
  const failed = items.filter((x) => x.group === "updates" && x.unread && x.tone === "blocked").length;
  const unread = items.filter((x) => x.group === "updates" && x.unread && x.tone !== "blocked").length;
  const readN = items.filter((x) => x.group === "updates" && !x.unread).length;
  const parts = [];
  if (needs) parts.push({ text: `${needs} need${needs === 1 ? "s" : ""} you`, tone: "blocked" });
  if (failed) parts.push({ text: `${failed} failed`, tone: "blocked" });
  if (unread) parts.push({ text: needs || failed ? `${unread} unread` : `${unread} unread update${unread === 1 ? "" : "s"}`, tone: "done" });
  if (!parts.length && readN) parts.push({ text: `0 unread · ${readN} recent`, tone: "muted" });
  return parts;
}

// The heights the list draws at (main.js uses these), so the popup is as tall as what it shows.
// head: the title row with its padding; summary and scope: the lines under it; a row with a detail
// line (row) or without (rowShort); foot: the key hints and Clear read; empty: the caught-up note.
// undoRow: a row with an undo's button on its place line (20px, where the line is 16); a row with a Show,
// Reply, Investigate, Open Accounts (`button`) or Hand to agent (`hand`) there is 4px taller too. open: the row opened in place ("allow" or "reply"; panelHeight).
export const SIZES = { width: 392, max: 556, head: 43, summary: 20, scope: 30, listPad: 12, section: 28, row: 72, rowShort: 53, undoRow: 76, foot: 35, empty: 196, frame: 2 };
// noted: a note of the list's own stands in the detail's place (Investigate with the sidebar away), so a row
// without a detail line gets one.
// quick: an open Reply shows its line of quick answers.
export const rowHeight = (it, open = null, peek = null, noted = false, quick = false) => (it.undo ? SIZES.undoRow : (it.detail || it.goneNote || noted ? SIZES.row : SIZES.rowShort) + (it.allow || it.reply || it.investigate || it.button || it.hand ? 4 : 0))
  + (open === "allow" && it.allow ? allowPanelHeight(it.allow) : open === "reply" && it.reply ? replyPanelHeight(peek, quick) : 0);
export const headHeight = ({ summary = false, multiWs = false } = {}) => SIZES.head + (summary ? SIZES.summary : 0) + (multiWs ? SIZES.scope : 0);
// The popup's height for these items: header, sections and rows, footer; at most SIZES.max.
export function panelHeight(items, { multiWs = false } = {}) {
  const list = items ?? [];
  if (!list.length) return SIZES.head + SIZES.empty + SIZES.frame;
  let h = headHeight({ summary: summaryOf(list).length > 0, multiWs }) + SIZES.listPad + SIZES.foot + SIZES.frame;
  for (const g of ["needs", "updates"]) {
    const rows = list.filter((x) => x.group === g);
    if (rows.length) h += SIZES.section + rows.reduce((a, x) => a + rowHeight(x), 0);
  }
  return Math.min(SIZES.max, h);
}

// How long ago, the one way every screen writes it, always rounded down: "now", "5m", "3h", "12d"
// (under 60 days), "4mo" (days/30, under 730 days), "2y" (days/365). Never "60m", "24h" or "27mo".
export function ago(ms, now) {
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  const days = Math.floor(s / 86400);
  if (days < 60) return `${days}d`;
  if (days < 730) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
}

// The date and hour behind ago(), for its tooltip: "27 Nov 14:05", with the year when it isn't this one's
// ("3 Dec 2025 23:10"). Local time. "" without a time.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function stamp(ms, now) {
  if (!ms) return "";
  const d = new Date(ms), two = (n) => String(n).padStart(2, "0");
  const year = d.getFullYear() === new Date(now ?? Date.now()).getFullYear() ? "" : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

// The next row for up (-1) or down (+1), wrapping; sel: the id highlighted now (null: none).
export function moveSel(rows, sel, dir) {
  if (!rows?.length) return null;
  const at = rows.findIndex((r) => r.id === sel);
  if (at < 0) return rows[dir > 0 ? 0 : rows.length - 1].id;
  return rows[(at + dir + rows.length) % rows.length].id;
}

// A short list of asks or toasts for the switcher (shared ACT_KEY and PUSH_KEY), newest last, so two
// close together are both done (each id once). Older than ttl goes, never done late.
export const QUEUE_KEEP = 64;
export function pushQueue(queue, item, now, id, ttl = 15000) {
  const list = (Array.isArray(queue) ? queue : []).filter((a) => a && typeof a === "object" && now - (a.at ?? 0) < ttl);
  return [...list, { ...item, id, at: now }].slice(-QUEUE_KEEP);
}
// The entries of a queue not done yet: { run, seen }; seen: the ids done (kept to the queue's).
export function drainQueue(queue, seen, now, ttl = 15000) {
  const list = Array.isArray(queue) ? queue : [];
  const done = new Set(seen ?? []);
  const run = list.filter((a) => a && typeof a === "object" && a.id != null && !done.has(a.id) && now - (a.at ?? 0) < ttl);
  return { run, seen: list.map((a) => a?.id).filter((x) => x != null) };
}

// A finished run's report as its terminal shows it (`hc read`): the outcome line the runner asks
// for (automations.js OUTCOME_ASK; the last such line on the screen) and the line said before it,
// as a one-line summary. { outcome: "done"|"failed"|"nothing to do"|null, summary: string|null }.
const OUTCOME_LINE = /^[\s>*_`#⏺●•-]*outcome[*_`]*\s*:\s*[*_`]*\s*(done|failed|nothing to do)[*_`.\s]*$/i;
export function outcomeOf(screen) {
  const rows = String(screen ?? "").replace(/\r/g, "").split("\n");
  for (let i = rows.length - 1; i >= 0; i--) {
    const m = OUTCOME_LINE.exec(rows[i]);
    if (!m) continue;
    let j = i - 1;
    while (j >= 0 && !rows[j].trim()) j--;
    // The paragraph it ends: back to a blank row or the row a bullet or the agent's mark starts (a
    // long message wraps over several rows), at most 4 rows.
    const parts = [];
    for (let k = j; k >= 0 && k > j - 4 && rows[k].trim(); k--) {
      parts.unshift(rows[k]);
      if (/^\s*[>⏺●•*-]\s/.test(rows[k])) break;
    }
    const said = parts.map((x) => x.replace(/^[\s>⏺●•*-]+/, "").replace(/[*_`]/g, "").trim()).filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    return { outcome: m[1].toLowerCase(), summary: said ? said.slice(0, 140) : null };
  }
  return { outcome: null, summary: null };
}

// --- acting from the list: Allow a check or a script, Reply to an agent waiting on you ---
//
// Both are asks for the switcher's sidebar copy (the list is a popup: its tasks end when it closes), on
// ACT_KEY: { action: "allow", item, workspace, name, part, text } and { action: "reply", item, address, text,
// screen }. It answers each by its id in ANSWERS_KEY ({ [id]: { kind, state: "done" | "failed", why, screen?,
// at } }), which the row draws (askState).
export const ANSWERS_KEY = "workspaces.notifications.answers";
export const ANSWERS_KEEP_MS = 120e3; // an answer nobody reads goes after this
export const ALLOW_WAIT_MS = 15000;   // an Allow with no answer by then failed (the switcher went)
export const REPLY_WAIT_MS = 75000;   // a Reply: hc send waits for a person's draft (up to 60 s since their last key), and the read before it
export const PEEK_ROWS = 12;          // the rows of its screen a Reply's box shows at once (it scrolls for the rest)
export const PEEK_COLS = 48;          // about how many characters a row of that box holds before it wraps
export const SCREEN_MAX = 200;        // the most lines of a screen kept (hc read --lines 0 gives the screen alone)
export const PEEK_EVERY = 2000;       // how often an open Reply reads its screen again
export const TEXT_MAX = 20000;        // the longest check or script the list allows (longer: Open, and allow it there)
export const REPLY_MAX = 4000;        // the longest reply

// What a waiting row's Allow allows: the part that waits (the script first, as the title says), its text as
// the runner's record has it, the shell a script runs in, and the folder it runs in. null when there's nothing
// to show (no text, or too long to read here). def: the run's workspace; global: allowed once for every one.
// A name the switcher's Allow takes (bellAllow): a file name it can build a path from, nothing else.
export const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export function allowOf(a, { ws = null, def = null, global = false, script = false } = {}) {
  if (!a || typeof a.name !== "string" || !PLAIN_NAME.test(a.name) || (!global && !PLAIN_NAME.test(String(ws ?? "")))) return null;
  const text = script ? a.body : a.check;
  if (typeof text !== "string" || !text || text.length > TEXT_MAX) return null;
  return { ws: global ? "*" : ws, name: a.name, part: script ? "script" : "check", text, shell: script ? a.shell ?? "bash" : null, folder: allowFolder(def, a, global) };
}

// Where it runs, in words: the automation's folder (under the workspace's root unless it's a full path), else
// the root; a GitHub one without a folder, the repo's; a global one, each workspace's.
export function allowFolder(def, a, global = false) {
  const f = String(a?.folder ?? "").trim();
  const full = f.startsWith("/") || f.startsWith("~");
  if (!f && a?.trigger?.kind === "github") return "The folder of the repo it watches";
  if (global) return !f ? "Each workspace's root folder" : full ? f : `${f}, in each workspace`;
  if (!f) return def?.root ?? "";
  return full || !def?.root ? f : `${String(def.root).replace(/\/+$/, "")}/${f}`;
}

// A waiting agent's Reply: its terminal, and the name the row calls it by. null without one.
export function replyOf(address, name) {
  const a = String(address ?? "").trim();
  return a && !a.startsWith("-") ? { address: a, name: String(name || "the agent") } : null;
}

// The switcher's check before it allows: the automation's file as it reads now (disk: parseAutomation's record,
// null when it's gone or unreadable) must hold exactly the text the row showed (ask: { part, text }). Both come
// from parseAutomation, so equal means the same text runs. { ok, why }.
export function allowVerdict(ask, disk) {
  const part = ask?.part === "script" ? "script" : ask?.part === "check" ? "check" : null;
  if (!part || typeof ask.text !== "string" || !ask.text) return { ok: false, why: "That can't be allowed from here." };
  if (!disk) return { ok: false, why: "Its file isn't there any more." };
  if (part === "check") {
    if (!disk.check) return { ok: false, why: "Its check was taken out of its file." };
    if (disk.check !== ask.text) return { ok: false, why: "Its check changed on disk: read it again." };
    return { ok: true, why: null };
  }
  if (disk.run !== "shell" || !disk.body) return { ok: false, why: "It isn't a shell script any more." };
  if (disk.body !== ask.text) return { ok: false, why: "Its script changed on disk: read it again." };
  return { ok: true, why: null };
}

// A terminal's screen as `hc read --lines 0` prints it (the screen alone, no history above it), as the Reply
// shows it and the switcher compares it, whole, before it sends (sameScreen): no colours or control
// characters, no spaces at the ends of lines, no blank lines at either end, at most n lines (the last), each
// at most 240 characters.
const ANSI_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;
export function screenLines(text, n = SCREEN_MAX) {
  const rows = String(text ?? "").replace(ANSI_RE, "").replace(/\r\n?/g, "\n").split("\n")
    .map((l) => l.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/\s+$/, ""));
  while (rows.length && !rows[rows.length - 1]) rows.pop();
  while (rows.length && !rows[0]) rows.shift();
  return rows.slice(-n).map((l) => (l.length > 240 ? `${l.slice(0, 239)}…` : l));
}
export const sameScreen = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((l, i) => l === b[i]);

// A screen that shows an interactive menu (a permission question, a choice, a trust question): what hc send
// types is a paste and then Enter, and a menu takes the Enter as a pick of its lit option, often "Yes",
// whatever was typed. So the Reply never sends into one, here and in the switcher after its fresh read.
// Signs: a selector mark (❯ ▸ › ► ➤, or > before a number) on an option row, two or more numbered option
// rows, a cursor row (❯ ▸ ► ➤ › > → before text) with an indented option right above or below it (not a box's
// border or an empty prompt: Antigravity's "> Yes, I trust this folder" over "  No, exit"), radio rows (○ ◉ with
// another), or a menu's own words. A false alarm only means the person answers in the agent itself.
export const MENU_NOTE = "This is a menu prompt — open the agent to answer it";
const MENU_WORDS = /do you want to (?:proceed|continue|make this edit|create|allow)|enter to (?:confirm|select|submit)|esc to (?:cancel|go back|exit)|yes, allow|allow once|allow always|always allow|yes, and don't ask|don't ask again|(?:↑|↓|up|down|arrow keys?)\s*(?:\/|and|or)?\s*(?:↑|↓|down|up)?\s*to (?:navigate|select|move)|press enter to (?:confirm|continue|select)|do you trust (?:the|this)|yes, i trust|trust this folder|select an option/i;
const OPTION_ROW = /^[\s│|]*(?:[❯▸›►➤>*]\s*)?(?:\[\s?[x ]?\s?\]\s*)?\d{1,2}[.)]\s+\S/;
const CURSOR_ROW = /^[\s│|]*[❯▸►➤]\s+\S|^[\s│|]*[›>]\s*\d{1,2}[.)]\s+\S/;
// A cursor on an unnumbered option, and an option beside it: indented text, not a border, a prompt or a bullet.
const SELECT_ROW = /^[\s│|]*[❯▸►➤›>→]\s+\S/;
const SIBLING_ROW = /^[│|]?\s+(?:[○◯◉●]\s+)?[^\s─━═╭╮╰╯┌┐└┘│|❯▸►➤›>→⏺]/;
const RADIO_ROW = /^[\s│|]*[●○◉◯]\s+\S/;
const RADIO_OFF = /^[\s│|]*[○◉◯]\s+\S/;
export function isMenuScreen(lines) {
  const rows = (Array.isArray(lines) ? lines : []).map((l) => String(l ?? ""));
  if (rows.some((l) => MENU_WORDS.test(l))) return true;
  const options = rows.filter((l) => OPTION_ROW.test(l)).length;
  if (options >= 2) return true;
  if (options >= 1 && rows.some((l) => CURSOR_ROW.test(l))) return true;
  if (rows.some((l, i) => SELECT_ROW.test(l) && [rows[i - 1], rows[i + 1]].some((x) => x != null && SIBLING_ROW.test(x)))) return true;
  // Radio rows: two or more with one not chosen (Claude's own "●" message bullets alone aren't a menu).
  return rows.filter((l) => RADIO_ROW.test(l)).length >= 2 && rows.some((l) => RADIO_OFF.test(l));
}

// One reply in flight per agent (the switcher's bellReply): true when this one may go (and it's now marked),
// false while another is still being sent. done() takes the mark off.
export function claimReply(set, address) {
  if (!set || !address || set.has(address)) return false;
  set.add(address);
  return true;
}

// A press that comes less than ms after `at` (a button slid under the pointer, or what it acts on just
// changed): it doesn't count. A clock set back never freezes the screen (d < 0 counts).
export const tooSoon = (at, now, ms = 500) => { const d = now - (at ?? -Infinity); return d >= 0 && d < ms; };

// What a pressed Allow or Send shows, from its answer (null: none yet) and when it was pressed:
//   "busy"    no answer yet, within wait ("Allowing…", "Sending…")
//   "done"    it worked
//   "failed"  why (the switcher's words, or nothing back in time)
export function askState(answer, pressedAt, now, wait) {
  const e = answer && typeof answer === "object" ? answer : null;
  if (e?.state === "done") return { state: "done", why: null };
  if (e?.state === "failed") return { state: "failed", why: String(e.why || "It didn't work.") };
  if (pressedAt != null && now - pressedAt < wait) return { state: "busy", why: null };
  return { state: "failed", why: "Nothing came back. Show the sidebar, then try again." };
}

// Whether a press of Allow on an open row goes to the switcher, for the bell's list and Needs you (ws-inbox)
// alike: { go: true }, or { go: false, note } where note ({ text, tone }) is what the row says, or null for a
// press that doesn't count and says nothing. pending: askState of an Allow already asked (null: none); drawn:
// { text, part, at } (the text the panel shows, since when); fresh: the row's allow as a fresh look has it
// (allowOf); slidAt: when rows last moved; here: the switcher's sidebar copy is running. In order: one on its way
// or done; within 500 ms of rows moving or of the text changing on screen; the text drawn isn't the text now;
// the switcher away.
export const SIDEBAR_NOTE = "Show the sidebar to do this";
export function allowPress({ pending = null, drawn = null, fresh = null, slidAt = 0, here = true, now = Date.now() } = {}) {
  if (pending && pending.state !== "failed") return { go: false, note: null };
  if (tooSoon(slidAt, now) || tooSoon(drawn?.at, now)) return { go: false, note: null };
  if (!drawn || !fresh || fresh.text !== drawn.text || fresh.part !== drawn.part) return { go: false, note: { text: "It changed: read it again.", tone: "blocked" } };
  if (!here) return { go: false, note: { text: SIDEBAR_NOTE, tone: "muted" } };
  return { go: true, note: null };
}

// The same for Send (or Enter) on an open Reply. pending: askState of a reply already asked; text: what's typed,
// trimmed; peek: the screen drawn ({ address, ok, lines, at }); address: the row's agent. In order: one on its
// way; nothing typed, no screen read or another agent's; within 500 ms of rows moving or of the screen changing;
// a menu on it (hc's Enter would pick its lit option: never from here); too long; the switcher away.
export function replyPress({ pending = null, text = "", peek = null, address = null, slidAt = 0, here = true, now = Date.now() } = {}) {
  if (pending?.state === "busy") return { go: false, note: null };
  if (!text || !peek?.ok || peek.address !== address) return { go: false, note: null };
  if (tooSoon(slidAt, now) || tooSoon(peek.at, now)) return { go: false, note: null };
  if (isMenuScreen(peek.lines)) return { go: false, note: { text: MENU_NOTE, tone: "muted" } };
  if (text.length > REPLY_MAX) return { go: false, note: { text: "That's long for a reply: use Send a message in the Agents list.", tone: "blocked" } };
  if (!here) return { go: false, note: { text: SIDEBAR_NOTE, tone: "muted" } };
  return { go: true, note: null };
}

// Why nothing can be sent from an open Reply whatever its box holds (Send's tooltip then, and its quick answers'),
// or null: a reply on its way, no screen read yet, a menu on it. peek: the screen drawn; busy: askState says so.
export function replyOff({ busy = false, peek = null } = {}) {
  return busy ? "Sending…" : !peek?.ok ? "Its screen shows here first" : isMenuScreen(peek.lines) ? MENU_NOTE : null;
}

// A Reply's quick answers: chips between the screen and the box, one line each, from "quickReplies" in
// ~/.herdr/settings.jsonc (settingsfacts.js reads it into shared "workspaces.settings": at most four lines, an empty
// list for none). A click sends its line through replyPress, as Send does with it in the box; ⌥-click puts it in the
// box (withQuick). QUICK_DEFAULTS: settingsfacts.js QUICK_SETTING's three, until those settings are there.
export const QUICK_DEFAULTS = ["Sounds good", "Follow your recommendations", "Go ahead"];
export const quickReplies = (settings) => (Array.isArray(settings?.quickReplies) ? settings.quickReplies : QUICK_DEFAULTS);
// The box's text with a quick answer added at its end (after a space when something is typed).
export const withQuick = (typed, line) => { const s = String(typed ?? ""); return !s.trim() ? line : /\s$/.test(s) ? s + line : `${s} ${line}`; };
// A chip's tooltip: its whole line (the chip may be cut) and what ⌥ does, or why it's off.
export const quickTip = (line, off, mac = true) => off ?? `${line} · ${mac ? "⌥-click" : "Alt+click"} to add to it first`;
// Which chips may be cut when the line is too narrow for them all (true each): the longest ones, so a short answer
// stays whole beside a long one. Widths are about QUICK_CHAR a character, a capital QUICK_CAP, a wide one (Chinese,
// Japanese, Korean, an emoji, M and W) QUICK_WIDE; room is the bell's (Needs you has more). quickShrink: a chip's
// flex_shrink, at least 1, so a line reckoned too narrow is still cut and never leaves the row.
export const QUICK_H = 22, QUICK_GAP = 5, QUICK_PAD = 8, QUICK_TEXT = 11;
const QUICK_CHAR = 5.6, QUICK_CAP = 7.5, QUICK_WIDE = 11, QUICK_ROOM = 342;
const WIDE = /[MW@\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|[\ud800-\udbff]/;
export const quickShrink = (cut) => (cut ? 100 : 1);
export function quickCuts(lines) {
  const w = lines.map((l) => [...l].reduce((n, c) => n + (WIDE.test(c) ? QUICK_WIDE : /[A-Z]/.test(c) ? QUICK_CAP : QUICK_CHAR), 2 * QUICK_PAD + 2));
  let room = QUICK_ROOM - QUICK_GAP * (lines.length - 1), left = lines.length, whole = -1;
  // The even share, again without the ones that fit in it, until none more does.
  for (const x of [...w].sort((a, b) => a - b)) { if (x > room / left) break; whole = x; room -= x; left -= 1; }
  // All fit by this reckoning: a wider font still cuts the longest first.
  const most = Math.max(...w);
  return w.map((x) => (left ? x > whole : x === most));
}

// The same for Hand to agent on a pull request row (the bell's and Needs you's). pending: askState of a hand already
// asked from this view (null: none). In order: one on its way; within 500 ms of rows moving; the switcher away. A
// second press while a hand is on can't happen here (the row has no button then); one from the other view within the
// same second is the switcher's to refuse (prhands.js: "Already handed to …").
export const HAND_WAIT_MS = 15000;  // a Hand to agent with no answer by then failed (the switcher went)
export const HAND_NOTE_MS = 10000;  // how long a refused hand's why stands in the row's detail
export function handPress({ pending = null, slidAt = 0, here = true, now = Date.now() } = {}) {
  if (pending?.state === "busy") return { go: false, note: null };
  if (tooSoon(slidAt, now)) return { go: false, note: null };
  if (!here) return { go: false, note: { text: SIDEBAR_NOTE, tone: "muted" } };
  return { go: true, note: null };
}
// What a hand row says in its detail's place: the view's own note (the switcher away; a refusal, for HAND_NOTE_MS
// after it came, { text, tone, at }), then its ask still on its way (st: askState; "Handing it to an agent…" while
// the switcher hasn't put a hand up yet), then the hand (handNote), else null (the row's own detail).
export function handDetail({ note = null, st = null, handNote: hn = null, now = Date.now() } = {}) {
  if (note && (note.at == null || now - note.at < HAND_NOTE_MS)) return { text: note.text, tone: note.tone ?? "muted" };
  if (st?.state === "busy" && !hn) return { text: "Handing it to an agent…", tone: "muted" };
  return hn ?? null;
}

// The answers with this one added, those older than ANSWERS_KEEP_MS gone, at most 20.
export function putAnswer(answers, id, entry, now) {
  const kept = Object.entries(obj(answers)).filter(([, v]) => v && now - (v.at ?? 0) < ANSWERS_KEEP_MS).sort((x, y) => (y[1].at ?? 0) - (x[1].at ?? 0)).slice(0, 19);
  return { ...Object.fromEntries(kept), [id]: { ...entry, at: now } };
}

// How many rows a text takes in the command box, its lines wrapped at `cols` characters.
export function codeLines(text, cols = 44) {
  return String(text ?? "").split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / cols)), 0);
}

// The panels' heights, so the popup is as tall as what it draws. Allow: the command box (CODE_LINE a row, at
// most CODE_ROWS rows shown; it scrolls beyond), the folder line, the buttons. Reply: the screen's lines,
// wrapped at PEEK_COLS (PEEK_LINE a row, at most PEEK_ROWS shown; it scrolls beyond; one while it reads), the
// line of quick answers when there are any, the box with Send, the line under it.
export const CODE_LINE = 16, CODE_ROWS = 9, PEEK_LINE = 15;
export const codeBoxHeight = (text) => Math.min(CODE_ROWS, codeLines(text)) * CODE_LINE + 16;
export const allowPanelHeight = (allow) => 8 + codeBoxHeight(allow?.text) + 6 + 18 + 8 + 26;
export const peekBoxHeight = (peek) => Math.max(1, Math.min(PEEK_ROWS, peek?.lines?.length ? codeLines(peek.lines.join("\n"), PEEK_COLS) : 0)) * PEEK_LINE + 12;
export const replyPanelHeight = (peek, quick = false) => 8 + peekBoxHeight(peek) + (quick ? 8 + QUICK_H : 0) + 8 + 28 + 6 + 16;

// What hc said went wrong, in its words: a JSON error's message, else the first line it printed, without its
// "error:" word. At most 200 characters.
export function hcWhy(r) {
  const out = String(r?.stdout ?? "").trim(), err = String(r?.stderr ?? "").trim();
  try { const j = JSON.parse(err || out); const m = j?.error?.message ?? j?.error ?? j?.message; if (m) return String(m).slice(0, 200); } catch { /* plain words */ }
  const line = (err || out).split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return (line.replace(/^error:\s*/i, "") || `hc ended with exit ${r?.code ?? "?"}`).slice(0, 200);
}
