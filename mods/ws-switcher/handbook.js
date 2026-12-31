// Who has a pull request's or a checkout's trouble in hand: one record for the bell and Needs you (ws-switcher's prhands.js), a
// refused Pull in Changes (ws-changes' pullhand.js), a Worktrees row (ws-worktrees) and phones (ws-switcher/phone/trouble.js). Pure: the
// host gives io, so `node --test` can read it. Copied, the same, in those mods (scripts/copies.txt).
//
//   ~/.herdr/hands/<32 hex of the key's SHA-256>.json     0600, its folder 0700
//   { v: 1, key, kinds: [..], ws, at, by: "window" | "phone", state, agent, terminal?, made?, asking?, worked?, since?, number?, card?, act?, win? }
//
// key: "pr:<host/owner/name#n>" (prKey), or "git:<the checkout's real path>" (gitKey) for what has no pull request. Who looks at one asks
//   for both. kinds: checks, changes, conflicts, behind of the first, pull, push, update of the second.
// state: "starting" (an agent is on its way: no terminal yet, or one that isn't an agent yet), "handed" (one was started with it), "sent" (the
//   one that was there was told), "waiting" (the window tells it once it's free), "failed" (nobody has it).
// terminal, made: the agent's session and when that was made: a number alone may be another session's by now.
// since: when it was told, or its terminal made; of a start without one, when it was last seen to go on. worked: it was seen at work since. win: what the window's own rows need besides.
//
// Taking one: swap() puts a record there only when what's there is still what was looked at, so of two presses in the same moment one has
// it and the other is told whose it is. A record that's over (standing() is null) is taken the same way. It's one sh script, under a lock
// of that file alone: without it a third one could take away what a second one had just taken in place of an old one.
//
//   io: { list(dir) -> names, read(path) -> text or null, sh(script, args) -> { code, stdout } }

export const KINDS = ["checks", "changes", "conflicts", "behind", "pull", "push", "update"]; // in the order they're said
export const START_WAIT = 60e3;        // a started agent that isn't an agent by then is asking something before it starts
export const LAUNCH_WAIT = 15 * 60e3;  // a worktree and a launch still under way after this: something hung
export const TAKE_WAIT = 120e3;        // told, and never seen working by then: it's nobody's any more
const MOVED = 60e3;                    // a record from before `made` was kept: its session was there by then

export const handsDir = (home) => `${home}/.herdr/hands`;
// From a pull request's address, or its parts: small letters, as GitHub tells no difference. null: that's none.
export function prKey(url) {
  const m = /^https?:\/\/([^/\s]+)\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)/i.exec(String(url ?? ""));
  return m ? `pr:${`${m[1]}/${m[2]}/${m[3]}`.toLowerCase()}#${Number(m[4])}` : null;
}
// The keys of one pull request, the one it's taken under first: GitHub's own name of it now (url: its address as GitHub gives it), then how a remote here
// calls it (was: { host, repo: "owner/name", number }), for a repo that was renamed goes on answering to its old name. Who looks asks for each of them.
export const prKeys = (url, was = null) => [...new Set([prKey(url), was && prKey(`https://${was.host ?? "github.com"}/${was.repo}/pull/${was.number}`)].filter(Boolean))];
export const gitKey = (path) => (path ? `git:${String(path).replace(/(.)\/+$/, "$1")}` : null);
export const kindsOf = (list) => KINDS.filter((k) => (list ?? []).includes(k));

const ON = new Set(["starting", "handed", "sent", "waiting"]);
// Whether both are the same hand, whatever has been noted on it since.
export const sameHand = (a, b) => Boolean(a && b) && a.key === b.key && a.at === b.at && a.by === b.by && (a.act ?? null) === (b.act ?? null);

