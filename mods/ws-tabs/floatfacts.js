// A file floating over what you're doing: Files' one-file editor (ws-files, props { file, line,
// single: "window" | "dialog" }) as a window over the layout or a dialog stacked on the asking one.
// The rules shared by the mods that open one (floatfile.js) and by ws-files itself, without
// imports, so `node` can test them. Copied as is into every mod that opens a floating file (ws-files
// and ws-switcher now); the sync script checks the copies are the same.

// The open floating windows (shared "workspaces.files.floating"): overlay id -> { key, path, at }.
// Each window's copy renews `at` every RENEW ms (as the switcher's own heartbeat) and takes its entry
// out when it closes; an entry older than FRESH is a copy that's gone without closing (Herdr quit, a
// reload). A stale entry costs little: the opener falls back to the file's own key.
export const FLOATING = "workspaces.files.floating";
export const RENEW = 5000, FRESH = 15000;

// A window replacing the open one with the same key (Herdr closes that copy and starts the new one
// in the same moment) takes up what the closing copy left within HANDOFF_MS: its unsaved text and cursor.
export const HANDOFF_MS = 1500;

// The close question's discarding answer (a second × or Esc) doesn't count this soon after the question:
// a double-click on ×, or Esc pressed twice in a blink, only asks.
export const CLOSE_CALM = 500;

// A press of × or Esc on an editor with unsaved edits, given when the close question came up (askedAt,
// 0 or null: it isn't up): "ask" puts it up, "wait" does nothing (too soon after it), "drop" closes and
// drops the draft. A clock set back never freezes it: a stamp from the future counts as long ago.
export function closeStep(askedAt, now) {
  if (!askedAt) return "ask";
  const d = now - askedAt;
  return d >= 0 && d < CLOSE_CALM ? "wait" : "drop";
}

// The close question's second line: what the second press that drops the draft is, by what asked.
export function closeAskWords(by) {
  return by === "x" ? "Click × again to close and drop what you typed." : "Press Esc again to close and drop what you typed.";
}

// The line Open in Files opens at: the cursor's (line 1 included) while the editor is in sight (Source,
// Split, a file with no preview); in Preview the editor's cursor isn't what you were looking at: none.
export function filesLine(line, editorShown) {
  return editorShown && Number.isInteger(line) && line > 0 ? line : null;
}

// An Esc that came as Herdr's overlay.close (a dialog's Esc) carries no "held" flag, and Herdr may send it
// again for each repeat of a held key. It counts as a fresh press only when a key was let go since the
// last such press (lastEscAt: when the last one came; upAt: the last key-up seen, on_key_up), or when
// there was none before. Held from the question on, no key-up comes, so its repeats never answer the
// question. If Herdr never passed key-ups, a second Esc would only ever ask (the strip's buttons answer).
export function escFresh(lastEscAt, upAt) {
  if (!lastEscAt) return true;
  return Number.isFinite(upAt) && upAt >= lastEscAt;
}

// A stacked editor closed by Esc (Herdr's action) waits for the key to be let go before it goes, so a held
// key's repeats land on it and never on the dialog under it (which would close with what's typed). The
// key-up closes it; when none comes (Herdr passing no key-up to the mod), it closes UP_CLOSE_WAIT ms after
// the last Esc it saw: each repeat moves that on, so a held key keeps it open until it's let go. 600 ms is
// past the first repeat at macOS' default "Delay until repeat" (about 375 ms) and short enough not to feel slow.
export const UP_CLOSE_WAIT = 600;
export function upCloseDue(lastEscAt, now) {
  const d = now - (Number(lastEscAt) || 0);
  return !(d >= 0 && d < UP_CLOSE_WAIT);
}

// What a close waiting for the key-up does when its moment comes: "close", or "ask" when something was
// typed meanwhile (the editor is unsaved again): the close question goes up instead (Save & close,
// Discard & close), so nothing typed in the wait is closed over without asking.
export function upCloseStep(dirty) {
  return dirty ? "ask" : "close";
}

