// Always-on agents: a named agent per workspace that watches approved sources, keeps one saved report per
// commitment or decision, and puts only what needs the person into Needs you. No imports, so `node` can test it.
// Copied, the same, where the Agents row, the agent's screen and Needs you need it (scripts/copies.txt).
//
// Identity: an agent is (workspace id, agent id, generation). The id is a slug of its first name and never
// changes on a rename; a removed agent's id is retired, so a new agent with the same name gets another id, and
// its generation (`gen`) is new every time, so nothing saved or sent for the old one is taken by the new one
// (belongsTo(), acceptDelivery()). Its project is a label only: hiding a project changes nothing here.
//
// Private data, never in a checkout or a vault: ~/.herdr/always-on/<ws id>/agents.json (the workspace's agents and
// retired ids) and ~/.herdr/always-on/<ws id>/<agent id>/state.json (live) or demo.json (the bundled sample's
// replay, so the demo never touches live progress). A file that doesn't parse is marked corrupt: it shows
// nothing, runs no check and can't be written back (serializeState() throws); the caller keeps it aside
// (corruptAside()) before it starts again.
//
// A state holds per source its cursor (the position after the last saved page), the observations seen (by item id,
// their revision), and the findings: one per commitment or decision, its own id (the review's key), its thread,
// its evidence (validated references only, from the page), its status (open, resolved), its alert class (alert,
// track, recap, quiet) and, once a deadline crossed its threshold, when it was raised. Reading, handling and
// resolving are separate: only evidence of completion resolves.

export const VERSION = 1;
export const PAGE_MAX_BYTES = 64 * 1024;
export const PAGE_LIMIT = 20;
export const TEXT_MAX = 280;
export const DUE_WITHIN_MIN = 120;
export const DEFAULT_HOURS = { from: "09:00", to: "18:00", days: "weekdays" };
export const DEFAULT_CADENCE = 10;
export const DAILY_TURNS = 20;
export const ROOT = ".herdr/always-on";
export const KEY_PREFIX = "aoa:";
// Shared state (the switcher's always.js has the fields): the store, the screens' asks, their answers, and which agent
// the agent screen shows ({ ws, agent | "new", at }).
export const STORE_KEY = "workspaces.always";
export const ASK_KEY = "workspaces.always.ask";
export const ANSWER_KEY = "workspaces.always.answer";
export const OPEN_KEY = "workspaces.always.open";
const ASK_TTL = 15000;
// An ask added to the queue (the last 32, 15 s old at most), and the asks not done yet (notif.js pushQueue/drainQueue's rule).
export function pushAsk(queue, item, now, id) {
  const list = (Array.isArray(queue) ? queue : []).filter((a) => a && typeof a === "object" && now - (a.at ?? 0) < ASK_TTL);
  return [...list, { ...item, id, at: now }].slice(-32);
}
export function drainAsks(queue, seen, now) {
  const list = Array.isArray(queue) ? queue : [], done = new Set(seen ?? []);
  return { run: list.filter((a) => a && typeof a === "object" && a.id != null && !done.has(a.id) && now - (a.at ?? 0) < ASK_TTL), seen: list.map((a) => a?.id).filter((x) => x != null) };
}

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === "string" ? v : "");
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const plainId = (v) => typeof v === "string" && PLAIN.test(v);

// --- identity ---

