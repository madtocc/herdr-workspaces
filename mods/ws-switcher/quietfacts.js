// Quiet helpers: which agents that another agent started have done nothing for a while, and what their coordinator is
// told. bin/herdr-ws-quiet does the looking and the sending. Pure: no imports, no files, no clock.
//
// A helper is quiet when three things stood still at every look: its conversation, its screen without what moves by
// itself (screenWords), and the processor time of its programs (worked). Before anything is said of it, its programs are
// looked at once more, closely (busy). Quiet, not stuck: a wait for something elsewhere looks the same from here.
//
// A helper is known by its address and when it was made (keyOf), because addresses are used again.
//
// The state, one file: { at: the last look, helpers: { key: {
//   a, name, up        its address, its name, and those above it as [{ a, c, name }], the coordinator first. Remembered,
//                      so that one that's gone can be stepped over
//   since, quiet       when it was last seen to do something, and for how long it has been watched doing nothing (ms)
//   ev                 what the last look saw: { talk, screen, size, squeezed, out, cpu: { pid: seconds } }
//   level              whose turn it is to hear of it, a place in up
//   due, from          since when that one has to hear of it, null: not yet; and for how long it had been quiet then
//   told               when that went out, null: not yet. It's set before the sending, so a crash never tells twice
//   why                why it didn't go in at the last try, null: it wasn't tried
//   before             those below that one: [{ a, name, told, why }], why: why it wasn't told
//   row                since when it's in Needs you, because nobody is left above, null: it isn't
//   expected           { from, until }: its coordinator said that this wait is expected
//   over               the same, once that time has passed
// } }, above: { key: up } } of every agent that another one started, also while it isn't looked at: one whose coordinator
//                    has ended is known by it for a helper

export const QUIET_MS = 20 * 60e3;
export const LOOK_MS = 60e3;      // how often it's looked
export const GAP_MS = 2.5 * 60e3; // two looks further apart than that: the Mac slept, or nobody looked. That time isn't quiet
export const FOR_MS = 60 * 60e3, FOR_MOST = 24 * 60 * 60e3;
// The three for another time than 20 minutes (a test's, HERDR_QUIET_MS): all shorter by as much.
export const timesOf = (ms) => { const quiet = ms > 0 ? ms : QUIET_MS, by = quiet / QUIET_MS; return { quiet, look: LOOK_MS * by, gap: GAP_MS * by }; };

const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

export const keyOf = (t) => `${t.address}@${t.created_ms}`;
export const emptyState = () => ({ at: 0, helpers: {}, above: {} });
// Nobody has heard of it.
export const FRESH = { level: 0, due: null, from: 0, told: null, why: null, before: [], row: null };

// The file is data: an entry that isn't as it's written here is dropped, and that helper begins anew. What's missing is
// as in a new one.
const num = Number.isFinite, or = (is) => (v) => v === null || is(v), text = (v) => typeof v === "string", plain = (v) => v === obj(v);
const all = (is) => (v) => Array.isArray(v) && v.every((x) => plain(x) && is(x)), time = or((v) => plain(v) && num(v.from) && num(v.until));
const ways = all((x) => text(x.a) && num(x.c) && text(x.name ?? ""));
const IS = { a: text, name: or(text), up: ways, since: num, quiet: num, ev: or(plain), level: (v) => Number.isInteger(v) && v >= 0, due: or(num), from: num, told: or(num), why: or(text),
  before: all((x) => text(x.a) && or(num)(x.told ?? null)), row: or(num), expected: time, over: time };
export function parseQuiet(words) {
  let o = null;
  try { o = JSON.parse(words ?? "null"); } catch {}
  const helpers = {};
  for (const [key, was] of Object.entries(obj(o?.helpers))) {
    const h = { name: "", since: 0, quiet: 0, ev: null, ...FRESH, expected: null, over: null, ...obj(was) };
    if (Object.keys(IS).every((k) => IS[k](h[k]))) helpers[key] = h;
  }
  return { at: num(o?.at) ? o.at : 0, helpers, above: Object.fromEntries(Object.entries(obj(o?.above)).filter(([, up]) => ways(up))) };
}