// What the one-file editors tell whoever cares (shared FLOAT_STAMPS): each save, and each close, of a
// file in a floating editor. A dialog under a stacked editor takes the keyboard back when its own editor
// closes (Herdr gives it to that dialog's frame, not a field) and reads again what was saved; a view
// reads again when a file it shows was saved, whoever opened the editor. One entry per owner and file
// (stampKey), so two editors closing in the same moment (a layout switch closes every window) both
// arrive; entries older than STAMP_KEEP go, at most STAMP_MAX stay. An entry: { owner, path, event:
// "save" | "close", saved, to, at }. owner: the asking copy's own id (floatfile.js openFloating's
// `owner`), null for an editor opened without one. saved: a save landed (a close: in that editor's life).
// to: where the file went when the editor closed by sending it on ("files": Open in Files), else null;
// each asker decides what to do with it (Settings closes itself, so Files is seen).
export const FLOAT_STAMPS = "workspaces.files.stamps";
export const STAMP_KEEP = 30000, STAMP_MAX = 64;

export const stampKey = (owner, path) => `${owner == null ? "" : String(owner)}\n${String(path ?? "")}`;

const okStamp = (e, now) => e && typeof e === "object" && Number.isFinite(e.at) && now - e.at >= 0 && now - e.at < STAMP_KEEP && typeof e.path === "string";

// The stamps with this one added (or put in its key's place), stale and junk ones gone, newest kept.
export function withStamp(map, { owner = null, path, event = "close", saved = false, to = null } = {}, now) {
  const kept = Object.entries(map && typeof map === "object" ? map : {}).filter(([, e]) => okStamp(e, now));
  const entry = { owner: owner == null ? null : String(owner), path: String(path ?? ""), event: event === "save" ? "save" : "close",
    saved: Boolean(saved), to: typeof to === "string" && to ? to : null, at: now };
  const key = stampKey(entry.owner, entry.path);
  const rest = kept.filter(([k]) => k !== key).sort((a, b) => a[1].at - b[1].at).slice(-(STAMP_MAX - 1));
  return Object.fromEntries([...rest, [key, entry]]);
}

// Where a reader starts: what's there when it starts isn't for it (key -> at).
export function stampsStart(map) {
  return Object.fromEntries(Object.entries(map && typeof map === "object" ? map : {}).filter(([, e]) => e && Number.isFinite(e.at)).map(([k, e]) => [k, e.at]));
}

// The stamps new since `seen` (key -> at) that are this reader's: its own editor's (owner), or about a
// file it shows (wants(path), whoever opened that editor). { seen, hits }: seen to keep for next time;
// hits, oldest first, each with mine (its own editor's). A stamp without an owner is never mine.
export function stampsSeen(map, seen, { owner = null, wants = null } = {}) {
  const all = Object.entries(map && typeof map === "object" ? map : {}).filter(([, e]) => e && Number.isFinite(e.at) && typeof e.path === "string");
  const before = seen && typeof seen === "object" ? seen : {};
  const next = {}, hits = [];
  for (const [k, e] of all) {
    next[k] = e.at;
    if (before[k] === e.at) continue;
    const mine = owner != null && e.owner === String(owner);
    if (mine || (typeof wants === "function" && wants(e.path))) hits.push({ ...e, mine });
  }
  hits.sort((a, b) => a.at - b.at);
  return { seen: next, hits };
}

// How long "Saved" shows where the Unsaved pill was, after a save.
export const SAVED_MS = 3000;

// The size Herdr is asked for, in px at zoom 1: a window about 720 × 560, a dialog about 760 × 560.
export const SIZES = { window: { width: 720, height: 560 }, dialog: { width: 760, height: 560 } };
const MIN = { width: 420, height: 300 };