export function slug(name) {
  const s = String(name ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/, "");
  return s || "agent";
}
// Ids the agent screen's route keeps for itself ("show/agent/<ws>/new" is setup): never an agent's.
export const RESERVED_IDS = new Set(["new"]);
// A free id for a name: its slug, else the slug with -2, -3… `taken` holds every id in use or retired.
export function newAgentId(name, taken = []) {
  const base = slug(name), used = new Set([...arr(taken), ...RESERVED_IDS]);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
}
const newGen = (now) => `${Math.floor(now).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function newAgent({ ws, name, preset, account = null, project = null, id = null, now = Date.now(), taken = [], gen = null } = {}) {
  if (!plainId(ws)) throw new Error("an agent needs a workspace");
  const nm = String(name ?? "").trim();
  if (!nm) throw new Error("an agent needs a name");
  if (!str(preset).trim()) throw new Error("an agent needs a preset");
  const aid = id ?? newAgentId(nm, taken);
  if (!plainId(aid) || RESERVED_IDS.has(aid)) throw new Error("not an agent id");
  return { v: VERSION, id: aid, gen: gen ?? newGen(now), ws, name: nm.slice(0, 80), preset: String(preset).trim(), account, project, created: now, mode: "trial", paused: false, watches: [] };
}
export const agentKey = (a) => `${a?.ws}/${a?.id}`;
export function renameAgent(a, name) {
  const nm = String(name ?? "").trim();
  if (!nm) throw new Error("an agent needs a name");
  return { ...a, name: nm.slice(0, 80) };
}

// --- watches ---

export function newWatch({ instruction, sources = [], until = null, hours = DEFAULT_HOURS, cadence = DEFAULT_CADENCE, dueWithin = DUE_WITHIN_MIN, now = Date.now(), id = null } = {}) {
  return {
    id: id ?? `w${Math.floor(now).toString(36)}`, instruction: String(instruction ?? "").trim(), sources: arr(sources).filter(plainId),
    until, hours: { ...DEFAULT_HOURS, ...(obj(hours) ?? {}) }, cadence: Number(cadence) > 0 ? Number(cadence) : DEFAULT_CADENCE,
    alert: { dueWithin: Number(dueWithin) > 0 ? Number(dueWithin) : DUE_WITHIN_MIN }, state: "active", created: now,
  };
}

// --- the workspace's agents file ---

export const agentsPath = (home, ws) => `${home}/${ROOT}/${ws}/agents.json`;
export const emptyAgentsFile = () => ({ v: VERSION, agents: [], retired: [] });
export const takenIds = (file) => [...arr(file?.agents).map((a) => a.id), ...arr(file?.retired)];
export function addAgent(file, a) {
  if (file?.corrupt) throw new Error("the agents file is corrupt");
  if (takenIds(file).includes(a.id)) throw new Error(`an agent ${a.id} exists or existed`);
  return { ...file, agents: [...arr(file.agents), a] };
}
export function updateAgent(file, id, fn) {
  if (file?.corrupt) throw new Error("the agents file is corrupt");
  return { ...file, agents: arr(file.agents).map((a) => (a.id === id ? fn(a) : a)) };
}
export function removeAgent(file, id) {
  if (file?.corrupt) throw new Error("the agents file is corrupt");
  if (!arr(file.agents).some((a) => a.id === id)) return file;
  return { ...file, agents: arr(file.agents).filter((a) => a.id !== id), retired: [...new Set([...arr(file.retired), id])] };
}
const agentOk = (a) => obj(a) && plainId(a.id) && !RESERVED_IDS.has(a.id) && plainId(a.ws) && typeof a.gen === "string" && a.gen && typeof a.name === "string";
export function parseAgentsFile(text) {
  if (!String(text ?? "").trim()) return emptyAgentsFile();
  let j;
  try { j = JSON.parse(text); } catch { return { ...emptyAgentsFile(), corrupt: "not JSON" }; }
  if (!obj(j) || j.v !== VERSION || !Array.isArray(j.agents) || !j.agents.every(agentOk)) return { ...emptyAgentsFile(), corrupt: "not an agents file" };
  return { v: VERSION, agents: j.agents, retired: arr(j.retired).filter(plainId) };
}
export function serializeAgentsFile(file) {
  if (file?.corrupt) throw new Error("the agents file is corrupt: keep it aside first");
  return `${JSON.stringify({ v: VERSION, agents: arr(file.agents), retired: arr(file.retired) }, null, 2)}\n`;
}

// --- state ---

export const statePath = (home, a, { demo = false } = {}) => `${home}/${ROOT}/${a.ws}/${a.id}/${demo ? "demo" : "state"}.json`;
export const emptyState = () => ({ v: VERSION, gen: null, cursors: {}, seen: {}, findings: {}, checks: {}, turns: { day: null, used: 0 }, replay: -1 });
export const stateFor = (a) => ({ ...emptyState(), gen: a?.gen ?? null });
export const belongsTo = (a, st) => Boolean(a && st && !st.corrupt && st.gen && st.gen === a.gen);
export const acceptDelivery = (a, d) => Boolean(a && d && d.agent === a.id && d.gen === a.gen && (d.ws == null || d.ws === a.ws));

export function parseState(text) {
  if (!String(text ?? "").trim()) return emptyState();
  let j;
  try { j = JSON.parse(text); } catch { return { ...emptyState(), corrupt: "not JSON" }; }
  if (!obj(j) || j.v !== VERSION) return { ...emptyState(), corrupt: "not a state file of this version" };
  for (const k of ["cursors", "seen", "findings", "checks"]) if (j[k] != null && !obj(j[k])) return { ...emptyState(), corrupt: `damaged ${k}` };
  return { ...emptyState(), ...j, cursors: j.cursors ?? {}, seen: j.seen ?? {}, findings: j.findings ?? {}, checks: j.checks ?? {}, turns: obj(j.turns) ?? { day: null, used: 0 } };
}
export function serializeState(st) {
  if (!st || st.corrupt) throw new Error("this state is corrupt: keep its file aside first");
  return `${JSON.stringify(st, null, 1)}\n`;
}
export function corruptAside(path, now = Date.now()) {
  return `${path}.corrupt-${new Date(now).toISOString().replace(/[-:]/g, "").replace(/\..*$/, "")}`;
}

// --- the version 1 page ---

const OFFSET_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?([+-]\d\d:\d\d|Z)$/;
// Secrets a source might echo: never kept, shown or sent to a review.
const SECRET = /(xox[abposr]-[A-Za-z0-9-]{8,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b[Bb]earer\s+[A-Za-z0-9._~+/-]{16,}=*)/g;
const SECRET_TEST = new RegExp(SECRET.source);
export const redact = (s) => String(s ?? "").replace(SECRET, "[secret removed]");
const clip = (s, n = TEXT_MAX) => { const t = redact(s).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// A source reference: an https url on an approved origin, or a relative path inside an approved folder.
export function refOk(ref, { folders = [], origins = [] } = {}) {
  const r = obj(ref);
  if (!r) return false;
  if (r.url != null) {
    if (r.path != null) return false;
    let u;
    try { u = new URL(String(r.url)); } catch { return false; }
    // No credentials in it, in its user part or anywhere in its text (a token in a query).
    if (u.protocol !== "https:" || u.username || u.password || SECRET_TEST.test(String(r.url)) || /[\s<>"]/.test(String(r.url))) return false;
    return arr(origins).includes(u.origin);
  }
  const p = str(r.path);
  if (!p || p.startsWith("/") || p.startsWith("~") || p.includes("\\") || p.split("/").some((x) => x === ".." || x === "." || x === "")) return false;
  if (r.line != null && !(Number.isInteger(r.line) && r.line > 0)) return false;
  return arr(folders).some((f) => p.startsWith(`${String(f).replace(/\/+$/, "")}/`));
}
const refOf = (it) => (it.url != null ? { url: it.url } : { path: it.path, ...(it.line != null ? { line: it.line } : {}) });

// A page checked against the exchange: { ok, error }. `cursor` is the position it was asked from.
export function validatePage(page, { limit = PAGE_LIMIT, cursor = null, bytes = null, folders = [], origins = [] } = {}) {
  if (bytes != null && bytes > PAGE_MAX_BYTES) return { ok: false, error: `the page is over ${PAGE_MAX_BYTES / 1024} KiB` };
  const p = obj(page);
  if (!p) return { ok: false, error: "the page isn't a JSON object" };
  if (p.version !== VERSION) return { ok: false, error: `the page isn't version ${VERSION}` };
  if (!Array.isArray(p.items)) return { ok: false, error: "the page has no items list" };
  if (p.items.length > limit) return { ok: false, error: `the page has ${p.items.length} items, over its limit of ${limit}` };
  if (!(p.next === null || (typeof p.next === "string" && p.next.length <= 512))) return { ok: false, error: "next isn't a string or null" };
  if (typeof p.more !== "boolean") return { ok: false, error: "more isn't true or false" };
  if (p.more && (p.next == null || p.next === cursor)) return { ok: false, error: "the page says there's more but repeats its cursor" };
  const ids = new Set();
  for (const [i, it] of p.items.entries()) {
    const at = `item ${i + 1}`;
    if (!obj(it)) return { ok: false, error: `${at} isn't an object` };
    if (!plainId(it.id)) return { ok: false, error: `${at} has no plain id` };
    if (ids.has(it.id)) return { ok: false, error: `${at} repeats id ${it.id}` };
    ids.add(it.id);
    if (!str(it.thread) || it.thread.length > 128) return { ok: false, error: `${at} has no thread` };
    if (!(Number.isInteger(it.revision) && it.revision >= 1)) return { ok: false, error: `${at} has no revision` };
    if (!OFFSET_TIME.test(str(it.at)) || Number.isNaN(Date.parse(it.at))) return { ok: false, error: `${at} has no time with an offset` };
    if (!str(it.author)) return { ok: false, error: `${at} has no author` };
    if (typeof it.text !== "string") return { ok: false, error: `${at} has no text` };
    if (!refOk(refOf(it), { folders, origins })) return { ok: false, error: `${at}'s reference isn't approved` };
  }
  return { ok: true };
}