// How it stands now, or null when it's over and somebody else may take it: "starting", "waits", "told", "works" or "asks".
//   sessions: the engine's, [{ id, made, live, state ("working", "blocked", another word, or null: no agent), shell (its own shell is in front) }],
//   or null when they aren't known: then it stands as it's written.
export function standing(rec, sessions, now = Date.now()) {
  if (!rec || !ON.has(rec.state)) return null;
  const at = rec.since ?? rec.at ?? 0, s = rec.terminal ? sessionOf(rec, sessions) : null;
  if (rec.state === "starting" && !rec.terminal) return now - at >= LAUNCH_WAIT ? null : "starting";
  if (sessions === null) return rec.asking ? "asks" : { starting: "starting", waiting: "waits" }[rec.state] ?? (rec.worked ? "works" : "told");
  if (!s?.live) return rec.state === "starting" && !s && now - at < START_WAIT && !rec.win?.seenLive ? "starting" : null; // it's listed a moment after it's made
  if (s.shell) return null;
  if (s.state === "working") return "works";
  if (s.state === "blocked") return "asks";
  // A session without an agent: a window says "handed" only of one that was, a phone of one that's still to come.
  if (!s.state) return rec.state === "starting" || (rec.state === "handed" && rec.by === "phone") ? (now - at < START_WAIT ? "starting" : "asks") : null;
  // Its window may be closed, and then nobody tells it any more.
  if (rec.state === "waiting") return now - Math.max(rec.at ?? 0, rec.win?.tried ?? 0) >= TAKE_WAIT ? null : "waits";
  return rec.worked || now - at >= TAKE_WAIT ? null : "told";
}
// The session that has it. One with its number that was made at another time isn't it.
export function sessionOf(rec, sessions) {
  const s = (sessions ?? []).find((x) => String(x.id) === String(rec?.terminal));
  if (!s) return null;
  return (rec.made != null && s.made != null ? rec.made === s.made : !((s.made ?? 0) > (rec.since ?? rec.at ?? 0) + MOVED)) ? s : null;
}

const fits = (r) => Boolean(r) && typeof r === "object" && r.v >= 1 && typeof r.key === "string" && typeof r.state === "string" && Number.isFinite(r.at) && Array.isArray(r.kinds);
function parsed(text) { try { const r = JSON.parse(text); return fits(r) ? r : null; } catch { return null; } }

// $1 the folder, $2 the key, $3 what was there ("": nothing), $4 what's to be there ("": nothing). 1: something else is there, and it's said.
const SWAP = `umask 077
d=$1; h=$(printf %s "$2" | { shasum -a 256 2>/dev/null || sha256sum; } | cut -c1-32)
[ \${#h} -eq 32 ] && mkdir -p "$d" || exit 3
f="$d/$h.json"; l="$d/$h.lock"; t="$d/$h.$$.new"; i=0
until mkdir "$l" 2>/dev/null; do
  i=$((i+1)); [ $i -le 200 ] || exit 3
  if [ $((i%20)) -eq 0 ] && [ -n "$(find "$l" -prune -mmin +1 2>/dev/null)" ]; then mv "$l" "$l.$$" 2>/dev/null && rmdir "$l.$$"; fi
  sleep 0.05
done
bye() { rm -f "$t"; rmdir "$l"; exit "$1"; }
trap 'bye 3' HUP INT TERM
c=; [ ! -f "$f" ] || c=$(cat "$f") || bye 3
[ "$c" = "$3" ] || { printf %s "$c"; bye 1; }
if [ -z "$4" ]; then rm -f "$f" || bye 3; bye 0; fi
printf '%s\\n' "$4" >"$t" || bye 3
if [ -n "$3" ]; then mv -f "$t" "$f"; else ln "$t" "$f"; fi || bye 3
bye 0`;

export class Handbook {
  constructor(io, home) { Object.assign(this, { io, dir: handsDir(home) }); }

  // Every record there is, as { rec, text }. Throws when they can't be read: then nobody can say that nobody has it.
  async all() {
    let names;
    try { names = await this.io.list(this.dir); } catch (e) { if (gone(e)) return []; throw e; }
    const out = [];
    for (const n of names ?? []) {
      if (!/^[0-9a-f]{32}\.json$/.test(n)) continue;
      const text = await this.io.read(`${this.dir}/${n}`), rec = text == null ? null : parsed(text);
      if (rec) out.push({ rec, text: text.trimEnd() });
    }
    return out;
  }
  // Whose hand is on one of these keys now, as { rec, state }, or null.
  async holder(keys, sessions, now = Date.now()) {
    for (const { rec } of await this.all()) { const state = keys.includes(rec.key) ? standing(rec, sessions, now) : null; if (state) return { rec, state }; }
    return null;
  }
  async of(key) { return (await this.all()).find((x) => x.rec.key === key) ?? null; }

