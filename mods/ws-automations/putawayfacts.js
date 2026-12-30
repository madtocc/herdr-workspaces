// What's put away in Needs you: the rules, for the screen (ws-inbox), herdr-ws-inbox, the bell and the
// switcher, so they agree. No imports, so `node` can test it. Copied, the same, in ws-switcher, ws-inbox
// and ws-notifications (scripts/copies.txt).
//
// It's kept in ~/.herdr/needs-you.jsonl, a log of one JSON line per act, folded by reading it (the last
// line for a thing wins). Several programs write it and no lock holds between them, so it is only ever
// appended to:
//   { act: "put", ws, key, how: "later"|"archive", at, section, title, sign, file? }   Not now, Archive
//   { act: "back", ws, key, at }                                                     Bring back
//     (file: a card's, a spec's or a decision's, to tell that it's gone, or a pull request's card.
//     list: when the list a check's, a script's or a pull request's row was drawn from was written, on a Not now)
//   { act: "over", ws, key, of, at, why: "changed"|"left" }   a Not now (the put made at `of`) is used up:
//         the thing shows again for good (it changed), or it stopped waiting, so its next time shows
//   { act: "archive-ws", ws, at } / { act: "back-ws", ws, at }   a whole workspace archived, and back
//   { act: "forget", ws, at }   the workspace was deleted or made anew: nothing of it is hidden
//   { act: "dismiss", ws, key, at, since?, turn? }   a phone closed an agent's question or a run, as a press
//         in the bell does (key: the bell's own key; since, turn: the agent's status time and finished turns
//         then, which say which question it was). Everybody who reads the bell's log counts it while that
//         question stands (notif.js takeCloses), and the window takes it into the log
// A line that doesn't parse is skipped. A file that can't be read, or has no line that parses, is
// `broken`: nothing is hidden, and nothing more is written into it.
//
// Only specs and decisions, cards in Review, checks and scripts to allow and pull requests are ever hidden
// in it. An agent's question and a run have the bell's own dismiss instead.

export const LOG_FILE = ".herdr/needs-you.jsonl";
export const CHANGED_KEY = "workspaces.needsyou.changed"; // { at }: something was appended just now
export const BELL_KEY = "workspaces.needsyou.bell";       // what the bell leaves out, for its list's first frame
export const BROKEN_WHY = "What's hidden can't be read (~/.herdr/needs-you.jsonl).";
const WRITE_WHY = "That couldn't be saved (~/.herdr/needs-you.jsonl).";
const EXEC_MOST = 8 * 1024 * 1024; // what exec keeps of a command's output
const ARGS_MOST = 20000;           // characters of lines per command (Windows takes 32,767 in all)

// The sections whose rows are kept in the log, and those an archived workspace hides.
const KEPT = ["specs", "review", "allow", "prs"];
const OF_WORKSPACE = ["specs", "review"];
// How old the list of checks and scripts is, and that of pull requests, is known by when whoever runs the automations
// (the background runner, else a window) wrote them, never by the file they're in: a window saves the lists it kept along
// with all else. Shared keys, copied with the lists (the runner's state.json: automationsAt, prsAt). One rule for the
// phone's part, the watcher (putawaywatch.js) and Needs you's screen.
export const LIST_AT = { allow: "workspaces.automations.at", prs: "workspaces.prs.at" };
export const listTimes = (read) => ({ allow: read(LIST_AT.allow) ?? null, prs: read(LIST_AT.prs) ?? null });
// The time a writer says next: never one that isn't later than its last, or a newer list would look older once the
// clock was set back.
export const nextListTime = (last, now = Date.now()) => (Number.isFinite(last) ? Math.max(now, last + 1) : now);
// Whether a list can say anything about a Not now (its put line: at, list): one written after the list its row was drawn
// from, so what changed before the press counts too. A line that doesn't say which that was goes by the press: one
// written since. Never one whose age isn't known.
export const writtenSince = (times, section, { at, list }) => {
  const t = times?.[section];
  return typeof t === "number" && (typeof list === "number" ? t > list : t >= at);
};
// A pull request's labels (prfacts.js) with which it needs nothing from you: it stopped waiting.
const NEEDS_NOTHING = ["Ready to merge", "Merged", "Closed", "Needs a review"];
// A close in the bell lasts this long (notif.js EXPIRE_MS), so a phone's does too.
const CLOSE_MS = 7 * 86400000;

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const arr = (v) => (Array.isArray(v) ? v : []);
const markKey = (ws, key) => `${ws}\n${key}`;
// Which question a close was pressed on, as far as its line says.
const saidOf = ({ since, turn }) => ({ ...(typeof since === "number" && { since }), ...(typeof turn === "number" && { turn }) });

