// What a conversation cost: its tokens (in, cache write, cache read, out), its model
// calls, its cost and its working time, summed from its transcript as scan.js reads
// it, and the same for a tree of conversations (one and every helper and sub-agent
// under it). No imports, so `node` can test it directly.
//
// scan.js keeps a running state per transcript (`fresh()`), feeds it each whole line
// it hasn't read yet (claudeAssistant/claudeUser/claudeCost, piLine, codexLine,
// agyLine), keeps the state in its cache beside the compactions, and turns it into a
// row's `totals` with totalsOf(). A tree's totals come from treeTotals().

// --- The rate table ---
// US dollars per million tokens: in, cw (cache write, 5-minute), cw1h (cache write,
// 1-hour), cr (cache read), out. `long`: the price of a call whose prompt (in, cache
// write and cache read together) is over `over` tokens. `fast`: what fast mode
// multiplies the price by. A model newer than every one of its line here is priced as the
// newest of them until it has a line of its own (standIn(), which says so); any other model
// that isn't here gets no estimate: no cost, never $0.
//
// Claude: Anthropic's prices from the claude-api skill (its model table, cached
// 2026-11-03, and shared/prompt-caching.md: a 5-minute write is 1.25x input, a 1-hour
// one 2x, a read 0.1x input except where it names another price; Opus 5.5's fast mode
// is 2x), matching models.dev; checked 2026-12-09 against Claude Code's own reported
// costs (an estimate from the transcript's tokens came to the same cent). Opus 5.6 and
// Sonnet 5.6: Anthropic's pricing and fast mode pages, read 2026-12-23.
// OpenAI and Google: models.dev (OpenCode's copy of it, ~/.cache/opencode/models.json,
// as of 2026-11-28), read 2026-12-09 (gpt-6.3-astra: 2026-12-23); `long` is its context tier. Google has no
// cache-write price there; a write is priced as input where none is given.
const CLAUDE = (inp, cr, out, more = {}) => ({ in: inp, cw: inp * 1.25, cw1h: inp * 2, cr, out, ...more });
const OPENAI = (inp, cw, cr, out, long) => ({ in: inp, cw: cw ?? inp, cr, out, ...(long ? { long: { over: 272000, in: long[0], cw: long[1] ?? long[0], cr: long[2], out: long[3] } } : {}) });
export const RATES = {
  "claude-fable-5-2": CLAUDE(8, 0.2, 40),
  "claude-mythos-5-2": CLAUDE(8, 0.2, 40),
  "claude-fable-5-1": CLAUDE(10, 0.25, 50),
  "claude-mythos-5-1": CLAUDE(10, 0.25, 50),
  "claude-fable-5": CLAUDE(10, 1, 50),
  "claude-mythos-5": CLAUDE(10, 1, 50),
  "claude-opus-5-6": CLAUDE(4, 0.2, 20, { fast: 2 }),
  "claude-opus-5-5": CLAUDE(4, 0.2, 20, { fast: 2 }),
  "claude-opus-5": CLAUDE(5, 0.5, 25),
  "claude-opus-4-8": CLAUDE(5, 0.5, 25),
  "claude-opus-4-7": CLAUDE(5, 0.5, 25),
  "claude-opus-4-6": CLAUDE(5, 0.5, 25),
  "claude-sonnet-5-6": CLAUDE(2, 0.1, 10),
  "claude-sonnet-5-5": CLAUDE(2, 0.1, 10),
  "claude-sonnet-5": CLAUDE(2, 0.2, 10),
  "claude-sonnet-4-6": CLAUDE(3, 0.3, 15),
  "claude-haiku-5-5": CLAUDE(0.1, 0.01, 0.5, { long: { over: 100000, ...CLAUDE(0.5, 0.05, 2.5) } }),
  "claude-haiku-4-5": CLAUDE(1, 0.1, 5),
  "gpt-6.3-astra": OPENAI(8, 10, 0.4, 40, [16, 20, 0.8, 60]),
  "gpt-6.2-astra": OPENAI(8, 10, 0.4, 40, [16, 20, 0.8, 60]),
  "gpt-6.2-sol": OPENAI(2, 2.5, 0.1, 10, [4, 5, 0.2, 15]),
  "gpt-6.1-sol": OPENAI(2, 2.5, 0.1, 10, [4, 5, 0.2, 15]),
  "gpt-6.1-terra": OPENAI(1, 1.25, 0.05, 5, [2, 2.5, 0.1, 7.5]),
  "gpt-6-astra": OPENAI(10, 12.5, 1, 50, [20, 25, 2, 75]),
  "gpt-6-sol": OPENAI(2, 2.5, 0.2, 10, [4, 5, 0.4, 15]),
  "gpt-6-luna": OPENAI(0.1, 0.125, 0.01, 0.5, [0.2, 0.25, 0.02, 0.75]),
  "gpt-5.6": OPENAI(4, 5, 0.4, 20, [8, 10, 0.8, 30]),
  "gpt-5.6-sol": OPENAI(4, 5, 0.4, 20, [8, 10, 0.8, 30]),
  "gpt-5.6-terra": OPENAI(2, 2.5, 0.2, 12, [4, 5, 0.4, 18]),
  "gpt-5.6-luna": OPENAI(0.2, 0.25, 0.02, 1.2, [0.4, 0.5, 0.04, 1.8]),
  "gpt-5.5": OPENAI(5, null, 0.5, 30, [10, null, 1, 45]),
  "gpt-5.4": OPENAI(2.5, null, 0.25, 15, [5, null, 0.5, 22.5]),
  "gpt-5.4-mini": OPENAI(0.75, null, 0.075, 4.5),
  "gpt-5.3-codex": OPENAI(1.75, null, 0.175, 14),
  "gpt-5.2": OPENAI(1.75, null, 0.175, 14),
  "gemini-4-neon": OPENAI(3, null, 0.15, 15),
  "gemini-4-carbon": OPENAI(2, null, 0.1, 10),
  "gemini-4-argon": OPENAI(2, null, 0.1, 10),
  "gemini-4-hydrogen": OPENAI(1.5, null, 0.075, 7.5),
};

