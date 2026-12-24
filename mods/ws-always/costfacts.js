// What an always-on agent costs: the rules of its costs.json, and the words its page has for them. Pure, so `node` can test it.
// costs.js reads and writes the file; the agent's page has a copy of this one (scripts/copies.txt).
//
// ~/.herdr/always-on/<ws>/<agent>/costs.json (0600), sums only: nothing of a message, a question or a task is in it.
//   { v: 1, gen, since, readsFrom, damaged, usual: { <work>: model }, reads: { t, keys, gone },
//     started: { "YYYY-MM": [{ id, at, terminal, tab, conv }] }, days: { "YYYY-MM-DD": { <work>: { <model>: { n, usd, none } } } } }
//   work      reading | sorting | writing | research
//   days      the day a run ended, by this Mac's time. n: its runs, none: those of them without a cost, usd: what the others cost.
//             Never trimmed: a year is a small file. The model is the one Claude reports, else the one asked for. Codex and Pi say
//             neither what a run cost nor on what, so theirs are under the program's name.
//   since     when it began to count (ms). readsFrom: the first day of the reads Herdr still had on record then, or null
//   damaged   when an earlier file was damaged and set aside (ms), or null
//   usual     what Claude's own default was, the last time a kind of work ran on it
//   reads     how far the connected accounts' usage.jsonl is counted: the newest line's time, and the lines at exactly that time.
//             gone: reads that Herdr stopped, counted without a line; one that comes later all the same isn't counted again
//   started   the agents that a press on Start gave the assistant's tasks, by the month they started: id, the attempt's (its task and
//             which start of it); at (ms); its terminal and tab; conv, its conversation as History names it ("claude/<id>"), or
//             null until that's known. This month's and last month's. What they cost isn't here: History works it out (scan.js --costs)
import { dayKey, statePath, PROVIDER_NAMES, SUPPORTED_PROVIDERS } from "./alwaysfacts.js";

export const WORKS = ["reading", "sorting", "writing", "research"];
export const costsPath = (home, a) => statePath(home, a).replace(/\/state\.json$/, "/costs.json");
export const costsLock = (home, a) => statePath(home, a).replace(/\/state\.json$/, "/.costs-lock");
export const damagedPath = (home, a, now) => costsPath(home, a).replace(/\.json$/, `-damaged-${new Date(now).toISOString().replace(/[-:]/g, "").replace(/\..*$/, "")}.json`);

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null), num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const has = (o, k) => Object.hasOwn(o, k), count = (v) => Number.isInteger(v) && v >= 0;
const DAY = /^\d{4}-\d\d-\d\d$/, MODEL = /^[A-Za-z0-9][\w.:@/[\]-]{0,99}$/;
const cents = (x) => Math.round(x * 1e8) / 1e8; // sums of small numbers, without the tail that adding leaves

// --- what a run cost ---

// A cost as it counts: nothing Claude does is free, so 0 is a run that said none.
const paid = (v) => (num(v) > 0 ? v : null);
// Of the models a run used, the one that cost most.
export const topModel = (used) => Object.entries(obj(used) ?? {}).sort(([, x], [, y]) => (num(y?.costUSD) ?? 0) - (num(x?.costUSD) ?? 0))[0]?.[0] ?? null;
// claude -p's JSON: one result, or the turn's messages with the result last. A failed one says its cost too.
export function claudeCost(stdout) {
  const text = String(stdout ?? "").trim();
  let j = null;
  try { j = JSON.parse(text); } catch { try { j = JSON.parse(text.split("\n").filter(Boolean).pop() ?? ""); } catch { j = null; } }
  const r = Array.isArray(j) ? j.filter((x) => x?.type === "result").pop() : j;
  return { usd: paid(r?.total_cost_usd), model: topModel(r?.modelUsage) };
}
// One turn as it's counted: { model, usd, usual? }, or null when nothing was sent. asked: the model named for it. r: what the
// program answered; error: why there's no answer (it was stopped, or never started); kind: "access" or "plan" when the
// account refused it, "model" when its model isn't there.
export function spentOf({ provider, asked = null, r = null, error = null, kind = null }) {
  const claude = provider === "claude", none = { model: claude ? asked ?? provider : provider, usd: null };
  if (error !== null) return /took longer|printed over|was stopped/i.test(error) ? none : null;
  const c = claude ? claudeCost(r?.stdout) : { usd: null, model: null };
  if (c.usd === null && (["access", "plan", "model"].includes(kind) || [126, 127].includes(r?.code))) return null;
  return { model: c.model ?? none.model, usd: c.usd, ...(claude && !asked && c.model ? { usual: c.model } : {}) };
}