// anew: the things whose Not now ended because they changed, and when (a phone rings for them again).
export const emptyState = () => ({ broken: false, marks: {}, archived: {}, closed: {}, anew: {}, seen: {} });
export const brokenState = () => ({ ...emptyState(), broken: true });

// --- reading ---

// Folds one line into the state (which it changes).
function fold(state, l) {
  if (typeof l.ws !== "string" || typeof l.at !== "number") return;
  const k = typeof l.key === "string" ? markKey(l.ws, l.key) : null;
  if (l.act === "put" && k && (l.how === "later" || l.how === "archive") && KEPT.includes(l.section)) { state.marks[k] = l; delete state.anew[k]; }
  else if (l.act === "back" && k) { delete state.marks[k]; delete state.anew[k]; }
  else if (l.act === "over" && k) { const m = state.marks[k]; if (m && m.how === "later" && m.at === l.of) { delete state.marks[k]; if (l.why === "changed") state.anew[k] = l.at; } }
  else if (l.act === "dismiss" && typeof l.key === "string") state.closed[l.key] = { at: l.at, ...saidOf(l) };
  else if (l.act === "runs-seen") state.seen[l.ws] = Math.max(l.at, state.seen[l.ws] ?? 0);
  else if (l.act === "archive-ws") state.archived[l.ws] = l.at;
  else if (l.act === "back-ws" || l.act === "forget") {
    delete state.archived[l.ws];
    for (const [key, m] of Object.entries(state.marks)) if (m.ws === l.ws && (l.act === "forget" || OF_WORKSPACE.includes(m.section))) delete state.marks[key];
  }
}

const parsed = (line) => { try { const l = JSON.parse(line); return l && typeof l === "object" ? l : null; } catch { return null; } };

// The file's text -> the state. null (no file): nothing is hidden. The same text again is the same state, not
// parsed again: it's read every second. Nobody changes a state given out (withLines copies).
let last = { text: null, state: null };
export function parseLog(text) {
  if (text === null || text === undefined) return emptyState();
  if (text !== last.text) last = { text, state: parseText(text) };
  return last.state;
}
function parseText(text) {
  const state = emptyState();
  let lines = 0, read = 0;
  for (const raw of String(text).split("\n")) {
    if (!raw.trim()) continue;
    lines++;
    const l = parsed(raw);
    // (A line of an act this version doesn't know still parses: it's no damaged file.)
    if (l) { read++; fold(state, l); }
  }
  return lines && !read ? brokenState() : state;
}

// The state with lines just written folded in, for a screen that shows a press at once.
export function withLines(state, lines) {
  const out = { broken: Boolean(state?.broken), marks: { ...obj(state?.marks) }, archived: { ...obj(state?.archived) }, closed: { ...obj(state?.closed) }, anew: { ...obj(state?.anew) }, seen: { ...obj(state?.seen) } };
  for (const raw of arr(lines)) { const l = parsed(raw); if (l) fold(out, l); }
  return out;
}

// The state from the file, for a mod: readTextFile answers null without a file and fails past 1 MiB, so a
// longer one (or one it can't read) is asked of cat, which says which of the two it is.
export async function readState({ readTextFile, exec, file }) {
  try { return parseLog(await readTextFile(file)); } catch { /* too long for it, or unreadable */ }
  try {
    const r = await exec("sh", ["-c", '[ -e "$1" ] || exit 0; [ -f "$1" ] && cat "$1"', "sh", file], { timeout: 10000 });
    return r.code === 0 && r.stdout.length < EXEC_MOST ? parseLog(r.stdout) : brokenState();
  } catch { return brokenState(); }
}