// --- one terminal, as the engine has it ---

const word = (t) => (typeof t?.status === "string" ? t.status : t?.status?.state ?? null);
export { word as wordOf };
const live = (t) => t?.state === "live" && typeof t.address === "string" && !t.address.includes("/"); // with a / it's on another machine
// The background commands that an agent reports, as their titles.
export const reported = (t) => Object.values(obj(t?.records)).filter((r) => r?.state === "working").map((r) => String(r.title ?? ""));
// Whether an agent that says "working" has ended its turn, and only a command of it goes on. Claude Code's own words.
export const turnOver = (t) => /^\d+ .{1,40} still running$/.test(String(t?.status?.msg ?? "").trim());
// The one it says started it, if that one is older: an address is used again.
export function parentOf(t, byAddress) {
  const p = byAddress.get(t?.parent);
  return p && p.created_ms <= t.created_ms ? p : null;
}

// Those above a helper, its coordinator first: what's there now, and behind one that's gone what was known of them. One
// that's gone and was never seen as an agent may have been a person's shell, so it isn't one of them.
// isAgent(t): not a person's shell at the top.
export function chainOf(t, terminals, isAgent, known = []) {
  const by = new Map(arr(terminals).map((x) => [x.address, x])), out = [];
  for (let cur = t; cur && out.length < 20;) {
    const p = parentOf(cur, by);
    if (!p) {
      const at = cur.parent ? known.findIndex((k) => k.a === cur.parent) : -1;
      if (at >= 0) out.push(...known.slice(at));
      break;
    }
    const was = known.find((k) => k.a === p.address && k.c === p.created_ms);
    if (!isAgent(p) && !was) break;
    out.push({ a: p.address, c: p.created_ms, name: p.name || was?.name || "" });
    cur = p;
  }
  return out;
}

// The helpers to look at: { t, parent } of each live agent that another agent started and that works, or whose turn is
// over while a command of its own goes on. isAgent(p, t): whether t's parent holds, or was, an agent; p is null when it's
// gone. commands(t): whether a command of it runs that it doesn't report. One that asks or has failed is in Needs you already.
export function watched(terminals, { isAgent, commands = () => false }) {
  const by = new Map(arr(terminals).filter((t) => typeof t?.address === "string").map((t) => [t.address, t]));
  return arr(terminals).filter((t) => live(t) && word(t) && typeof t.parent === "string" && t.parent && !t.parent.includes("/")).filter((t) => {
    const w = word(t);
    if (!isAgent(parentOf(t, by), t)) return false; // a person's shell
    return w === "working" || ((w === "done" || w === "idle") && (reported(t).length > 0 || commands(t)));
  }).map((t) => ({ t, parent: parentOf(t, by) }));
}

// Whether an agent in a turn sits in an `hc wait`. waits: such a program runs below it. With another command in front that
// one is only in the background.
const inWait = (t, waits) => waits && (!reported(t).length || /\bhc wait\b/.test(String(t.status?.msg ?? "")));

// Whether a helper waits for something under it that lives on, so that it isn't quiet itself: an agent it started that
// works or asks, or that waits as expected. Also further down. Only one whose turn is over, or that sits in an `hc wait`,
// waits for those; one in a command of its own is looked at like any other. What programs it started do is its own
// (ev.cpu, ev.out).
export function heldBy(t, terminals, { isWatched, isExpected = () => false, waits = false }) {
  if (word(t) === "working" && !turnOver(t) && !inWait(t, waits)) return null;
  const seen = new Set([t.address]);
  for (let level = [t]; level.length;) {
    const next = arr(terminals).filter((c) => live(c) && !seen.has(c.address) && level.some((p) => c.parent === p.address && c.created_ms >= p.created_ms));
    for (const c of next) {
      seen.add(c.address);
      const w = word(c);
      if (w === "working" || w === "blocked" || isWatched(c) || isExpected(c)) return c;
    }
    level = next;
  }
  return null;
}