// The table's entry for a model as an agent names it: Claude's dated ids
// (claude-haiku-4-5-20251001), a context suffix ([1m]) and Antigravity's effort
// (gemini-4-neon-high, claude-opus-5-5-high) are left off. { model, rate }, with `as` (whose
// rate it is) when the model is too new for the table; null when there's no rate to use.
export function rateOf(model) {
  let m = String(model ?? "").trim().toLowerCase().replace(/\[[^\]]*\]$/, "");
  if (RATES[m]) return { model: m, rate: RATES[m] };
  m = m.replace(/-\d{8}$/, "");
  if (RATES[m]) return { model: m, rate: RATES[m] };
  m = m.replace(/-(minimal|low|medium|high|xhigh|max)$/, "");
  if (RATES[m]) return { model: m, rate: RATES[m] };
  const as = standIn(m);
  return as ? { model: m, rate: RATES[as], as } : null;
}

// A model's line and its version in it: "claude-opus-5-6" is 5.6 of claude-opus,
// "gpt-6.3-astra" 6.3 of gpt-astra. Null for an id of another shape.
function lineOf(m) {
  const x = /^(claude-[a-z]+)-(\d{1,2})(?:-(\d{1,2}))?$/.exec(m) ?? /^(gpt|gemini)-(\d{1,2})(?:\.(\d{1,2}))?((?:-[a-z]+)*)$/.exec(m);
  return x ? { line: x[1] + (x[4] ?? ""), at: Number(x[2]) * 100 + Number(x[3] ?? 0) } : null;
}
// The model whose rate stands in for one that came out after the table was written: the
// newest of its line, only when this one is newer still. An older or in-between model that
// was left out gets none: its price isn't the newest one's.
export function standIn(m) {
  const own = lineOf(m);
  if (!own) return null;
  let best = null;
  for (const k of Object.keys(RATES)) {
    const l = lineOf(k);
    if (l?.line === own.line && (!best || l.at > best.at)) best = { k, at: l.at };
  }
  return best && own.at > best.at ? best.k : null;
}
// The stand-ins a state's estimate used: { "<model>": "<whose rate>" }, or null for none.
export function standInsOf(by) {
  const out = {};
  for (const [bucket, b] of Object.entries(by ?? {})) {
    const r = b.slice(0, 5).some((x) => x > 0) ? rateOf(bucket.split("@")[0]) : null;
    if (r?.as) out[r.model] = r.as;
  }
  return Object.keys(out).length ? out : null;
}