// The page's observations not seen yet at their revision (a higher revision supersedes).
export function freshItems(st, source, page) {
  const seen = obj(st?.seen?.[source]) ?? {};
  return arr(page?.items).filter((it) => !(Number(seen[it.id] ?? 0) >= it.revision));
}
// A bounded, cleaned observation for a review (and for the evidence kept).
export const observation = (source, it) => ({ source, id: it.id, thread: clip(it.thread, 128), revision: it.revision, at: it.at, author: clip(it.author, 80), text: clip(it.text), ref: refOf(it) });

// --- reviews ---

const KINDS = new Set(["request", "promise", "decision", "change"]);
const ALERTS = new Set(["alert", "track", "recap", "quiet"]);
// A review's answer checked against the observations it was given and the findings already saved. Only keys,
// words and ids come from the review: references come from the observations, never from the review's text.
// Returns { ok, error, ops }.
export function validateReview(review, obs, st) {
  const r = obj(review);
  if (!r || !Array.isArray(r.findings)) return { ok: false, error: "the review has no findings list" };
  const byId = new Map(arr(obs).map((o) => [o.id, o]));
  const ops = [], keys = new Set();
  for (const [i, f] of r.findings.entries()) {
    const at = `finding ${i + 1}`;
    if (!obj(f) || !plainId(f.key)) return { ok: false, error: `${at} has no plain key` };
    if (keys.has(f.key)) return { ok: false, error: `${at} repeats ${f.key}` };
    keys.add(f.key);
    const old = st?.findings?.[f.key] ?? null;
    const ev = arr(f.evidence);
    if (!ev.length || !ev.every((id) => byId.has(id))) return { ok: false, error: `${at} cites evidence it wasn't given` };
    const status = f.status ?? old?.status ?? "open";
    if (status !== "open" && status !== "resolved") return { ok: false, error: `${at} has an unknown status` };
    const alert = f.alert ?? old?.alert ?? "recap";
    if (!ALERTS.has(alert)) return { ok: false, error: `${at} has an unknown alert class` };
    const kind = f.kind ?? old?.kind ?? "request";
    if (!KINDS.has(kind)) return { ok: false, error: `${at} has an unknown kind` };
    if (!old && !str(f.title).trim()) return { ok: false, error: `${at} is new and has no title` };
    if (f.due != null && (!OFFSET_TIME.test(str(f.due)) || Number.isNaN(Date.parse(f.due)))) return { ok: false, error: `${at}'s due time has no offset` };
    ops.push({ key: f.key, status, alert, kind, title: f.title, who: f.who, reason: f.reason, next: f.next, due: f.due, evidence: ev.map((id) => byId.get(id)) });
  }
  return { ok: true, ops };
}