const fresh = (e, now) => e && typeof e === "object" && typeof e.at === "number" && now - e.at >= 0 && now - e.at < FRESH;
const entries = (reg, now) => Object.entries(reg && typeof reg === "object" ? reg : {}).filter(([, e]) => fresh(e, now) && typeof e.key === "string" && typeof e.path === "string");

// The open window showing that file now ({ id, key }), or null.
export function windowFor(path, reg, now) {
  const hit = entries(reg, now).find(([, e]) => e.path === path);
  return hit ? { id: hit[0], key: hit[1].key } : null;
}

// The window key for a file: "ws-files:<path>", which Herdr uses to remember where it was dropped
// (opening that key again replaces the open window, in its place). A window that followed a preview
// link keeps the key it was opened with, so when that key is taken by a window showing another file,
// the next free "#2", "#3"… is used, never replacing that other window.
export function floatKey(path, reg, now) {
  const taken = new Map(entries(reg, now).map(([, e]) => [e.key, e.path]));
  const base = `ws-files:${path}`;
  for (let i = 1; i < 100; i++) {
    const key = i === 1 ? base : `${base}#${i}`;
    if (!taken.has(key) || taken.get(key) === path) return key;
  }
  return `${base}#${now}`;
}

// The registry with this window's entry (stale ones pruned).
export function withFloating(reg, id, entry, now) {
  const out = Object.fromEntries(entries(reg, now).filter(([k]) => k !== id));
  out[id] = { key: entry.key, path: entry.path, at: now };
  return out;
}

// The registry without this window (stale ones pruned).
export function withoutFloating(reg, id, now) {
  return Object.fromEntries(entries(reg, now).filter(([k]) => k !== id));
}

// Whether this window's entry needs writing: missing, another file, or due for renewal.
export function renewDue(reg, id, entry, now) {
  const e = reg && typeof reg === "object" ? reg[id] : null;
  if (!e || e.key !== entry.key || e.path !== entry.path || typeof e.at !== "number") return true;
  const d = now - e.at;
  return !(d >= 0 && d < RENEW);
}

// What a closing copy left for the one replacing it (kept: { key, path, text, snapshot, dirty, sel,
// mode, at }), when it's for this key and file and only just left. Else null.
export function takeHandoff(kept, key, path, now) {
  if (!kept || typeof kept !== "object" || kept.key !== key || kept.path !== path) return null;
  const d = now - (kept.at ?? -Infinity);
  return d >= 0 && d < HANDOFF_MS ? kept : null;
}

// Where the cursor goes in a file that says nothing yet (only comments and blank lines, as a
// starter does): its last line, below the comment, so it opens in Source ready to write (a line
// sends Markdown to Source). A file with words of its own: null (Files opens it as it likes).
export function editLine(text) {
  const t = String(text ?? "").replace(/\r\n?/g, "\n");
  if (t.replace(/<!--[\s\S]*?(?:-->|$)/g, "").trim()) return null;
  return t.split("\n").length;
}

// Where the cursor goes in a file just made from its starter: the line under the comment the starter
// opens with (the Herdr guide's is followed by the guide itself), so it opens in Source there. A
// starter that doesn't open with a comment: null.
export function madeLine(text) {
  const t = String(text ?? "").replace(/\r\n?/g, "\n");
  const m = /^\s*<!--[\s\S]*?-->/.exec(t);
  if (!m) return null;
  const lines = t.split("\n").length, at = t.slice(0, m.index + m[0].length).split("\n").length + 1;
  return Math.min(at, lines);
}

// The size to ask Herdr for: SIZES[kind], made smaller to fit the app's window when that's known
// (est: { width, height } in px at zoom 1, either may be null), with a margin, never under MIN.
// Herdr centres a window or dialog and doesn't shrink it, so one bigger than the app would have its
// title bar (and ×) off screen.
export function floatSize(kind, est) {
  const want = SIZES[kind] ?? SIZES.window;
  const fit = (n, room, min) => (Number.isFinite(room) && room > 0 ? Math.max(min, Math.min(n, Math.floor(room * 0.92))) : n);
  return { width: fit(want.width, est?.width, MIN.width), height: fit(want.height, est?.height, MIN.height) };
}