// --- The running state of one transcript ---
// by: { "<model>[@long|@fast]": [in, cacheWrite, cacheWrite1h, cacheRead, out, calls] };
// pc: Pi's own costs added up; rc: Claude Code's newest reported cost (cost-state);
// turns: [start, end] of each turn that ended, open: the one going on; last: the last
// Claude message id or Codex running total seen; model: Codex's model now;
// ids (when asked for): Claude message ids counted here (sub-agent transcripts keep
// each one's numbers too: [id, bucket, in, cw, cw1h, cr, out]), so a tree counts one
// message once.
export const fresh = (ids = null) => ({ by: {}, pc: 0, rc: null, turns: [], open: null, last: null, model: "", ...(ids ? { ids: [], idsWith: ids === "usage" } : {}) });

const n = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
const time = (v) => { const t = typeof v === "number" ? v : Date.parse(v ?? ""); return Number.isFinite(t) ? t : null; };
const SHORT = 14; // a message id's last characters: enough to tell them apart

// One model call: u = { in, cw, cw1h, cr, out }. The bucket says which price applies.
export function addCall(t, model, u, { fast = false } = {}) {
  const r = rateOf(model);
  const prompt = n(u.in) + n(u.cw) + n(u.cw1h) + n(u.cr);
  const bucket = `${r?.model ?? (String(model ?? "") || "?")}${fast && r?.rate.fast ? "@fast" : r?.rate.long && prompt > r.rate.long.over ? "@long" : ""}`;
  const b = t.by[bucket] ?? (t.by[bucket] = [0, 0, 0, 0, 0, 0]);
  b[0] += n(u.in); b[1] += n(u.cw); b[2] += n(u.cw1h); b[3] += n(u.cr); b[4] += n(u.out); b[5] += 1;
  return bucket;
}

// --- Working time: turns ---
// A turn starts at a prompt and ends at the last line the agent wrote before the next
// prompt; waits between turns don't count. A line of the agent's before any prompt
// starts a turn of its own (a transcript that begins mid-turn).
export function promptAt(t, at) {
  if (at == null) return;
  if (t.open && t.open[1] > t.open[0]) t.turns.push(t.open);
  t.open = [at, at];
}
export function agentAt(t, at) {
  if (at == null) return;
  if (!t.open) t.open = [at, at];
  else if (at > t.open[1]) t.open[1] = at;
}
// Every turn, the one still going on included.
export const turnsOf = (t) => (t.open && t.open[1] > t.open[0] ? [...t.turns, t.open] : [...t.turns]);
// The time stretches cover, overlaps counted once.
export function merged(intervals) {
  const list = intervals.filter((x) => x[1] > x[0]).sort((a, b) => a[0] - b[0]);
  let ms = 0, s = null, e = null;
  for (const [a, b] of list) {
    if (s === null || a > e) { if (s !== null) ms += e - s; s = a; e = b; } else if (b > e) e = b;
  }
  return s === null ? ms : ms + e - s;
}
// The same stretches as a list, those that touch made into one.
export function joined(intervals) {
  const out = [];
  for (const [a, b] of intervals.filter((x) => x[1] > x[0]).sort((x, y) => x[0] - y[0])) {
    const l = out[out.length - 1];
    if (l && a <= l[1]) l[1] = Math.max(l[1], b); else out.push([a, b]);
  }
  return out;
}
export const workOf = (t) => turnsOf(t).reduce((ms, [a, b]) => ms + (b - a), 0);