const evKey = (e) => `${e.source}/${e.id}@${e.revision}`;
// The review's ops on the state: findings made or updated, a resolution only with new evidence, a person's
// handling and snooze kept. The page's observations count as seen and the cursor moves to `next`, together.
export function applyReview(st, { source, page, ops = [], now, check = true }) {
  const findings = { ...st.findings };
  const t = typeof now === "number" ? now : Date.parse(now);
  for (const op of ops) {
    const old = findings[op.key];
    const ev = [...arr(old?.evidence)];
    for (const e of op.evidence) if (!ev.some((x) => evKey(x) === evKey(e))) ev.push(e);
    const added = ev.length > arr(old?.evidence).length;
    // A resolution needs evidence it hadn't seen: a reworded summary of the same evidence keeps its status.
    const status = op.status === "resolved" && old?.status !== "resolved" && old && !added ? old.status : op.status;
    const f = {
      id: op.key, kind: op.kind, title: clip(op.title ?? old?.title ?? "", 120), who: clip(op.who ?? old?.who ?? "", 80),
      thread: old?.thread ?? op.evidence[0].thread, source: old?.source ?? source,
      status, alert: op.alert, reason: clip(op.reason ?? old?.reason ?? ""), next: clip(op.next ?? old?.next ?? ""),
      due: op.due ?? old?.due ?? null, evidence: ev.slice(-20),
      opened: old?.opened ?? t, updated: t, at: op.evidence[op.evidence.length - 1].at,
    };
    if (status === "resolved") f.resolvedAt = old?.resolvedAt ?? t;
    for (const k of ["handled", "snoozed", "raisedAt", "seenAt"]) if (old?.[k] != null) f[k] = old[k];
    findings[op.key] = f;
  }
  const seen = { ...st.seen, [source]: { ...(st.seen?.[source] ?? {}) } };
  for (const it of arr(page?.items)) seen[source][it.id] = Math.max(Number(seen[source][it.id] ?? 0), it.revision);
  const out = { ...st, findings, seen, cursors: { ...st.cursors, [source]: page?.next ?? st.cursors?.[source] ?? null } };
  if (check) out.checks = { ...st.checks, [source]: { ...(st.checks?.[source] ?? {}), lastOk: t } };
  return out;
}