// --- its screen ---

const RULE = /^[─▔━]{10}/;
const SPIN = /^\s*[✻✽✶✳✢✺·*]\s/;
const TIMES = [
  /\b\d{1,2}:\d{2}(:\d{2})?(\s?[AP]M)?\b/gi,
  /\b\d+(\.\d+)?\s?(ms|s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?)\b(\s?\d+\s?(m|s|h)\b)*/gi,
];
// The words of a screen without what moves by itself: the spinner and its word, times and clocks, tips, and the line for
// messages with all that's below it (what our status line shows moves with other sessions). A count of tokens stays:
// one that grows is an answer coming in.
export function screenWords(text, agent = "") {
  let rows = String(text ?? "").split("\n").map((r) => r.trimEnd());
  const codex = /codex/i.test(agent);
  if (codex) { const at = rows.findLastIndex((r) => r.startsWith("›")); if (at >= 0) rows = rows.slice(0, at); }
  else {
    const low = rows.findLastIndex((r) => RULE.test(r)), high = low < 0 ? -1 : rows.slice(0, low).findLastIndex((r) => RULE.test(r));
    if (high >= 0) rows = rows.slice(0, high);
  }
  return rows.map((r) => {
    if (SPIN.test(r) && /…/.test(r)) return /compacting/i.test(r) ? "" : (/([↑↓]?\s?[\d.,]+\s?k?) tokens/i.exec(r)?.[0] ?? "");
    if (/^\s*(⎿|└|•)?\s*Tip:/i.test(r)) return "";
    let s = r.replace(/[\u2800-\u28ff]/g, "").replace(/^(\s*)[⏺●○◉◯◦•]\s/, "$1");
    for (const t of TIMES) s = s.replace(t, "~");
    return s.trim();
  }).filter(Boolean).join("\n");
}

// --- its conversation (Claude Code's file, a line of JSON each) ---

// What new lines add: { said: messages and results, squeezed: how often it was compacted }. Its file is written for much
// else: Claude compacts a conversation that rests ("Compacted while idle"), which leaves a line of the kind "user" with the
// summary and a dozen of its own. That's no work, and what it drew on the screen isn't either.
export function talkIn(text) {
  const out = { said: 0, squeezed: 0 };
  for (const line of String(text ?? "").split("\n")) {
    if (!line.trim()) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (o?.type === "system" && o.subtype === "compact_boundary") out.squeezed++;
    else if (o?.type === "assistant" || (o?.type === "user" && !o.isCompactSummary) || (o?.type === "attachment" && o.attachment?.type === "queued_command")) out.said++;
  }
  return out;
}

// --- its programs ---

// So many seconds of processor in a minute make a program one that works. Measured on 2026-12-30 (an M-series Mac, macOS 27), the
// busiest single program in each minute: `until grep …; do sleep 5; done` 0.02, a node test that hangs 0.02, a resting
// headless browser 0.17, `caffeinate` 0.01; `sh scripts/check.sh` 1.1 to 12 in each of its 13 minutes.
export const CPU = 0.5;
// The pid of each program in was/is, with its seconds so far. ms: the time between the two. Each program by itself, so ten
// servers that rest don't add up to work. One that wasn't there before counts with all it used: a compiler does, the
// `sleep` and `grep` of a loop that polls don't.
export function worked(was, is, ms) {
  const limit = CPU * Math.max(1, Math.min(ms, GAP_MS) / 60e3);
  return Object.entries(obj(is)).some(([pid, s]) => s - (obj(was)[pid] ?? 0) >= limit);
}