// --- Claude Code ---
// Its transcript is read line by line without parsing the big ones (totalsLine() finds
// these pieces in the bytes): an assistant line's message id, model, usage object (its
// JSON) and time; a user line's time and whether it's a prompt (not a tool's result
// or a meta line); a cost-state line's total. One message is written on several
// lines, each with the same id and usage: it counts once.
// The ids a state keeps, as a set while it's being read (not kept in the cache).
const idSets = new WeakMap();
const idSet = (t) => {
  if (!idSets.has(t)) idSets.set(t, new Set(t.ids.map((x) => (Array.isArray(x) ? x[0] : x))));
  return idSets.get(t);
};
export function claudeAssistant(t, { id = null, model = "", usage = null, at = null } = {}) {
  agentAt(t, at);
  if (!usage || !model || model === "<synthetic>") return;
  const short = id ? String(id).slice(-SHORT) : null;
  if (short && short === t.last) return;
  if (short && t.ids && idSet(t).has(short)) return;
  t.last = short;
  const c = usage.cache_creation;
  const has = c && (c.ephemeral_5m_input_tokens != null || c.ephemeral_1h_input_tokens != null);
  const u = { in: usage.input_tokens, cw: has ? c.ephemeral_5m_input_tokens : usage.cache_creation_input_tokens, cw1h: has ? c.ephemeral_1h_input_tokens : 0, cr: usage.cache_read_input_tokens, out: usage.output_tokens };
  const bucket = addCall(t, model, u, { fast: usage.speed === "fast" });
  if (t.ids && short) { t.ids.push(t.idsWith ? [short, bucket, n(u.in), n(u.cw), n(u.cw1h), n(u.cr), n(u.out)] : short); idSet(t).add(short); }
}
export function claudeUser(t, { prompt = false, at = null } = {}) {
  if (prompt) promptAt(t, at); else agentAt(t, at);
}
export function claudeCost(t, usd) {
  if (Number.isFinite(Number(usd)) && Number(usd) >= 0) t.rc = Math.max(t.rc ?? 0, Number(usd));
}
// What the head of a Claude line (its first few hundred bytes) says it is: "assistant",
// "user", "cost" or null. User and assistant lines start with "parentUuid"; the type of
// a user line comes before its message, an assistant's message starts with its model.
export function claudeKind(head) {
  if (head.startsWith('{"type":"cost-state"')) return "cost";
  if (head.includes('"message":{"model":"')) return "assistant";
  if (head.includes('"type":"user","message":')) return "user";
  return null;
}
// An assistant line's head: its message's model and id.
export function claudeHeadFacts(head) {
  const m = /"message":\{"model":"([^"]*)","id":"([^"]*)"/.exec(head) ?? /"message":\{"model":"([^"]*)"/.exec(head);
  return { model: m?.[1] ?? "", id: m?.[2] ?? null };
}

// --- Pi ---
// { type: "message", message: { role, model, usage: { input, output, cacheRead,
// cacheWrite, cost: { total } } } }: Pi prices each call itself.
export function piLine(t, o) {
  if (o?.type !== "message") return;
  const m = o.message ?? {};
  const at = time(o.timestamp) ?? time(m.timestamp);
  if (m.role === "user") { promptAt(t, at); return; }
  if (m.role !== "assistant" && m.role !== "toolResult") return;
  agentAt(t, at);
  const u = m.usage;
  if (m.role !== "assistant" || !u) return;
  const tokens = n(u.input) + n(u.output) + n(u.cacheRead) + n(u.cacheWrite);
  if (!tokens) return; // a call that failed before any came back
  addCall(t, m.model, { in: u.input, cw: u.cacheWrite, cr: u.cacheRead, out: u.output });
  t.pc += n(u.cost?.total);
}

// --- Codex ---
// Its rollout file: a turn starts at task_started; token_count events carry the
// thread's running total and the last call's usage (input includes the cached part).
// The same total written twice is one call.
export function codexLine(t, o) {
  const p = o?.payload ?? {};
  const at = time(o?.timestamp);
  if (o?.type === "turn_context" && p.model) { t.model = String(p.model); return; }
  if (o?.type === "event_msg" && p.type === "task_started") { promptAt(t, at); return; }
  if (o?.type === "event_msg" && p.type === "user_message") return;
  if (o?.type === "response_item" && (p.role === "user" || p.role === "developer")) return;
  if (o?.type !== "event_msg" && o?.type !== "response_item") return;
  agentAt(t, at);
  if (p.type !== "token_count" || !p.info) return;
  const total = n(p.info.total_token_usage?.total_tokens);
  const u = p.info.last_token_usage;
  if (!u || !total || total === t.last) return;
  t.last = total;
  addCall(t, t.model, { in: n(u.input_tokens) - n(u.cached_input_tokens), cw: u.cache_write_input_tokens, cr: u.cached_input_tokens, out: u.output_tokens });
}