// Deadlines: an open promise whose due time is within its threshold is raised once (raisedAt), saved with the
// check that saw it, so the alert doesn't come again on the next poll. Returns { state, raised: [ids] }.
export function raiseDue(st, now, { dueWithin = DUE_WITHIN_MIN, until = null } = {}) {
  const t = typeof now === "number" ? now : Date.parse(now);
  if (until && t > Date.parse(until)) return { state: st, raised: [] };
  const findings = { ...st.findings }, raised = [];
  for (const f of Object.values(findings)) {
    if (f.status !== "open" || f.raisedAt != null || !f.due || f.handled) continue;
    const due = Date.parse(f.due);
    if (Number.isNaN(due) || due - t > dueWithin * 60e3) continue;
    findings[f.id] = { ...f, raisedAt: t };
    raised.push(f.id);
  }
  return { state: raised.length ? { ...st, findings } : st, raised };
}

// --- the bundled sample: a two-promise thread, replayed with its recorded review (S1; S2's review is a model's) ---

const DEMO_THREAD = `# Demo thread

A fictional thread for Herdr's always-on agent sample.

**teammate** · 08:58
Can you send me the demo build when it's ready?

**teammate** · 09:06
Build 5 is ready.

**me** · 09:08
I will ask for the tester list by noon.

**teammate** · 10:24
Here's the tester list, all twelve names.
`;
export const SAMPLE = {
  id: "sample",
  title: "Demo thread",
  folder: "sample",
  until: "2026-12-25T17:00:00-03:00",
  instruction: "Watch the demo thread until Friday at 17:00. Tell me if I owe someone a reply or if a promise is due in the next two hours. Keep the other updates for my recap.",
  files: { "sample/demo-thread.md": DEMO_THREAD },
  steps: [
    {
      at: "2026-12-21T09:00:00-03:00",
      page: { version: 1, items: [
        { id: "m41", thread: "demo-7", revision: 1, at: "2026-12-21T08:58:00-03:00", author: "teammate", text: "Can you send me the demo build when it's ready?", path: "sample/demo-thread.md", line: 5 },
      ], next: "41", more: false },
      review: { findings: [
        { key: "demo-build", kind: "request", title: "Send the demo build", who: "teammate", status: "open", alert: "alert",
          reason: "A teammate asked you for the demo build.", next: "Reply with the build, or say when it will be ready.", evidence: ["m41"] },
      ] },
    },
    {
      at: "2026-12-21T09:10:00-03:00",
      page: { version: 1, items: [
        { id: "m42", thread: "demo-7", revision: 1, at: "2026-12-21T09:06:00-03:00", author: "teammate", text: "Build 5 is ready.", path: "sample/demo-thread.md", line: 8 },
        { id: "m43", thread: "demo-7", revision: 1, at: "2026-12-21T09:08:00-03:00", author: "me", text: "I will ask for the tester list by noon.", path: "sample/demo-thread.md", line: 11 },
      ], next: "43", more: false },
      review: { findings: [
        { key: "demo-build", status: "resolved", alert: "recap", reason: "Build 5 was confirmed ready.", evidence: ["m42"] },
        { key: "tester-list", kind: "promise", title: "Ask for the tester list by noon", who: "me", status: "open", alert: "track",
          due: "2026-12-21T12:00:00-03:00", reason: "You promised to ask for the tester list by noon.", next: "Ask for the tester list.", evidence: ["m43"] },
      ] },
    },
    { at: "2026-12-21T10:00:00-03:00", page: { version: 1, items: [], next: "43", more: false }, review: { findings: [] } },
    {
      at: "2026-12-21T10:30:00-03:00",
      page: { version: 1, items: [
        { id: "m44", thread: "demo-7", revision: 1, at: "2026-12-21T10:24:00-03:00", author: "teammate", text: "Here's the tester list, all twelve names.", path: "sample/demo-thread.md", line: 14 },
      ], next: "44", more: false },
      review: { findings: [
        { key: "tester-list", status: "resolved", alert: "recap", reason: "The tester list arrived.", evidence: ["m44"] },
      ] },
    },
  ],
};