// --- writing ---

// The lines go into a file of this writer's own, then one cat appends it: a single append however long they
// are, so two writers never cut each other's lines (one printf per line was cut up past about 1 KB). The newline
// in front of each keeps a line that a stopped writer left half from taking the next one with it.
const APPEND = 'f=$1; shift; if [ -e "$f" ]; then [ -f "$f" ] && [ -r "$f" ] || exit 3; fi; mkdir -p "${f%/*}" || exit 4; t=$f.$$.tmp; : >"$t" || exit 5; for l; do printf \'\\n%s\\n\' "$l" >>"$t" || { rm -f "$t"; exit 5; }; done; cat "$t" >>"$f"; r=$?; rm -f "$t"; [ $r = 0 ] || exit 5';

// Paths or lines in groups that each fit one command.
function batched(list) {
  const out = [];
  let size = ARGS_MOST;
  for (const l of arr(list)) {
    if (size + l.length > ARGS_MOST) { out.push([]); size = 0; }
    out[out.length - 1].push(l);
    size += l.length;
  }
  return out;
}

// Appends lines and tells the others. { ok, why }: why is what a row says when it failed.
export async function write({ exec, setShared, file }, lines, state = null) {
  if (state?.broken) return { ok: false, why: BROKEN_WHY };
  const batches = batched(lines);
  try {
    for (const b of batches) {
      const r = await exec("sh", ["-c", APPEND, "sh", file, ...b], { timeout: 10000 });
      if (r.code !== 0) return { ok: false, why: r.code === 3 ? BROKEN_WHY : WRITE_WHY };
    }
  } catch { return { ok: false, why: WRITE_WHY }; }
  if (batches.length) setShared?.(CHANGED_KEY, { at: Date.now() });
  return { ok: true, why: null };
}

// --- things and their signs ---

// A short mark for a text (FNV-1a and its length): no source text is kept.
export function hashOf(text) {
  const s = String(text ?? "");
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${h.toString(36)}.${s.length}`;
}
const clip = (v) => { const t = String(v ?? "").replace(/\s+/g, " ").trim(); return t.length > 200 ? `${t.slice(0, 199)}…` : t; };

// A thing is its head (which it is: cheap, for every row at every draw) and its sign (how it is now, hashed:
// only for a row that has a Not now, and for a press).

// A bell row (notif.js buildItems) as a thing's head, or null: a check or script to allow, or a card's pull
// request.
function bellHead(it) {
  const a = it?.allow;
  if (a) {
    if (typeof a.text !== "string" || !a.name) return null;
    return { section: "allow", ws: a.ws ?? "*", key: `allow:${a.name}:${a.part}`, title: `${a.name}'s ${a.part}` };
  }
  // prn:<card file>:<label>:<number>
  const id = String(it?.id ?? "");
  if (!id.startsWith("prn:")) return null;
  const parts = id.slice(4).split(":");
  const number = parts.pop(), file = parts.slice(0, -1).join(":");
  return { section: "prs", ws: it.ws ?? "*", key: `pr:${file}#${number}`, file, title: it.title };
}
// Hashing is the dear part of a draw with many Not nows, so it's done once: an item is made anew by each read
// (and by a tick), never changed in place, and its sign is kept with it. The bell's rows are made anew at each
// draw, so a script's hash is kept by its text.
const signs = new WeakMap();
const scripts = new Map();
function scriptHash(text) {
  let h = scripts.get(text);
  if (h === undefined) { if (scripts.size >= 200) scripts.clear(); scripts.set(text, h = hashOf(text)); }
  return h;
}
const bellSign = (it) => (it.allow ? { t: scriptHash(it.allow.text) } : { l: String(it.id).split(":").at(-2) });
export function bellThing(it) {
  const h = bellHead(it);
  return h ? { ...h, sign: bellSign(it) } : null;
}