// --- Antigravity ---
// Its transcript's steps: USER_INPUT is a prompt; PLANNER_RESPONSE is a model call
// (input without the cached part, cache read, output); the model's other steps are
// its work. Times are to the second.
export function agyLine(t, o) {
  const at = time(o?.created_at);
  if (o?.type === "USER_INPUT") { promptAt(t, at); return; }
  if (o?.source !== "MODEL") return;
  agentAt(t, at);
  if (o.type !== "PLANNER_RESPONSE") return;
  const u = { in: o.input_tokens, cr: o.cache_read_tokens, out: o.output_tokens };
  if (!(n(u.in) + n(u.cr) + n(u.out))) return;
  addCall(t, o.model, u);
}
// An Antigravity line's head (its fields before the big ones), parsed by hand.
export function agyHead(head) {
  const s = (k) => new RegExp(`"${k}":\\s*"([^"]*)"`).exec(head)?.[1];
  const o = { type: s("type"), source: s("source"), created_at: s("created_at"), model: s("model") };
  for (const k of ["input_tokens", "cache_read_tokens", "output_tokens"]) {
    const v = new RegExp(`"${k}":\\s*"?(\\d+)`).exec(head)?.[1];
    if (v != null) o[k] = Number(v);
  }
  return o;
}

// --- A line of any of them ---
// One whole line of a transcript, data[a, b), into a running state.
// Claude's lines can be megabytes (a tool's output, a big file written): only the
// pieces needed are found in the bytes and parsed, never the whole line.
// The pieces are made at the first line: Herdr's window loads this file too, and has no Buffer.
let USAGE, STAMP, TOOL_RESULT, ANSWERS, META, COMPACT_SUMMARY, COST_STATE;
const HEAD_BYTES = 640, PARENT_UUID = 0x70;
function pieces() {
  [USAGE, STAMP, TOOL_RESULT, ANSWERS, META, COMPACT_SUMMARY, COST_STATE] = ['"usage":{', '"timestamp":"', '"toolUseResult":', '"toolUseResult":{"questions":', '"isMeta":true', '"isCompactSummary":true', '{"type":"cost-state"'].map((s) => Buffer.from(s));
}
export function totalsLine(provider, data, a, b, t, folders = null) {
  if (!USAGE) pieces();
  if (provider === "claude") {
    // Only user and assistant lines ({"parentUuid":…) and cost-state lines count; the
    // rest (snapshots, requests kept for debugging) are passed over unread.
    if (data[a + 2] !== PARENT_UUID && data.compare(COST_STATE, 0, COST_STATE.length, a, Math.min(b, a + COST_STATE.length)) !== 0) return;
    const head = data.toString("utf8", a, Math.min(b, a + HEAD_BYTES));
    const kind = claudeKind(head);
    if (!kind) return;
    const line = data.subarray(a, b);
    if (kind === "cost") { claudeCost(t, JSON.parse(line.toString("utf8")).totalCostUSD); return; }
    if (kind === "assistant") {
      const { model, id } = claudeHeadFacts(head);
      // The message's usage is its last object of that name; the line's time comes after it.
      const u = line.lastIndexOf(USAGE);
      const end = u >= 0 ? objectEnd(line, u + USAGE.length - 1) : -1;
      const usage = end > 0 ? JSON.parse(line.toString("utf8", u + USAGE.length - 1, end + 1)) : null;
      claudeAssistant(t, { id, model, usage, at: stampAt(line, Math.max(0, end)) });
      return;
    }
    // A user line: a prompt, or a tool's result (part of the agent's turn), except your
    // answers to its questions (AskUserQuestion): the wait for them is yours, so they
    // start a turn like a prompt. Claude's own notes (meta lines: a command's output,
    // what it adds to a prompt) and a compaction's summary (written when a turn needed
    // room, or on /compact between turns) are neither.
    const s = line.indexOf(STAMP);
    const r = line.indexOf(TOOL_RESULT, Math.max(0, s)), tool = r >= 0;
    if (!tool && (line.indexOf(META) >= 0 || line.indexOf(COMPACT_SUMMARY) >= 0)) return;
    const answer = tool && line.compare(ANSWERS, 0, ANSWERS.length, r, Math.min(line.length, r + ANSWERS.length)) === 0;
    claudeUser(t, { prompt: answer || !tool, at: stampAt(line, Math.max(0, s)) });
  } else if (provider === "antigravity") {
    // Its steps' fields come before their content, which can be big.
    const o = agyHead(data.toString("utf8", a, Math.min(b, a + HEAD_BYTES)));
    agyLine(t, o.type === "PLANNER_RESPONSE" && o.input_tokens == null && b - a < (1 << 20) ? JSON.parse(data.toString("utf8", a, b)) : o);
  } else if (provider === "pi") piLine(t, JSON.parse(data.toString("utf8", a, b)));
  else if (provider === "codex") {
    const o = JSON.parse(data.toString("utf8", a, b)), dir = folders && (o.type === "session_meta" || o.type === "turn_context") ? o.payload?.cwd : null;
    if (typeof dir === "string" && dir && !folders.includes(dir)) folders.push(dir);
    codexLine(t, o);
  }
}
// Where the JSON object starting at buf[i] ('{') ends (its '}'), or -1.
function objectEnd(buf, i) {
  let depth = 0, str = false;
  for (let j = i; j < buf.length; j++) {
    const c = buf[j];
    if (str) { if (c === 92) j++; else if (c === 34) str = false; continue; }
    if (c === 34) str = true;
    else if (c === 123) depth++;
    else if (c === 125 && --depth === 0) return j;
  }
  return -1;
}
// The first "timestamp" at or after `from` in a line, as ms.
function stampAt(line, from) {
  const i = line.indexOf(STAMP, from);
  if (i < 0) return null;
  const s = i + STAMP.length, e = line.indexOf(34, s);
  const t = e > s && e - s < 40 ? Date.parse(line.toString("utf8", s, e)) : NaN;
  return Number.isFinite(t) ? t : null;
}