// One step of the sample, as a check would run it: validate the page, skip what was seen (no turn), apply the
// recorded review, raise deadlines at the step's time, save the cursor with the result. A step already
// replayed only dedupes: it never moves the cursor back. Returns { ok, error, state, turns, finished, raised }.
export function replayStep(st, sample, i, { agent } = {}) {
  if (!st || st.corrupt) return { ok: false, error: "the saved report is damaged: it was kept aside and nothing ran", state: st, turns: 0, finished: true };
  if (!belongsTo(agent, st)) return { ok: false, error: "this report belongs to another agent", state: st, turns: 0, finished: true };
  const step = sample?.steps?.[i];
  if (!step) return { ok: false, error: "no such sample step", state: st, turns: 0, finished: true };
  const source = sample.id, folders = [sample.folder];
  const v = validatePage(step.page, { cursor: st.cursors?.[source] ?? null, folders });
  if (!v.ok) return { ok: false, error: v.error, state: st, turns: 0, finished: true };
  const fresh = freshItems(st, source, step.page);
  const now = Date.parse(step.at);
  const behind = i <= (st.replay ?? -1);
  let next = st, turns = 0;
  if (fresh.length) {
    const obs = fresh.map((it) => observation(source, it));
    const r = validateReview(step.review, obs, st);
    if (!r.ok) return { ok: false, error: r.error, state: st, turns: 1, finished: true };
    next = applyReview(st, { source, page: { ...step.page, items: fresh, next: behind ? st.cursors?.[source] ?? null : step.page.next }, ops: r.ops, now });
    turns = 1;
  } else if (!behind) {
    next = { ...st, cursors: { ...st.cursors, [source]: step.page.next }, checks: { ...st.checks, [source]: { ...(st.checks?.[source] ?? {}), lastOk: now } } };
  }
  const due = raiseDue(next, now);
  next = { ...due.state, replay: Math.max(st.replay ?? -1, i) };
  return { ok: true, state: next, turns, finished: true, raised: due.raised };
}

// --- what the person sees ---

export const openFindings = (st) => (st && !st.corrupt ? Object.values(st.findings ?? {}).filter((f) => f.status === "open") : []);
// Active: open, not handled, not snoozed now, and an alert or a raised deadline. Only these count and reach Needs you.
export function isActive(f, { now = Date.now() } = {}) {
  if (!f || f.status !== "open" || f.handled) return false;
  if (f.snoozed && Date.parse(f.snoozed.until ?? f.snoozed) > now) return false;
  return f.alert === "alert" || f.raisedAt != null;
}
const lastRef = (f) => f.evidence?.[f.evidence.length - 1]?.ref ?? null;
const firstRef = (f) => f.evidence?.[0]?.ref ?? null;