// Files as a whole floating as a window (ws-files props.browser: the tree and the open file, over the
// terminals): one window for all of it, so Herdr remembers where it was dropped and a second Cmd-click
// opens it again in its place (the closing copy hands its folder, file and draft to the new one).
export const BROWSER_KEY = "ws-files:browser";
// Its size: 82% of the app window, at least 720 x 520, never over 92% of the window (that wins over the
// least, so its title bar and its buttons stay on screen). est as floatSize's; unknown sides get the
// fallback (a window of about 1340 x 880).
export const BROWSER = { share: 0.82, max: 0.92, min: { width: 720, height: 520 }, fallback: { width: 1100, height: 720 } };
export function browserSize(est) {
  const side = (room, min, fallback) => {
    if (!(Number.isFinite(room) && room > 0)) return fallback;
    return Math.max(1, Math.min(Math.floor(room * BROWSER.max), Math.max(min, Math.round(room * BROWSER.share))));
  };
  return { width: side(est?.width, BROWSER.min.width, BROWSER.fallback.width), height: side(est?.height, BROWSER.min.height, BROWSER.fallback.height) };
}

// The app window's size when Herdr's viewport_size() can't be read (floatfile.js appSize): pane headers (shared "workspaces.pane.bounds",
// written by ws-pane, px at zoom 1) reach the right edge of the terminals, so the widest of them gives
// the width. Nothing a mod sees spans the window's height: that stays null (Herdr's windows are rarely
// under 600 px tall). Null width when no pane has said where it is.
export function estimateWindow(bounds) {
  let right = 0;
  for (const b of Object.values(bounds && typeof bounds === "object" ? bounds : {})) {
    const r = Number(b?.x) + Number(b?.w);
    if (Number.isFinite(r) && r > right) right = r;
  }
  return { width: right > 0 ? right + 8 : null, height: null };
}

// A path as ~/… under home.
export function tildePath(path, home) {
  const p = String(path ?? ""), h = String(home ?? "").replace(/\/+$/, "");
  return h && (p === h || p.startsWith(`${h}/`)) ? `~${p.slice(h.length)}` : p;
}

// The title bar's words for a file: its name, and its folder as ~/…/ (dimmed, cut from the left).
export function titleParts(abs, home) {
  const p = String(abs ?? "").replace(/\/+$/, "");
  const i = p.lastIndexOf("/");
  const name = i >= 0 ? p.slice(i + 1) : p;
  const dir = i >= 0 ? tildePath(p.slice(0, i) || "/", home) : "";
  return { name, dir: dir ? (dir.endsWith("/") ? dir : `${dir}/`) : "" };
}

// The ask for Files (shared "workspaces.files.open", which the switcher's sidebar copy drains): the
// file beside the shown terminal, at that line (null: none). Files pins itself to the file's folder.
export function filesAsk(path, line, now, id) {
  return { id, path, isDir: false, line: Number.isInteger(line) && line > 0 ? line : null, col: null, on: null, placement: "beside", root: null, at: now };
}

// The ask list: newest last, none older than 15 s, 64 at most, as every other mod pushes to it.
export function pushAsk(queue, ask, now) {
  const list = (Array.isArray(queue) ? queue : []).filter((a) => a && typeof a === "object" && now - (a.at ?? 0) < 15000);
  return [...list, ask].slice(-64);
}

// The switcher's sidebar copy isn't running (shared "workspaces.switcher.alive" missing or older than
// 15 s): nobody would take an ask for Files.
export function switcherAway(alive, now) {
  return !alive || !(now - Number(alive.at) >= 0 && now - Number(alive.at) <= 15000);
}