// --- Totals ---
// A state's numbers and cost: the cost of each bucket from the rate table, null when
// one with tokens has no price (`missing` names its models).
export function costOf(by) {
  let cost = 0;
  const missing = [];
  for (const [bucket, b] of Object.entries(by ?? {})) {
    const [model, kind] = bucket.split("@");
    const r = rateOf(model)?.rate;
    if (!r) { if (b.slice(0, 5).some((x) => x > 0)) missing.push(model); continue; }
    const p = kind === "long" && r.long ? r.long : r;
    const x = kind === "fast" && r.fast ? r.fast : 1;
    cost += x * (b[0] * p.in + b[1] * p.cw + b[2] * (p.cw1h ?? p.cw) + b[3] * p.cr + b[4] * p.out) / 1e6;
  }
  return { cost: missing.length ? null : cost, missing };
}
const round = (usd) => (usd == null ? null : Math.round(usd * 1e4) / 1e4);
const sums = (by) => {
  const s = [0, 0, 0, 0, 0, 0];
  for (const b of Object.values(by ?? {})) for (let i = 0; i < 6; i++) s[i] += b[i];
  return s;
};

// A row's totals. `reported`: the cost Claude Code reported for this conversation
// elsewhere (its status line), beside the transcript's own cost-state. `sub`: a
// sub-agent's, whose cost Claude Code reports only as part of its parent's.
// - Claude: its reported cost, the newest; Claude Code counts everything its process
//   paid for, its sub-agents and small side calls too, so it's never less than the
//   transcript's own estimate. One that is less is older than the transcript (a
//   conversation still going since it last reported): the estimate is used instead.
// - Pi: the costs Pi wrote; when it wrote none for calls with tokens (it doesn't
//   know the model's price), the estimate.
// - Otherwise the estimate from the rate table, or none when a model has no rate.
// `standIns` is there only on an estimate that priced a model too new for the table
// (standInsOf()), so whoever shows it can say whose rates those are.
export function totalsOf(t, provider, { reported = null, sub = false } = {}) {
  const [inp, cw, cw1h, cr, out, calls] = sums(t?.by);
  const est = costOf(t?.by);
  let cost = est.cost, costKind = est.cost == null ? null : "estimated";
  if (provider === "claude" && !sub) {
    const r = Math.max(t?.rc ?? -1, reported != null && Number.isFinite(Number(reported)) ? Number(reported) : -1);
    if (r >= 0 && (est.cost == null || r >= est.cost * 0.99 - 0.01)) { cost = r; costKind = "reported"; }
  } else if (provider === "pi" && t?.pc > 0) { cost = t.pc; costKind = "reported"; }
  const standIns = costKind === "estimated" ? standInsOf(t?.by) : null;
  return { in: inp, cacheWrite: cw + cw1h, cacheRead: cr, out, calls, cost: round(cost), costKind, workMs: workOf(t ?? fresh()), ...(standIns ? { standIns } : {}) };
}