export function needsYouItems(a, st, { demo = false, now = Date.now() } = {}) {
  if (!belongsTo(a, st)) return [];
  return Object.values(st.findings).filter((f) => isActive(f, { now })).map((f) => ({
    key: `${KEY_PREFIX}${a.ws}/${a.id}/${f.id}`, kind: "always-on", ws: a.ws, agent: a.id, gen: a.gen, agentName: a.name, findingId: f.id,
    title: f.title, reason: f.raisedAt != null && f.due ? dueReason(f, now) : f.reason, next: f.next, at: f.raisedAt ?? f.updated,
    ref: f.raisedAt != null ? lastRef(f) : firstRef(f), due: f.due, demo: demo || undefined, text: `${a.name} — ${f.title}`,
  }));
}
export function dueReason(f, now) {
  const left = Math.round((Date.parse(f.due) - now) / 60e3);
  if (left <= 0) return `${f.reason} It was due and I can't find a reply yet.`.trim();
  const h = Math.floor(left / 60), m = left % 60;
  const words = h && m ? `${h} h ${m} min` : h ? `${h === 1 ? "One hour" : h === 2 ? "Two hours" : `${h} hours`}` : `${m} min`;
  return `${f.reason} ${words} remain${h === 1 && !m ? "s" : ""}.`.trim();
}

// The report: active first, then what's tracked (open, not active), then resolved, newest first.
export function reportOf(a, st, { now = Date.now() } = {}) {
  if (!belongsTo(a, st)) return { active: [], tracked: [], resolved: [], lastOk: null };
  const all = Object.values(st.findings).sort((x, y) => (y.updated ?? 0) - (x.updated ?? 0));
  return {
    active: all.filter((f) => isActive(f, { now })),
    tracked: all.filter((f) => f.status === "open" && !isActive(f, { now })),
    resolved: all.filter((f) => f.status === "resolved"),
    lastOk: Math.max(0, ...Object.values(st.checks ?? {}).map((c) => c.lastOk ?? 0)) || null,
  };
}

// What's published in shared state (Herdr keeps every shared key in shared.json, for every window): a bounded
// projection with no source text, cursor or seen list. Per agent: who it is, its row, its Needs you items and its
// report (titles, reasons and next steps the review wrote, references and times). PROJECT_MAX items per list.
export const PROJECT_MAX = 20;
const shortFinding = (f, now) => {
  const first = f.evidence?.[0] ?? null, last = f.evidence?.[f.evidence.length - 1] ?? null;
  const pick = f.raisedAt != null || f.status === "resolved" ? last : first;
  return { id: f.id, kind: f.kind, title: f.title, who: f.who, thread: f.thread, status: f.status, alert: f.alert,
    reason: f.raisedAt != null && f.due && f.status === "open" ? dueReason(f, now) : f.reason, next: f.next, due: f.due ?? null,
    raisedAt: f.raisedAt ?? null, resolvedAt: f.resolvedAt ?? null, handled: f.handled ?? null, snoozed: f.snoozed ?? null,
    ref: pick?.ref ?? null, refAt: pick?.at ?? null, firstRef: first?.ref ?? null, firstAt: first?.at ?? null, updated: f.updated ?? null };
};
export function projectAgent(a, { live = null, demo = null } = {}, { now = Date.now() } = {}) {
  const demoOk = Boolean(demo && belongsTo(a, demo));
  const st = demoOk ? demo : live && belongsTo(a, live) ? live : null;
  const stepAt = demoOk && demo.replay >= 0 ? SAMPLE.steps[demo.replay]?.at ?? null : null;
  const t = stepAt ? Date.parse(stepAt) : now;
  const rep = st ? reportOf(a, st, { now }) : { active: [], tracked: [], resolved: [], lastOk: null };
  const cut = (l) => l.slice(0, PROJECT_MAX).map((f) => shortFinding(f, t));
  return {
    id: a.id, gen: a.gen, ws: a.ws, name: a.name, preset: a.preset, account: a.account ?? null, mode: a.mode, paused: Boolean(a.paused), project: a.project ?? null,
    watches: arr(a.watches).map((w) => ({ id: w.id, instruction: clip(w.instruction, 400), sources: w.sources, until: w.until, hours: w.hours, cadence: w.cadence, state: w.state })),
    row: agentRow(a, st, { now }),
    items: st ? needsYouItems(a, st, { demo: demoOk, now }).slice(0, PROJECT_MAX).map((it) => ({ ...it, reason: it.reason })) : [],
    report: { active: cut(rep.active), tracked: cut(rep.tracked), resolved: cut(rep.resolved), counts: { active: rep.active.length, tracked: rep.tracked.length, resolved: rep.resolved.length }, lastOk: rep.lastOk },
    demo: demo ? (demo.corrupt ? { damaged: demo.corrupt } : demoOk ? { step: demo.replay, at: stepAt, steps: SAMPLE.steps.length } : { other: true }) : null,
    live: live ? (live.corrupt ? { damaged: live.corrupt } : belongsTo(a, live) ? { lastOk: reportOf(a, live, { now }).lastOk } : { other: true }) : null,
  };
}