// --- the file ---

export const emptyCosts = (a, now, damaged = null) => ({ v: 1, gen: a.gen, since: now, readsFrom: null, damaged, usual: {}, reads: { t: damaged ? now : 0, keys: [], gone: [] }, started: {}, days: {} });
// The file just made and not written yet: costs.js puts it there before the first sums, so an empty one is always a damaged one.
export const NEW_FILE = (damaged = null) => `${JSON.stringify({ v: 1, ...(damaged ? { damaged } : {}) })}\n`;
const sumOk = (x) => obj(x) && count(x.n) && count(x.none) && x.none <= x.n && num(x.usd) !== null && x.usd >= 0;
const dayOk = ([day, d]) => DAY.test(day) && obj(d) && Object.values(d).every((w) => obj(w) && Object.values(w).every(sumOk));
const MONTH = /^\d{4}-\d\d$/, CONV = /^[a-z]+\/[A-Za-z0-9][A-Za-z0-9._-]*$/, monthOf = (t) => dayKey(t).slice(0, 7);
// What isn't an agent's start is left out: the sums stand without it.
const startsOf = (v) => Object.fromEntries(Object.entries(obj(v) ?? {}).filter(([m, l]) => MONTH.test(m) && Array.isArray(l)).map(([m, l]) => [m, l.filter((x) => typeof x?.id === "string" && num(x.at) !== null)]));
// { file }, { fresh, damaged } (nothing counted in it yet), or { corrupt }. null: there's no file.
export function parseCosts(text) {
  if (text == null) return null;
  let j = null;
  try { j = JSON.parse(text); } catch { return { corrupt: "not JSON" }; }
  if (!obj(j) || j.v !== 1) return { corrupt: "not a costs file of this version" };
  if (j.gen === undefined && j.days === undefined) return { fresh: true, damaged: num(j.damaged) };
  const r = obj(j.reads);
  if (typeof j.gen !== "string" || num(j.since) === null || !obj(j.days) || !Object.entries(j.days).every(dayOk) || !r || num(r.t) === null || !Array.isArray(r.keys)) return { corrupt: "its sums don't read" };
  return { file: { v: 1, gen: j.gen, since: j.since, readsFrom: DAY.test(j.readsFrom ?? "") ? j.readsFrom : null, damaged: num(j.damaged), usual: obj(j.usual) ?? {}, reads: { t: r.t, keys: r.keys, gone: Array.isArray(r.gone) ? r.gone : [] }, started: startsOf(j.started), days: j.days } };
}
export const serializeCosts = (file) => `${JSON.stringify(file)}\n`;

// One run more, in the file at hand (counted() hands it a copy).
function put(file, { work, model, usd, at, usual = null }) {
  if (!WORKS.includes(work)) return;
  const day = dayKey(at), d = has(file.days, day) ? file.days[day] : (file.days[day] = {}), w = has(d, work) ? d[work] : (d[work] = {});
  const m = MODEL.test(model ?? "") ? model : "unknown", x = has(w, m) ? w[m] : { n: 0, usd: 0, none: 0 }, cost = paid(usd);
  w[m] = { n: x.n + 1, usd: cents(x.usd + (cost ?? 0)), none: x.none + (cost === null ? 1 : 0) };
  if (MODEL.test(usual ?? "")) file.usual[work] = usual;
}
// An agent that was started, once however often it's noted: a later note adds what wasn't known, and changes nothing else.
function putStart(file, { id, at, terminal = null, tab = null, conv = null }) {
  const month = monthOf(at), l = has(file.started, month) ? file.started[month] : (file.started[month] = []), was = l.find((x) => x.id === id), known = CONV.test(conv ?? "") ? conv : null;
  if (was) Object.assign(was, { terminal: was.terminal ?? terminal, tab: was.tab ?? tab, conv: was.conv ?? known });
  else l.push({ id, at, terminal, tab, conv: known });
}
// This month and the one before it: what's kept of the agents started.
export function monthsKept(now) { const d = new Date(now); return [monthOf(now), monthOf(new Date(d.getFullYear(), d.getMonth(), 0, 12).getTime())]; }
// The log's lines that are Reading: a source's scheduled read, and a search made in its setup (connectors/cli.js --agent).
const READ_KINDS = ["scheduled", "setup"];
const readKey = (r) => (r.kind === "setup" ? `setup/${r.id}` : `${r.source}/${r.at}`);
const GONE_MS = 864e5; // a stopped read's line that comes at all comes soon