// A run of short programs never has one that old, and what the ended ones used is told nowhere. So before anything is said of
// a helper, its programs are looked at STEPS times, STEP_MS apart: it works when all of them together used STEP_CPU
// seconds in more than half of these steps. Measured on 2026-12-30 (the same Mac, load 38 to 44, four rounds each), the
// steps of 12 with that much: node programs of 0.25 s one after another 11 or 12, the same with 0.3 s between them 8 to
// 10, `ls | grep` without a rest 12; `until grep …; do sleep 5; done` 0, with `sleep 1` and `sleep 0.2` 0, a node test that hangs
// 0, ten servers that rest, together, 0 to 2, a resting headless browser with its helpers 0 to 2.
export const STEPS = 12, STEP_MS = 400, STEP_CPU = 0.02;
// looks: what each of them saw, { pid: seconds }, one more than there are steps.
export function busy(looks) {
  const used = looks.slice(1).map((is, i) => Object.entries(is).reduce((n, [pid, s]) => n + Math.max(0, s - (looks[i][pid] ?? 0)), 0));
  return used.filter((s) => s >= STEP_CPU - 1e-6).length * 2 > used.length;
}

// Whether a helper did something between two looks. After it was compacted, or when its window has another size, its
// screen only says how it looks now.
export function moved(was, is, ms) {
  if (!was || !is) return true;
  if (was.talk !== is.talk || was.out !== is.out) return true;
  if (was.screen !== is.screen && was.size === is.size && was.squeezed === is.squeezed) return true;
  return worked(was.cpu, is.cpu, ms);
}

// --- a look ---

// The state after a look. seen: [{ key, a, name, up, held, ev }] of each helper that's looked at. alive: the
// keys of all live terminals: what's expected of one that rests for now is kept.
export function next(state, seen, now, { quiet = QUIET_MS, gap = GAP_MS, alive = new Set() } = {}) {
  const ms = now - state.at, counted = ms > 0 && ms <= gap ? ms : 0, helpers = {};
  for (const s of seen) {
    const was = state.helpers[s.key] ?? null;
    const h = { a: s.a, name: s.name, up: s.up, since: now, quiet: 0, ev: s.ev, ...FRESH, expected: was?.expected ?? null, over: was?.over ?? null };
    // Nothing is known of one that's seen for the first time.
    if (was?.ev && !s.held && !moved(was.ev, s.ev, ms)) Object.assign(h, { since: was.since, quiet: was.quiet + counted }, Object.fromEntries(Object.keys(FRESH).map((k) => [k, was[k]])));
    if (h.expected && now >= h.expected.until) Object.assign(h, FRESH, { over: h.expected, expected: null });
    if (!h.expected && h.due === null && h.quiet >= quiet) Object.assign(h, { due: now, from: h.quiet });
    if (h.quiet === 0) h.over = null;
    helpers[s.key] = h;
  }
  for (const [key, h] of Object.entries(state.helpers)) {
    if (!helpers[key] && h.expected && now < h.expected.until && alive.has(key)) helpers[key] = { ...h, ...FRESH, ev: null, quiet: 0, since: now };
  }
  return { at: now, helpers };
}
// One that turned out to do something after all.
export const goesOn = (h, now, ev = h.ev) => Object.assign(h, FRESH, { ev, since: now, quiet: 0, over: null });

// Goes up a level where it's time, and past the last one into Needs you. can(key): null, or why that one can't be told:
// { why, gone }. One that can't is stepped over at once; one that was told and asks something since has its 20 minutes.
export function climb(state, now, { quiet = QUIET_MS, can }) {
  for (const h of Object.values(state.helpers)) {
    while (h.due !== null && h.row === null) {
      const to = h.up[h.level];
      if (!to) { h.row = now; break; }
      const no = can(`${to.a}@${to.c}`), late = h.quiet - h.from >= quiet;
      if (!late && !(no && (h.told === null || no.gone))) break;
      h.before = [...h.before, { a: to.a, name: to.name, told: h.told, why: h.told !== null ? null : no?.why ?? h.why ?? "it couldn't be reached" }];
      Object.assign(h, { level: h.level + 1, due: now, from: h.quiet, told: null, why: null });
    }
  }
  return state;
}