// One of Needs you's rows (inboxfacts.js) as a head: { section, ws, key, title, file? }, or null for a row
// that isn't kept here.
function headOf(section, item) {
  if (!item) return null;
  if (section === "allow") return bellHead(item.bell);
  if (section === "prs") { const h = bellHead(item.bell); return h ? { ...h, title: item.title ? `PR #${item.number} ${item.title}` : `PR #${item.number}` } : null; }
  if (!item.workspace || (section !== "specs" && section !== "review")) return null;
  return { section, ws: item.workspace, key: item.key, title: section === "specs" ? item.title || item.id : item.title, ...(item.file ? { file: item.file } : {}) };
}
// Its sign. A step that didn't work counts by its day and words (f), and by what was said with it (n: beside
// f, so that a Not now written without it doesn't come back by itself).
function signOf(section, item) {
  if (section === "allow" || section === "prs") return bellSign(item.bell);
  let sign = signs.get(item);
  if (!sign) signs.set(item, sign = newSign(section, item));
  return sign;
}
function newSign(section, item) {
  if (section === "specs") return { r: item.reason, ...(item.reason === "hand_checks" ? { n: item.count } : {}), ...(item.questions ? { q: item.questions } : {}) };
  const steps = arr(item.toTryItems);
  const failing = steps.filter((x) => x.failed && !x.checked);
  return { s: steps.map((x) => hashOf(x.text)), f: failing.map((x) => hashOf(`${x.failed.day}|${x.text}`)),
    n: failing.map((x) => hashOf(`${x.failed.day}|${x.text}|${x.failed.said ?? ""}`)) };
}
export function thingOf(section, item) {
  const h = headOf(section, item);
  return h ? { ...h, sign: signOf(section, item) } : null;
}

// What a row can be asked: Not now ("later") and Archive. blocked: the bell's own dismiss, not the log.
export const howFor = (section) => (KEPT.includes(section) ? ["later", "archive"] : section === "blocked" ? ["later"] : []);

// Something in now that was hasn't, counting repeats.
function added(was, now) {
  const left = new Map();
  for (const x of arr(was)) left.set(x, (left.get(x) ?? 0) + 1);
  return arr(now).some((x) => { const n = left.get(x) ?? 0; left.set(x, n - 1); return n < 1; });
}

// Whether a thing differs, in a way that counts, from how it was when Not now was pressed: another reason
// (which is another status), a new question, more checks by hand; a new To try step or one newly marked as
// not working; another text to allow; another need of a pull request. Ticks, answers and other edits don't.
export function changed(section, was, now) {
  const a = obj(was), b = obj(now);
  if (section === "specs") return a.r !== b.r || Boolean(a.q && b.q && added(a.q, b.q)) || (b.n ?? 0) > (a.n ?? 0);
  if (section === "review") return added(a.s, b.s) || added(a.f, b.f) || Boolean(a.n) && added(a.n, b.n);
  if (section === "allow") return a.t !== b.t;
  if (section === "prs") return a.l !== b.l;
  return false;
}

const usedUp = (mark, why, now) => JSON.stringify({ act: "over", ws: mark.ws, key: mark.key, of: mark.at, at: now, why });

// --- what's shown and what's hidden ---

// sections: Needs you's seven (inboxfacts.js), already scoped; state: the folded log; ids, all: the scope
// (which archived workspaces are listed). ->
//   shown   the seven sections without what's hidden        counts, total   theirs
//   hidden  { things: [{ section, ws, key, title, how, at, item }], newest first
//             workspaces: [{ ws, at, count, things: [{ section, ws, key, title, item }] }],
//             count: every hidden thing that still waits }
//   over    lines to write(): what was Not now and has changed, so that it stays shown
// listAt: listTimes(), for rows of checks and pull requests made of the published lists. A list no newer than what a
// Not now was pressed on (writtenSince) can't say that anything has changed, so what's put away stays hidden by it.
// null: nothing to judge by.
export function view(sections, state, { ids = [], all = true, now = Date.now(), listAt = null } = {}) {
  const st = state ?? emptyState();
  const shown = {}, things = [], over = [];
  const workspaces = Object.entries(obj(st.archived)).filter(([ws]) => all || arr(ids).includes(ws))
    .map(([ws, at]) => ({ ws, at, count: 0, things: [] })).sort((a, b) => b.at - a.at);
  for (const [section, list] of Object.entries(obj(sections))) {
    shown[section] = arr(list).filter((item) => {
      const t = headOf(section, item);
      if (!t) return true;
      const entry = { section, ws: t.ws, key: t.key, title: t.title, item };
      const whole = OF_WORKSPACE.includes(section) && Object.hasOwn(obj(st.archived), t.ws);
      if (whole) {
        const w = workspaces.find((x) => x.ws === t.ws);
        if (w) { w.things.push(entry); w.count++; }
        return false;
      }
      const m = obj(st.marks)[markKey(t.ws, t.key)];
      if (!m) return true;
      const old = listAt !== null && (section === "allow" || section === "prs") && !writtenSince(listAt, section, m);
      if (m.how === "later" && !old && changed(section, m.sign, signOf(section, item))) { over.push(usedUp(m, "changed", now)); return true; }
      things.push({ ...entry, how: m.how, at: m.at });
      return false;
    });
  }
  things.sort((a, b) => b.at - a.at);
  const counts = Object.fromEntries(Object.entries(shown).map(([k, v]) => [k, v.length]));
  return { shown, counts, total: Object.values(counts).reduce((a, b) => a + b, 0), over,
    hidden: { things, workspaces, count: things.length + workspaces.reduce((n, w) => n + w.count, 0) } };
}