// The file with these runs in it, and what the log of reads has that isn't counted yet. runs: [{ work, model, usd, at }], or
// { stopped: { source, from, to } } for a read that Herdr stopped, which counts by its line when it left one, or { started: { id,
// at, terminal, tab, conv } }, an agent of one of its tasks, which is no run of its own. rows: the log's lines, or null when it
// wasn't looked at.
export function counted(was, a, { runs = [], rows = null, now = Date.now() }) {
  const file = JSON.parse(JSON.stringify(was)), { t, keys } = file.reads, today = dayKey(file.since), kept = monthsKept(now);
  file.started = Object.fromEntries(Object.entries(file.started ?? {}).filter(([m]) => kept.includes(m)));
  const own = (rows ?? []).filter((r) => READ_KINDS.includes(r?.kind) && r.agent === a.id && num(r.t) !== null && r.t >= (Number(a.created) || 0));
  for (const r of own.filter((r) => r.t > t || (r.t === t && !keys.includes(readKey(r)))).sort((x, y) => x.t - y.t)) {
    if (r.t > file.reads.t) { file.reads.t = r.t; file.reads.keys = []; }
    file.reads.keys.push(readKey(r));
    // GitHub's reads run no model.
    if (!(r.runs > 0) || file.reads.gone.some((g) => g.source === r.source && r.at >= g.from && r.at <= g.to)) continue;
    put(file, { work: "reading", model: r.run?.model ?? "haiku", usd: r.run?.costUSD, at: r.t });
    const day = dayKey(r.t);
    if (day < today && (!file.readsFrom || day < file.readsFrom)) file.readsFrom = day;
  }
  for (const run of runs) {
    const s = run.stopped;
    if (run.started) { if (kept.includes(monthOf(run.started.at))) putStart(file, run.started); continue; }
    if (!s) { put(file, run); continue; }
    if (own.some((r) => r.source === s.source && r.at >= s.from && r.at <= s.to)) continue;
    put(file, { work: "reading", model: "haiku", usd: null, at: s.to });
    file.reads.gone = [...file.reads.gone.filter((g) => s.to - g.to < GONE_MS), s];
  }
  return file;
}

// --- what the page gets ---

// Runs that couldn't be saved, as the agent's state.json says it, by who has them: { n, at }, or null.
export function unsavedOf(st) {
  const l = Object.values(obj(st?.unsavedCosts) ?? {}).filter((x) => count(x?.n) && x.n > 0 && num(x.at) !== null);
  return l.length ? { n: l.reduce((s, x) => s + x.n, 0), at: Math.max(...l.map((x) => x.at)) } : null;
}
const none = () => ({ n: 0, usd: 0, none: 0 });
const plus = (s, x) => { s.n += x.n; s.usd = cents(s.usd + x.usd); s.none += x.none; };
// Bounded: today's and this month's sums and those in all, by kind of work, and no list of days. It's another one on the next
// day without a new run. got: parseCosts's answer. mute: the month's runs of a program that gives no cost, by program.
// runs: what each kind of work runs on (alwaysrun engineOf), with def: what it would without a pick of its own.
export function costView(got, a, { now = Date.now(), unsaved = null, runs = {} } = {}) {
  const file = got?.file?.gen === a.gen ? got.file : null, day = dayKey(now), month = day.slice(0, 7);
  const works = Object.fromEntries(WORKS.map((w) => [w, { today: none(), month: none(), all: none(), mute: {} }])), sums = { today: none(), month: none(), all: none() };
  for (const [d, kinds] of Object.entries(file?.days ?? {})) for (const w of WORKS) for (const [model, x] of Object.entries(has(kinds, w) ? kinds[w] : {})) {
    const at = ["all", ...(d.slice(0, 7) === month ? ["month"] : []), ...(d === day ? ["today"] : [])];
    for (const k of at) { plus(works[w][k], x); plus(sums[k], x); }
    if (at.includes("month") && model !== "claude" && has(PROVIDER_NAMES, model)) works[w].mute[model] = (works[w].mute[model] ?? 0) + x.none;
  }
  // How many agents it started this month, and of how many the conversation is known: the page reads which, when it asks what they cost.
  const mine = file?.started?.[month] ?? [], started = { n: mine.length, known: mine.filter((x) => x.conv).length };
  return { day, works, ...sums, started, since: file?.since ?? null, readsFrom: file?.readsFrom ?? null, damaged: file?.damaged ?? null, broken: Boolean(got?.corrupt), unsaved,
    runs: Object.fromEntries(Object.entries(runs).map(([w, r]) => [w, { provider: r.provider, model: r.model ?? null, effort: r.effort ?? null, usual: r.provider === "claude" ? file?.usual[w] ?? null : null,
      pick: r.pick ?? null, def: { model: r.def?.model ?? null, effort: r.def?.effort ?? null } }])) };
}