// Who has to be told now: a Map from the key of each one to the keys of the helpers. Of several that went quiet within two
// looks of each other the first waits for the others, so that they come in one message.
export function dueNow(state, { quiet = QUIET_MS, look = LOOK_MS } = {}) {
  const out = new Map(), whose = (h) => { const to = h.up[h.level]; return to ? `${to.a}@${to.c}` : null; };
  const all = Object.entries(state.helpers).filter(([, h]) => whose(h) && !h.expected && h.told === null && h.row === null);
  for (const [key, h] of all) {
    if (h.due === null) continue;
    const near = all.some(([, o]) => o !== h && o.due === null && whose(o) === whose(h) && o.quiet >= quiet - 2 * look && o.quiet > 0);
    if (near && h.level === 0 && h.quiet < quiet + 2 * look) continue;
    out.set(whose(h), [...(out.get(whose(h)) ?? []), key]);
  }
  return out;
}

// The rows for Needs you, the bell and herdr-ws-inbox (notif.js buildItems' quiet), from the state's file. One that nobody
// has written for five minutes says nothing any more.
export const SHOWS_MS = 5 * 60e3;
export function quietRows(text, now) {
  const s = parseQuiet(text);
  if (Math.abs(now - s.at) > SHOWS_MS) return [];
  return Object.entries(s.helpers).filter(([, h]) => h.row != null && !h.expected)
    .map(([key, h]) => ({ terminal: h.a, made: Number(key.slice(key.lastIndexOf("@") + 1)), name: h.name || null, since: h.since, at: h.row, of: h.up[0]?.a ?? null, ofName: h.up[0]?.name || null }));
}

// Why one can't be told at all: { why, gone: it won't come back }, or null.
export function whyNot(t, { shell = false } = {}) {
  if (!live(t) || shell || !word(t)) return { why: "it has ended", gone: true };
  return word(t) === "blocked" ? { why: "it asks something", gone: false } : word(t) === "error" ? { why: "it stopped with an error", gone: false } : null;
}
// Whether a coordinator can be written to: "yes", "busy" (in the middle of a turn: later) or "no" (it asks, has failed, or
// has ended: at its shell the text would be run). shell: its own shell is back in front. waits: as for inWait; an `hc wait`
// ends for a message, or it would never hear.
export function canTell(t, { shell = false, waits = false } = {}) {
  if (whyNot(t, { shell })) return "no";
  if (word(t) !== "working" || turnOver(t)) return "yes";
  return inWait(t, waits) ? "yes" : "busy";
}

// --- words ---