// The bell's rows without the checks, scripts and pull requests that are put away.
export function bellShown(items, state) {
  const marks = obj(state?.marks);
  return arr(items).filter((it) => {
    const t = bellHead(it);
    const m = t && marks[markKey(t.ws, t.key)];
    return !m || (m.how === "later" && changed(t.section, m.sign, bellSign(it)));
  });
}

// --- an agent's or a run's close from a phone ---

// The closes of the last week, which notif.js takeCloses counts into the bell's log: { key: { at, since?, turn? } }.
export function closes(state, now = Date.now()) {
  return Object.fromEntries(Object.entries(obj(state?.closed)).filter(([, c]) => now - c.at < CLOSE_MS));
}
export const closeLine = ({ ws, key, since, turn }, now = Date.now()) => JSON.stringify({ act: "dismiss", ws, key, at: now, ...saidOf({ since, turn }) });

// --- the runs a person has looked at ---

// { act: "runs-seen", ws, at }: the runs of a workspace's automations that ended until then were looked at, on the Automations screen
// or on a phone: one mark for both. Without such a line nothing is known to be new, and the first look makes one.
export const seenLine = (ws, at) => JSON.stringify({ act: "runs-seen", ws, at });
// When they were looked at last, or null.
export const seenOf = (state, ws) => (Object.hasOwn(obj(state?.seen), ws) ? state.seen[ws] : null);
// Since when a run may be new: when it ended, or was held or missed.
export const endedAt = (r) => r?.closed ?? r?.finishedAt ?? r?.turnDone ?? r?.at ?? 0;
// The lines of a look at these runs until `upto`: one for each workspace where a run is newer than its last one, or has none yet.
export const seenLines = (state, runs, ids, upto) => ids.filter((ws) => { const had = seenOf(state, ws); return had === null || (had < upto && arr(runs).some((r) => r?.ws === ws && endedAt(r) > had && endedAt(r) <= upto)); }).map((ws) => seenLine(ws, upto));

// --- the lines of a press ---