// --- its words ---

const commas = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
export function money(usd) {
  if (usd > 0 && usd < 0.01) return "under $0.01";
  const [whole, part] = usd.toFixed(2).split(".");
  return `$${commas(whole)}.${part}`;
}
// A sum as it's shown: a dash when none of its runs has a cost, which isn't $0.
export const amount = (s) => (s.n > 0 && s.none === s.n ? "—" : money(s.usd));
// A kind of work that runs now on a program that gives no cost: with no run that has one, its sum is a dash, never $0.
const noPrice = (v, w) => (v.runs[w] && v.runs[w].provider !== "claude" ? v.runs[w].provider : null);
const unpriced = (v) => ["sorting", "writing"].some((w) => noPrice(v, w));
const shown = (s, mute) => (mute && s.n === s.none ? "—" : amount(s));
const andList = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
// "96 times, about $0.03 each". on: the program it runs on now when that gives no cost, said also before its first run there.
export function timesWords(s, mute = {}, on = null) {
  const gives = on ? `. ${PROVIDER_NAMES[on] ?? on} gives no cost` : "";
  if (!s.n) return `None yet${gives}`;
  const times = `${commas(s.n)} ${s.n === 1 ? "time" : "times"}`, by = Object.keys(mute).filter((k) => mute[k] > 0).map((k) => PROVIDER_NAMES[k]), whole = s.n - s.none;
  const why = by.length && Object.values(mute).reduce((x, y) => x + y, 0) === s.none ? `${andList(by)} ${by.length === 1 ? "gives" : "give"} no cost` : null;
  const now = why && mute[on] > 0 ? "" : gives; // why names it already
  if (!whole) return `${times}${why ? `. ${why}` : ", without a cost"}${now}`;
  const each = whole > 1 ? `, ${usdEach(s.usd / whole)} each` : "";
  return `${times}${each}${s.none ? `. ${commas(s.none)}${why ? ` on ${andList(by)}` : ""} ${s.none === 1 ? "has" : "have"} no cost` : ""}${now}`;
}
const usdEach = (x) => (x < 0.01 ? "under $0.01" : `about ${money(x)}`);

// A model in a word: "Sonnet" for sonnet, "Opus 4.8" for one that was named with its version.
export function modelWords(id, { version = true } = {}) {
  const m = /^(?:claude-)?([a-z]+)(?:-(\d{1,2})(?:-(\d{1,2}))?)?(?:-\d{8})?(?:\[.*\])?$/.exec(String(id ?? ""));
  if (!m || !["fable", "opus", "sonnet", "haiku"].includes(m[1])) return String(id ?? "");
  return `${m[1][0].toUpperCase()}${m[1].slice(1)}${version && m[2] ? ` ${[m[2], m[3]].filter(Boolean).join(".")}` : ""}`;
}
// What a kind of work runs on now. With no model named it's the program's own default: for Claude the one that the last run told.
export function runsOnWords(r) {
  if (!r) return "";
  return r.model ? modelWords(r.model) : r.usual ? modelWords(r.usual, { version: false }) : `${PROVIDER_NAMES[r.provider] ?? r.provider}'s default`;
}