const two = (n) => String(n).padStart(2, "0");
export function clock(ms, now) {
  const d = new Date(ms), n = new Date(now), day = (x) => `${x.getFullYear()}-${two(x.getMonth() + 1)}-${two(x.getDate())}`;
  return `${day(d) === day(n) ? "" : `${day(d)} `}${two(d.getHours())}:${two(d.getMinutes())}`;
}
// Words of a program or a person on one line: without control characters, and cut.
export const line = (s, most = 80) => { const w = String(s ?? "").replace(/[\s\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim(), all = [...w]; return all.length > most ? `${all.slice(0, most - 1).join("").trimEnd()}…` : w; };
const span = (ms) => { const m = Math.round(ms / 60e3); return m < 90 ? `${m} minute${m === 1 ? "" : "s"}` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`; };
export const who = (h) => (h.name && h.name !== h.a ? `${line(h.name, 40)} (${h.a})` : h.a);

// The command of a shell that an agent started, from the words `ps` has of it: Claude Code wraps each one in a line of its own.
export function commandOf(args) {
  const said = String(args ?? "").replace(/\\012/g, " "), wrapped = /\beval '((?:[^']|'"'"'|'\\'')*)'/.exec(said)?.[1];
  return (wrapped ? wrapped.replace(/'"'"'|'\\''/g, "'") : said.replace(/^\S+ (?:-\S+ )*?-\w*c /, "")).trim();
}

// A command's words with dots for what looks like a key. hide: the phone's for a chat (phone/secret.js), which goes by a
// key's form. A command also says it by the word before: --token x, PASSWORD=x, 'X-Api-Key: x', -u name:x. A variable stays.
const WORD = "(?:token|passw(?:or)?d|secret|api[-_]?key|access[-_]?key|auth(?!or))";
const SAID = [
  new RegExp(`((?:^|[\\s"'])--?[\\w-]*${WORD}[\\w-]*(?:=|\\s+)["']?)(?![-$])[^\\s"']+`, "gi"), new RegExp(`(\\b\\w*${WORD}\\w*=["']?)(?!\\$)[^\\s"'&]+`, "gi"),
  /((?:token|key|secret|password|authorization|cookie)["']?:\s*["']?(?:(?:basic|bearer|token)\s+)?)(?!\$)(?=[^\s"']*\d|[^\s"']{12})[^\s"']+/gi, /(\s(?:-u|--user)[=\s]*["']?[^\s:"'$]+:)(?!\$)[^\s"']+/g,
];
export const covered = (words, hide) => SAID.reduce((s, form) => s.replace(form, "$1•••"), hide(String(words ?? ""))).replace(/•{4,}/g, "•••");

// What it waits for, or null. t: its terminal. command: of its programs, one that a look found and it didn't report.
// hide: see covered. The whole is covered before it's cut: half a key isn't found any more.
export function waitsFor(t, command, hide) {
  const titles = reported(t).map((x) => line(covered(x, hide))).filter(Boolean), more = titles.length > 1 ? ` and ${titles.length - 1} more` : "";
  if (titles.length) return `a background command: "${titles[0]}"${more}`;
  const says = /^Running (\S.*)$/s.exec(String(t?.status?.msg ?? ""))?.[1] ?? command;
  return says ? `a command: "${line(covered(says, hide))}"` : null;
}

// The one line that a coordinator gets. list: [{ h, waits }].
export function messageOf(list, now) {
  const talks = list.every(({ h }) => h.ev?.talk != null);
  const still = `nothing new ${talks ? "in its conversation or on its screen" : "on its screen"}, and its programs stand still`;
  const since = (h) => `since ${clock(h.since, now)}, ${span(h.quiet)}`;
  const over = (h) => (h.over ? ` You said at ${clock(h.over.from, now)} that this wait was expected, until ${clock(h.over.until, now)}: that time is over.` : "");
  // One further up hears whose helper it is, and who heard of it before.
  const its = (h) => (h.level > 0 ? ` of ${who(h.up[0])}` : ""), told = (h) => h.before.map((x) => ` ${who(x)} ${x.told !== null ? `was told at ${clock(x.told, now)}` : `wasn't told: ${x.why}`}.`).join("");
  if (list.length === 1) {
    const [{ h, waits }] = list;
    return `Herdr: ${h.level > 0 ? "the" : "your"} helper ${who(h)}${its(h)} has been quiet ${since(h)}: ${still}.${waits ? ` It waits for ${waits}.` : ""}${told(h)}${over(h)} Look: hc read --lines 60 ${h.a}. If the wait is expected: herdr-ws-quiet expected ${h.a} --for 1h (nothing more is said about it until then).`;
  }
  const each = list.map(({ h, waits }) => `${who(h)}${its(h)}, quiet ${since(h)}${waits ? `, waits for ${waits}` : ""}.${told(h)}${over(h)}`).join(" ");
  return `Herdr: ${list.length} ${list.some(({ h }) => h.level > 0) ? "helpers" : "of your helpers"} have been quiet, each with ${still}. ${each} Look: hc read --lines 60 <address>. If a wait is expected: herdr-ws-quiet expected <address> --for 1h (nothing more is said about that one until then).`;
}

// "30m", "2h", "1h30m" as milliseconds, up to 24 hours. null: it isn't one.
export function forOf(text) {
  const m = /^(?:(\d{1,3})h)?(?:(\d{1,4})m)?$/i.exec(String(text ?? "").trim());
  const ms = m ? (Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60e3 : 0;
  return ms > 0 && ms <= FOR_MOST ? ms : null;
}