// Not now or Archive on a row, with the item as it was drawn: what changed since then shows again. listAt: listTimes()
// as it was when the row was drawn, of which a Not now on a check, a script or a pull request keeps its list's.
export function putLines(section, item, how, now = Date.now(), listAt = null) {
  const t = thingOf(section, item);
  if (!t || (how !== "later" && how !== "archive")) return [];
  const list = how === "later" ? listAt?.[section] : null;
  return [JSON.stringify({ act: "put", ws: t.ws, key: t.key, how, at: now, section, title: clip(t.title), sign: t.sign, ...(t.file ? { file: t.file } : {}), ...(typeof list === "number" && { list }) })];
}
// Bring back on a thing under Hidden ({ ws, key }).
export const backLines = (thing, now = Date.now()) => [JSON.stringify({ act: "back", ws: thing.ws, key: thing.key, at: now })];
// A whole workspace. Not now: its specs, decisions and cards that wait now (sections: the rows as the screen
// has them), leaving what's archived archived. Archive: those and what comes later.
export function workspaceLines(state, sections, ws, how, now = Date.now()) {
  if (how === "archive") return [JSON.stringify({ act: "archive-ws", ws, at: now })];
  return OF_WORKSPACE.flatMap((section) => arr(obj(sections)[section])
    .filter((item) => item.workspace === ws && obj(state?.marks)[markKey(ws, item.key)]?.how !== "archive")
    .flatMap((item) => putLines(section, item, "later", now)));
}
// Bring back on an archived workspace: what of its specs, decisions and cards was put away one by one too.
export const workspaceBackLines = (ws, now = Date.now()) => [JSON.stringify({ act: "back-ws", ws, at: now })];
export const forgetLines = (ws, now = Date.now()) => [JSON.stringify({ act: "forget", ws, at: now })];
export const hasWorkspace = (state, ws) => Object.hasOwn(obj(state?.archived), ws) || Object.values(obj(state?.marks)).some((m) => m.ws === ws);

// --- what a read says is used up, for the screen and for the watcher (putawaywatch.js, with no screen open) ---

export const laterMarks = (state, section) => Object.values(obj(state?.marks)).filter((m) => m.how === "later" && m.section === section && !Object.hasOwn(obj(state?.archived), m.ws));