// What Default stands for in a kind of work's choices: "Default (Sonnet)".
export const defaultWords = (r) => `Default (${runsOnWords({ ...r, model: r.def.model })})`;
// Why a kind of work waits: its model isn't there. saysNoModel: whether a text says that, so the page can offer the way.
export const noModelWords = (work, { provider, model = null }) => `${workName(work)} runs on ${model ?? `${PROVIDER_NAMES[provider] ?? provider}'s default model`}, which isn't there any more or its account can't use: change it in Setup`;
export const saysNoModel = (text) => /\b(Sorting|Writing|Research) runs on .+, which isn't there any more or its account can't use/.exec(String(text ?? ""))?.[1].toLowerCase() ?? null;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (day) => MONTHS[Number(day.slice(5, 7)) - 1];
// "3 November", with its year when that's another one, or "today".
const dateWords = (day, today) => (day === today ? "today" : `${Number(day.slice(8))} ${monthName(day)}${day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${day.slice(0, 4)}`}`);
const clock = (t) => { const d = new Date(t), two = (n) => String(n).padStart(2, "0"); return `${two(d.getHours())}:${two(d.getMinutes())}`; };

const thisMonth = (v, t) => t !== null && dayKey(t).slice(0, 7) === v.day.slice(0, 7);
// Whether this month's sum leaves something out: runs without a cost, some that couldn't be saved, or a file set aside.
export const partly = (v) => unpriced(v) || v.month.none > 0 || v.broken || thisMonth(v, v.damaged) || thisMonth(v, v.unsaved?.at ?? null);
// Whether the page has anything to say of it.
export const hasCost = (v) => Boolean(v && (v.all.n || v.damaged || v.broken || v.unsaved));
// The page's top line: { main, rest }, or null before anything was counted.
export function topWords(v) {
  if (!hasCost(v)) return null;
  if (!v.all.n) return { main: "", rest: "Some of its cost is missing" };
  const first = !v.damaged && v.since !== null && dayKey(v.since) === v.day && v.all.n === v.today.n;
  return { main: shown(v.today, unpriced(v)), rest: `today${first ? ", its first" : ` · ${shown(v.month, unpriced(v))} in ${monthName(v.day)}`}${partly(v) ? ", partly counted" : ""}` };
}
const NAMES = { reading: "Reading", sorting: "Sorting", writing: "Writing", research: "Research" };
export const workName = (w) => NAMES[w];
// Under the table: what it cost in all and since when, what that leaves out, and what the numbers are.
export function noteWords(v) {
  const out = [], runs = (n) => `${commas(n)} ${n === 1 ? "run" : "runs"}`;
  if (v.broken) out.push("The file with its costs is damaged. It's set aside, and counting starts again, with its next run.");
  if (v.damaged) out.push("The file with its earlier costs was damaged, so it was set aside.");
  if (v.since === null || !v.all.n) { if (!v.broken && !v.unsaved) out.push("Nothing is counted yet."); }
  else {
    const day = dayKey(v.since), from = v.readsFrom && v.readsFrom < day, mute = WORKS.filter((w) => v.works[w].all.n && v.works[w].all.none === v.works[w].all.n), left = v.all.none - mute.reduce((n, w) => n + v.works[w].all.n, 0);
    const without = [...mute.map(workName), ...(left ? [`${runs(left)} that gave no cost`] : [])], less = without.length ? `, without ${andList(without)}` : "", at = `${dateWords(day, v.day)}, ${clock(v.since)}`;
    const sum = v.all.usd > 0 ? `${money(v.all.usd)} in all` : null;
    if (from) out.push(`${sum ? `${sum}${less}. ` : ""}Reads since ${dateWords(v.readsFrom, v.day)}, the rest since ${at}${sum ? "" : less}.`);
    else if (day === v.day || !sum || v.damaged) out.push(`${sum && v.damaged ? `${sum}${less}, counted` : "Counted"} since ${at}${sum && v.damaged ? "" : less}.`);
    else out.push(`${sum} since ${dateWords(day, v.day)}${less}.`);
  }
  if (v.unsaved) out.push(`Some of the cost is missing: ${runs(v.unsaved.n)} couldn't be saved, the last one ${dateWords(dayKey(v.unsaved.at), v.day) === "today" ? "today" : `on ${dateWords(dayKey(v.unsaved.at), v.day)}`} at ${clock(v.unsaved.at)}.`);
  if (v.all.n > v.all.none) out.push("At list price: it counts toward your Claude plan and isn't billed apart.");
  return out;
}