// The cross-process lock every writer of an agent's files takes (the switcher in each window, the background runner):
// a folder made with mkdir, which only one can make; one older than LOCK_STALE_S seconds is taken as left behind.
// sh -c LOCK_SH sh <lock dir> <tries>: exit 0 when held, 1 when not. Released with rm -rf <lock dir>.
export const LOCK_STALE_S = 30;
export const LOCK_SH = `d=$1; n=\${2:-50}
while [ "$n" -gt 0 ]; do
  if mkdir "$d" 2>/dev/null; then date +%s >"$d/at"; exit 0; fi
  at=$(cat "$d/at" 2>/dev/null || echo 0); now=$(date +%s)
  if [ "$at" -gt 0 ] && [ $((now - at)) -gt ${LOCK_STALE_S} ]; then
    # Taken aside under a name of its own first (a rename is atomic), and put back if it was fresh by then.
    if mv "$d" "$d.stale.$$" 2>/dev/null; then
      at2=$(cat "$d.stale.$$/at" 2>/dev/null || echo 0)
      if [ $((now - at2)) -gt ${LOCK_STALE_S} ]; then rm -rf "$d.stale.$$"; else mv "$d.stale.$$" "$d" 2>/dev/null || rm -rf "$d.stale.$$"; fi
    fi
    continue
  fi
  n=$((n - 1)); sleep 0.1
done
exit 1`;
export const lockPath = (home, ws) => `${home}/${ROOT}/${ws}/.lock`;

// The Agents row: paused, checking, needs attention (an active item), else waiting for its next check.
export function agentRow(a, st, { now = Date.now(), checking = false } = {}) {
  const count = belongsTo(a, st) ? Object.values(st.findings).filter((f) => isActive(f, { now })).length : 0;
  const status = a.paused ? "paused" : checking ? "checking" : count ? "attention" : "waiting";
  return { name: a.name, count, status };
}

// What the sample would do with this watch: scope, timing, expiry and example alerts, run in memory on a
// throwaway state. It schedules nothing, sends nothing and changes none of its inputs.
export function previewSample(a, watch, sample = SAMPLE, { tz = null } = {}) {
  const ghost = { ...a, gen: `${a.gen}-preview` };
  let st = stateFor(ghost);
  const alerts = [], recap = [], quiet = [];
  const seenAlert = new Set();
  for (let i = 0; i < sample.steps.length; i++) {
    const before = st;
    const r = replayStep(st, sample, i, { agent: ghost });
    if (!r.ok) break;
    st = r.state;
    const now = Date.parse(sample.steps[i].at);
    for (const f of Object.values(st.findings)) {
      if (isActive(f, { now }) && !seenAlert.has(f.id + (f.raisedAt ?? ""))) {
        seenAlert.add(f.id + (f.raisedAt ?? ""));
        alerts.push({ id: f.id, title: f.title, reason: f.raisedAt != null ? dueReason(f, now) : f.reason, next: f.next, at: sample.steps[i].at, ref: f.raisedAt != null ? lastRef(f) : firstRef(f) });
      }
    }
    const used = new Set(Object.values(st.findings).flatMap((f) => f.evidence.map((e) => e.id)));
    for (const it of freshItems(before, sample.id, sample.steps[i].page)) if (!used.has(it.id)) quiet.push({ id: it.id, at: it.at, why: "No request, promise or change in it." });
  }
  for (const f of Object.values(st.findings)) if (f.status === "resolved") recap.push({ id: f.id, title: f.title, reason: f.reason, ref: lastRef(f) });
  return {
    scope: `Bundled sample: ${sample.title} (no account, no live source)`,
    timing: { cadence: watch?.cadence ?? DEFAULT_CADENCE, hours: { ...(watch?.hours ?? DEFAULT_HOURS) }, tz },
    expiry: watch?.until ?? null, alerts, recap, quiet, schedules: false, sends: false,
  };
}