// A card's Not now, from a look at its file: item: the card as a Review row, or null when it's read and
// isn't in Review.
export function overCard(mark, item, now = Date.now()) {
  if (!item) return usedUp(mark, "left", now);
  const t = thingOf("review", item);
  return t && changed("review", mark.sign, t.sign) ? usedUp(mark, "changed", now) : null;
}
// Specs' and decisions' Not nows of one workspace, from a read that worked: items: specItems; known: the
// keys of every spec and decision that was read. One that's known and isn't waiting has left. One that isn't
// known says nothing here (lookAway).
export function overSpecs(marks, items, known, now = Date.now()) {
  return arr(marks).flatMap((m) => {
    const item = arr(items).find((x) => x.key === m.key);
    if (!item) return known.has(m.key) ? [usedUp(m, "left", now)] : [];
    const t = thingOf("specs", item);
    return t && changed("specs", m.sign, t.sign) ? [usedUp(m, "changed", now)] : [];
  });
}
// Where a mark's thing lies: its card's or decision's file; a spec's own folder.
const placeOf = (m) => (m.key.startsWith("spec:") ? m.file.slice(0, m.file.lastIndexOf("/")) : m.file);
// Which of these ($2…) aren't in their folder, of the folders that can be listed (one that's away says nothing)
// and, with $1, that really lie in that folder.
const ABSENT = 'w=$1; shift; if [ -n "$w" ]; then w=$(cd "$w" 2>/dev/null && pwd -P) || exit 0; fi; for p; do d=${p%/*}; if [ -d "$d" ] && ls "$d" >/dev/null 2>&1; then if [ -n "$w" ]; then r=$(cd "$d" && pwd -P); case $r/ in "$w"/*) ;; *) continue ;; esac; fi; [ -e "$p" ] || printf \'%s\\n\' "$p"; fi; done';
// The Not nows whose thing a read didn't find. It left when its folder can be listed and it isn't in it, two
// looks in a row. missed: what the look before this one returned. within: only what lies in this folder can
// have left. -> { lines, missed }
async function lookAway({ exec, marks, missed, within = "", now }) {
  const away = arr(marks).filter((m) => typeof m.file === "string");
  const absent = new Set();
  try {
    for (const paths of batched(away.map(placeOf))) {
      const r = await exec("sh", ["-c", ABSENT, "sh", within, ...paths], { timeout: 10000 });
      if (r.code === 0) for (const p of r.stdout.split("\n")) absent.add(p);
    }
  } catch { /* nothing known to be gone */ }
  const lines = [], next = new Set();
  for (const m of away) {
    if (!absent.has(placeOf(m))) continue;
    const id = `${markKey(m.ws, m.key)}\n${m.at}`;
    next.add(id);
    if (missed?.has(id)) lines.push(usedUp(m, "left", now));
  }
  return { lines, missed: next };
}
// Cards' Not nows, from a look at each one's file. textOf(mark): the text; null: there's no such file;
// undefined: it couldn't be read. findCard(mark), asked only for a file that isn't there: the text of the card
// with its key under another name; null: there's none; undefined: it couldn't look. cardOf(mark, text):
// inboxfacts.js cardNow. -> { lines, missed }
export async function lookAtCards({ exec, marks, textOf, findCard, cardOf, missed, now = Date.now() }) {
  const lines = [], gone = [];
  for (const m of arr(marks)) {
    let text = await textOf(m);
    if (text === null) text = await findCard(m);
    if (text === null) { gone.push(m); continue; }
    if (text === undefined) continue;
    const item = cardOf(m, text);
    const line = item === undefined ? null : overCard(m, item || null, now);
    if (line) lines.push(line);
  }
  const away = await lookAway({ exec, marks: gone, missed, now });
  return { lines: [...lines, ...away.lines], missed: away.missed };
}
// One workspace's specs' and decisions', from a read of both lists (dec, sp: herdr-ws-spec's --json; items:
// specItems of them). One whose file can't be read stays. One the read doesn't have left only if it lay in the
// workspace's own folder (own): one in a repo isn't listed while its checkout is on another branch. null: the
// read didn't work, so it says nothing.
export async function lookAtSpecs({ exec, marks, dec, sp, items, own, missed, now = Date.now() }) {
  if (!dec || dec.on === false || !Array.isArray(dec.decisions) || !sp || sp.on === false || !Array.isArray(sp.specs)) return null;
  const listed = [...dec.decisions.filter(Boolean).map((d) => [`decision:${d.id}`, d]), ...sp.specs.filter(Boolean).map((s) => [`spec:${s.id}`, s])];
  const known = new Set(listed.map(([key]) => key)), unread = new Set(listed.filter(([, x]) => x.error).map(([key]) => key));
  const readable = arr(marks).filter((m) => !unread.has(m.key));
  const away = await lookAway({ exec, marks: own ? readable.filter((m) => !known.has(m.key)) : [], within: own, missed, now });
  return { lines: [...overSpecs(readable, items, known, now), ...away.lines], missed: away.missed };
}
// A check's or script's, from the automations as the runner publishes them ({ ws: [automation] } and the
// global ones): another text, or allowed. An automation that isn't listed says nothing.
// fresh(mark): whether the list is newer than what the Not now was pressed on (writtenSince). Another says nothing.
export function overAllow(state, automations, global, now = Date.now(), fresh = () => true) {
  return laterMarks(state, "allow").filter(fresh).flatMap((m) => {
    const [, name, part] = m.key.split(":");
    const a = arr(m.ws === "*" ? global : obj(automations)[m.ws]).find((x) => x?.name === name);
    const text = a ? (part === "script" ? a.body : a.check) : null;
    if (typeof text !== "string" || !text) return [];
    if (changed("allow", m.sign, { t: hashOf(text) })) return [usedUp(m, "changed", now)];
    return (part === "script" ? a.scriptAllowed === true : a.allowed === true) ? [usedUp(m, "left", now)] : [];
  });
}
// A pull request's, from workspaces.prs: another need, or none. What GitHub doesn't say, says nothing.
export function overPrs(state, prs, needs, now = Date.now(), fresh = () => true) {
  return laterMarks(state, "prs").filter(fresh).flatMap((m) => {
    const e = obj(prs)[m.file];
    if (!e || e.waking || !m.key.endsWith(`#${e.number ?? ""}`)) return [];
    if (NEEDS_NOTHING.includes(e.label)) return [usedUp(m, "left", now)];
    return needs.includes(e.label) && changed("prs", m.sign, { l: e.label }) ? [usedUp(m, "changed", now)] : [];
  });
}

// What the bell needs of the state, small enough to be shared: no titles.
export function bellMarks(state) {
  return { broken: false, archived: {}, marks: Object.fromEntries(Object.entries(obj(state?.marks))
    .filter(([, m]) => m.section === "allow" || m.section === "prs")
    .map(([k, m]) => [k, { how: m.how, sign: m.sign }])) };
}