// A tree's totals: entries are its conversations, root first, each
// { key, provider, totals, turns, ids, inParent } (ids: the Claude message ids its
// state kept). A Claude message counted in an earlier entry isn't counted again: its
// tokens, its call and its estimated cost come off. An entry `inParent` (a Claude
// sub-agent whose parent's cost was reported: that cost holds its) adds its tokens
// but not its cost. Working time: every entry's turns merged. costKind: "reported",
// "estimated" or "mixed"; null when nothing has a cost.
export function treeTotals(entries) {
  const out = { in: 0, cacheWrite: 0, cacheRead: 0, out: 0, calls: 0, cost: null, costKind: null, workMs: 0 };
  const seen = new Set();
  const kinds = new Set();
  let cost = 0, any = false;
  const turns = [];
  for (const e of entries) {
    const t = e.totals;
    if (!t) continue;
    let dup = { in: 0, cw: 0, cr: 0, out: 0, calls: 0, by: {} };
    for (const x of e.ids ?? []) {
      const id = Array.isArray(x) ? x[0] : x;
      if (!seen.has(id)) { seen.add(id); continue; }
      if (!Array.isArray(x)) continue;
      dup.in += x[2]; dup.cw += x[3] + x[4]; dup.cr += x[5]; dup.out += x[6]; dup.calls += 1;
      const b = dup.by[x[1]] ?? (dup.by[x[1]] = [0, 0, 0, 0, 0, 0]);
      for (let i = 0; i < 5; i++) b[i] += x[i + 2];
      b[5] += 1;
    }
    out.in += t.in - dup.in; out.cacheWrite += t.cacheWrite - dup.cw; out.cacheRead += t.cacheRead - dup.cr; out.out += t.out - dup.out; out.calls += t.calls - dup.calls;
    if (t.cost != null && !e.inParent) {
      const off = t.costKind === "estimated" && dup.calls ? costOf(dup.by).cost ?? 0 : 0;
      cost += t.cost - off; any = true; kinds.add(t.costKind);
    }
    turns.push(...(e.turns ?? []));
  }
  out.cost = any ? round(cost) : null;
  out.costKind = !any ? null : kinds.size > 1 ? "mixed" : [...kinds][0];
  out.workMs = merged(turns);
  return out;
}

// Families added up: each { totals, turns } is one conversation with its own Claude sub-agents (what scan.js --phone
// tells as `family` and `turns`). Gives what treeTotals() gives for the tree they make.
export function addFamilies(list) {
  const out = { in: 0, cacheWrite: 0, cacheRead: 0, out: 0, calls: 0, cost: null, costKind: null, workMs: 0 };
  const kinds = new Set();
  for (const { totals: t } of list) {
    if (!t) continue;
    for (const k of ["in", "cacheWrite", "cacheRead", "out", "calls"]) out[k] += t[k];
    if (t.cost != null) { out.cost = (out.cost ?? 0) + t.cost; kinds.add(t.costKind); }
  }
  out.cost = round(out.cost);
  out.costKind = !kinds.size ? null : kinds.size > 1 ? "mixed" : [...kinds][0];
  out.workMs = merged(list.flatMap((x) => (x.totals ? x.turns ?? [] : [])));
  return out;
}