// The agents it started this month, a line of its own apart from the sum: { name, sub, sum, open }, or null when there are none.
// got: what History makes of them (startedCosts), null while it's asked, or { why } when it can't say. open: whether History has
// something to show.
export function startedWords(v, got) {
  const { n } = v?.started ?? { n: 0 };
  if (!n) return null;
  const out = got?.why ? 0 : got?.out ?? 0, more = got?.helpers ?? 0, says = [`${commas(n)} in ${monthName(v.day)}`, ...(out ? [`${commas(out)} not counted`] : []), ...(more ? [`${commas(more)} of their helpers not counted`] : [])].join(", ");
  return { name: n === 1 ? "The agent it started, when you pressed Start" : "Agents it started, when you pressed Start", sub: `${says}. Not in the sum above.${got?.why ? ` ${got.why}` : ""}`,
    sum: !got ? "Adding up…" : got.why || !(got.usd > 0) ? "—" : money(got.usd), open: v.started.known > 0 };
}
// started: the month's agents (costs.json). costs: what scan.js --costs says of their conversations, { "<conversation>": { cost, own,
// helpers } }: with its helpers', whether its own is in it, and how many of its helpers' aren't. out: agents without a cost.
export function startedCosts(started, costs) {
  const sum = { usd: 0, out: 0, helpers: 0 }, seen = new Set();
  for (const { conv } of started) {
    const c = conv ? obj(costs?.[conv]) : null;
    if (!c?.own) sum.out++;
    if (!c || seen.has(conv)) continue;
    seen.add(conv);
    sum.usd = cents(sum.usd + (num(c.cost) ?? 0));
    sum.helpers += count(c.helpers) ? c.helpers : 0;
  }
  return sum;
}
// What History calls their list.
export const startedName = (name, day) => `Started by ${name} in ${monthName(day)}`;

// The accounts Claude reads for it, by the names people have for them.
const READS = { slack: "Slack", gmail: "Gmail", googlecalendar: "Calendar" };
export const readsWithModel = (src) => Boolean(src?.meta?.connection) && has(READS, src.meta.kind ?? "");
// Why Reading has no Change.
export const READING_WHY = "Haiku is Claude's smallest model. It's part of what you approved for each source, so it can't be changed here.";
// The table's rows: [{ work, name, what, times, on, effort, change, today, month }] and its last one, { name, today, month }. assistant: whether
// it's the assistant now. One that was it this month keeps its Research, so that the rows add up.
export function costRows(v, { assistant = false, sources = [] } = {}) {
  const read = Object.keys(READS).filter((k) => sources.some((s) => readsWithModel(s) && s.meta.kind === k)).map((k) => READS[k]);
  const what = { reading: read.length ? andList(read) : v.works.reading.month.n ? "Searches in its setup, or accounts it read before" : "Nothing it reads needs a model", sorting: assistant ? "What's new, into tasks" : "What's new, into its report",
    writing: assistant ? "Replies, and answers in the chat" : "Answers and drafts in the chat", research: assistant ? "What it looks up by itself" : "From when it was your assistant" };
  const rows = WORKS.filter((w) => w !== "research" || assistant || v.works.research.month.n).map((w) => {
    const x = v.works[w], own = w !== "research" || assistant;
    return { work: w, name: workName(w), what: what[w], times: timesWords(x.month, x.mute, noPrice(v, w)), on: w === "reading" ? (read.length || x.month.n ? "Haiku" : "No model") : !own ? "" : runsOnWords(v.runs[w]), effort: own && v.runs[w]?.effort ? `${v.runs[w].effort} effort` : "",
      change: own && w !== "reading" && SUPPORTED_PROVIDERS.includes(v.runs[w]?.provider), today: shown(x.today, noPrice(v, w)), month: shown(x.month, noPrice(v, w)) };
  });
  return { rows, last: { name: partly(v) ? "Counted" : "Together", today: shown(v.today, unpriced(v)), month: shown(v.month, unpriced(v)) } };
}