  // { ok: true } when `rec` is there now, { ok: false, rec: whose it is } or, when it couldn't be written, { ok: false, rec: null }.
  // over(rec): whether the one that's there is over.
  async take(rec, over) {
    for (let i = 0; i < 5; i++) {
      const had = await this.of(rec.key);
      if (had && !over(had.rec)) return { ok: false, rec: had.rec };
      const r = await this.swap(rec.key, had?.text ?? "", rec);
      if (r.ok) return { ok: true, rec };
      if (r.code !== 1) return { ok: false, rec: null };
      if (!r.rec && !had) await this.swap(rec.key, r.text, null); // one that can't be read is nobody's
    }
    return { ok: false, rec: (await this.of(rec.key))?.rec ?? null };
  }
  // The same hand with more on it: what's there now, or null when it isn't that hand's any more.
  async set(rec, fields) {
    for (let i = 0; i < 5; i++) {
      const had = await this.of(rec.key);
      if (!had || !sameHand(had.rec, rec)) return null;
      const next = tidy({ ...had.rec, ...fields });
      if (JSON.stringify(next) === had.text || (await this.swap(rec.key, had.text, next)).ok) return next;
    }
    return null;
  }
  // It's over. True: it isn't there any more, or it's somebody else's by now.
  async drop(rec) {
    for (let i = 0; i < 5; i++) {
      const had = await this.of(rec.key);
      if (!had || !sameHand(had.rec, rec) || (await this.swap(rec.key, had.text, null)).ok) return true;
    }
    return false;
  }
  async swap(key, was, next) {
    const r = await this.io.sh(SWAP, [this.dir, key, was, next ? JSON.stringify(tidy(next)) : ""]).catch(() => null);
    return { ok: r?.code === 0, code: r?.code ?? null, text: String(r?.stdout ?? ""), rec: r?.code === 1 ? parsed(r.stdout) : null };
  }
}
const gone = (e) => e?.code === "ENOENT" || /no such file|not found|ENOENT|os error 2\b/i.test(String(e?.message ?? e));
const tidy = (r) => Object.fromEntries(Object.entries({ v: 1, ...r }).filter(([, v]) => v !== undefined && v !== null));

// --- the window's hands on a card's pull request (shared "workspaces.prs.hands"), as records and back ---

const OWN = ["key", "at", "taskId", "tab", "startedAt", "seenLive", "tried", "refused", "why"]; // what only its rows read

// h: prhandfacts.js' hand. url: its pull request's. null: that says no pull request.
export function recordOf(h, url, kinds = []) {
  const key = prKey(url);
  if (!key || !h) return null;
  const win = Object.fromEntries(OWN.filter((k) => h[k] !== undefined && h[k] !== null).map((k) => [k, h[k]]));
  return tidy({ key, kinds: kindsOf(kinds), ws: h.ws, at: h.at, by: "window", state: h.state, agent: h.agent, terminal: h.terminal ? String(h.terminal) : null, made: h.made,
    asking: h.asking || null, worked: h.worked || null, since: h.since ?? h.startedAt, number: h.number, card: h.taskId, win });
}
// A record as the window's rows draw it, or null for one without a pull request there. key: that one's key in shared "workspaces.prs".
export function handFrom(rec, key) {
  if (!rec || !key) return null;
  const { win = {}, asking, worked, since, terminal, made, agent } = rec, { v, ...more } = tidy({ asking, worked, since, terminal, made, agent, ...win });
  return { at: rec.at, ...more, key, number: rec.number, ws: rec.ws, taskId: win.taskId ?? rec.card ?? "", state: rec.state, by: rec.by };
}
// What a press hears while somebody has it. state: standing()'s.
export function takenWords(rec, state) {
  const who = String(rec?.agent || "an agent"), from = rec?.by === "phone" ? " from a phone" : "";
  if (state === "asks") return `Already handed${from}: ${who} is asking something in its tab.`;
  if (state === "starting") return `Already handed${from}: ${who} is starting.`;
  if (state === "waits") return `Already handed${from}: ${who} is told once it's free.`;
  return `Already handed to ${who}${rec?.terminal ? ` · ${rec.terminal}` : ""}${from}.`;
}
// Its key in shared "workspaces.prs": the one it was pressed on, else the one with that pull request.
export function prsKeyOf(rec, prs) {
  const all = prs && typeof prs === "object" ? prs : {};
  if (rec?.win?.key && (!all[rec.win.key] || prKey(all[rec.win.key]?.url) === rec.key)) return rec.win.key;
  return Object.keys(all).find((k) => prKey(all[k]?.url) === rec?.key) ?? null;
}
// What a window from before this kept in ~/.herdr/runner/prhands.json, as records. prs: shared "workspaces.prs".
export function oldHands(kept, prs) {
  return Object.values(kept && typeof kept === "object" ? kept : {}).map((h) => (h?.state && h.key ? recordOf(h, prs?.[h.key]?.url) : null)).filter(Boolean);
}
