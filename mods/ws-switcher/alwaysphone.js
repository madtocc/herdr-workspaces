// What a phone gets of the assistant's tasks and of what the other always-on agents found, and what of it stays on the Mac.
// Pure, for the part for phones (phone/tasks.js) and node tests. The rules are the Mac's own: which group a task is in, its words and
// its next step are assistfacts.js', what counts as needing the person is alwaysfacts.js'.
//
// w, what stands around it, made anew for each answer:
//   { on(ws) -> whether phones may have it, owner(folder) -> the id of the workspace a folder is in, or null, defs: the workspaces that
//     are on, none: whether no workspace is off at all, key(ws, folder) -> the folder's key, goes(terminal) -> { session, made } or null, runner, now }
import { ROOT, runsChecks, failingSources, watchState, nextAttempt, agentRow, rowLabel, reportOf, belongsTo, dueReason, refOk, httpsOrigin, redact, turnsToday, needsYouItems, eventKey, liveNow, tasksNow, DAILY_TURNS, CHAT_TEXT_MAX, CHAT_RUNNING_STALE_MS } from "./alwaysfacts.js";
import { CHAT, REFS_MAX, GROUP_FIRST, rowsOf, stateWords, nextOf, whoName, whereOf, refKey, isCut, isWriting, canAnswer, showsReply, replyText, answersTo, gapsOf, lookKey, hasFound, lookSays, placesFor, folderOf, taskEvents, needsLine, newLine } from "./assistfacts.js";

export const SHOWN_MAX = 200, LIST_MAX = 50, OVER_MAX = 20;
const arr = (v) => (Array.isArray(v) ? v : []), str = (v) => (typeof v === "string" ? v : "");
const last = (p) => str(p).split("/").filter(Boolean).pop() ?? "";
const time = (v) => { const t = typeof v === "number" ? v : Date.parse(v ?? ""); return Number.isFinite(t) ? t : null; };
const web = (u) => (typeof u === "string" && httpsOrigin(u) ? u : null);

// --- the fence ---

const shut = (folder, w) => { const of = str(folder).startsWith("/") ? w.owner(folder) : null; return of !== null && !w.on(of); };
// The sources that read a folder of a workspace that's off: what they brought is that one's.
const darkSources = (a, w) => new Set(arr(a?.sources).filter((s) => shut(s.folder, w)).map((s) => s.id));
// Whether it was brought by a source that's off, or, while any workspace is off, by one that was taken out since: nobody can say any more what
// that one read. The chat with the person is no source.
const isDark = (id, a, w, dark) => dark.has(id) || (!w.none && Boolean(a) && id != null && id !== CHAT && !arr(a.sources).some((s) => s.id === id));
// Whether a task stays on the Mac: it's for a workspace that's off or gone, ran in one, stands on a card there, is about a folder of
// one, or came out of one. Asked by every call, by the chat and by the alerts. a: the agent that keeps it.
export function darkOf(row, w, a = null) {
  if ([row?.ws, row?.run?.ws, row?.run?.card?.ws].some((id) => id != null && !w.on(id))) return true;
  if (shut(row?.project, w)) return true;
  const dark = darkSources(a, w);
  return arr(row?.refs).some((r) => isDark(r.source, a, w, dark));
}
// Whether a phone may have what another agent found, by its id; null: it isn't there any more. No id: a source of it that can't be read,
// and which one isn't said, so none of them may be of one that's off.
export function litFinding(a, st, id, w) {
  const dark = darkSources(a, w), f = id == null ? null : belongsTo(a, st) && Object.hasOwn(st.findings, id) ? st.findings[id] : null;
  return id == null ? dark.size === 0 : f && !darkFinding(f, a, w, dark) ? true : f ? false : null;
}
// The same for what another agent found: any of it came out of such a source.
export function darkFinding(f, a, w, dark = darkSources(a, w)) { return isDark(f.source, a, w, dark) || arr(f.evidence).some((e) => isDark(e.source, a, w, dark)); }
// The tasks a phone may have, as a tasks file: whatever is counted is counted over these.
export const lit = (file, w, a = null) => ({ ...file, tasks: Object.fromEntries(Object.entries(file?.tasks ?? {}).filter(([, r]) => !darkOf(r, w, a))) });

// --- the fence in a chat ---

// Whose a folder is by what the workspaces' files name: of all that hold it the one with the deepest claim. The part for phones
// also goes by links and worktrees (homes.js); whoever answers a chat has only these, so one that none of them names is NOBODY's: it may
// be such a worktree, and what's about it is kept from phones while any workspace is off. An agent's own folder, where the sources on a
// connected account lie, is its workspace's.
const NOBODY = "?", OWN = new RegExp(`/${ROOT.replace(/\./g, "\\.")}/([^/]+)/[^/]+(?:/|$)`);
export function ownerIn(defs) {
  return (folder) => {
    let best = OWN.exec(str(folder))?.[1] ?? NOBODY, len = 0;
    for (const d of arr(defs)) for (const f of [d?.root, d?.dir, ...arr(d?.folders)]) if (str(f).startsWith("/") && (folder === f || str(folder).startsWith(`${f}/`)) && f.length > len) { best = d.id; len = f.length; }
    return best;
  };
}
// The ids of all workspaces that what was told came from: tasks (with their agent a), what an agent found, rows of Needs you, and the
// earlier answers in it. "?": it isn't known whose it was. file: the assistant's tasks. What it found is told by them, done ones too: a
// finding is then its task's, and one that no task stands for is nobody knows whose, like the news, the messages that made none.
// Every source of a counts, because each is named with whether it could be read. For a phone's question a is litWorld's, without those of what's off.
export function aboutOf({ a, file = null, rows = [], findings = [], news = [], inbox = [], turns = [] }, owner) {
  const out = new Set(), src = new Map(arr(a?.sources).map((s) => [s.id, str(s.folder).startsWith("/") ? owner(s.folder) : null]));
  const from = (id) => (id == null || id === CHAT ? null : src.has(id) ? src.get(id) : NOBODY), add = (...ids) => { for (const id of ids) if (id != null) out.add(id); };
  const by = file && new Map(Object.values(file.tasks).map((r) => [r.finding ?? r.id, r]));
  for (const r of by ? new Set([...rows, ...findings.map((f) => by.get(f.id)).filter(Boolean)]) : rows) add(r.ws, r.run?.ws, r.run?.card?.ws, str(r.project).startsWith("/") ? owner(r.project) : null, ...arr(r.refs).map((x) => from(x.source)));
  for (const f of findings) add(by && !by.has(f.id) ? NOBODY : null, from(f.source), ...arr(f.evidence).map((e) => from(e.source)));
  add(...src.values(), ...inbox, news.length ? NOBODY : null);
  for (const t of turns) if (t.role === "agent") add(...(Array.isArray(t.about) ? t.about : [NOBODY]));
  return [...out].sort();
}
// Whether an answer stays on the Mac. What went wrong is said in Herdr's own words, so that never does. off(id): that one is off for phones. none: whether no workspace is off at all.
export const withheld = (t, { off, none }) => t.role === "agent" && !t.error && !none && (!Array.isArray(t.about) || t.about.some((id) => id === NOBODY || off(id)));
// The turns a prompt for a phone may hold: without those answers, and without what was asked for them.
export function litTurns(turns, w) {
  const held = new Set(arr(turns).filter((t) => withheld(t, w)).map((t) => t.id));
  return arr(turns).filter((t) => !held.has(t.id) && !held.has(`${t.id}-a`));
}
// What a phone's question is answered from: the agent without the sources of what's off, its report, its tasks (file, or null) and the
// workspaces without those that are off. Of an assistant's report only what a task stands for, since only that says whose it is.
// none: no workspace is off at all, so all of it.
export function litWorld({ a, st, file, defs }, { off, none }) {
  if (none) return { a, st, file, defs: arr(defs) };
  const w = { on: (id) => arr(defs).some((d) => d?.id === id) && !off(id), owner: ownerIn(defs) }, dark = darkSources(a, w), lf = file ? lit(file, w, a) : null;
  const keys = lf ? new Set(Object.values(lf.tasks).map((r) => r.finding ?? r.id)) : null;
  return { a: { ...a, sources: arr(a.sources).filter((s) => !dark.has(s.id)) }, file: lf, defs: arr(defs).filter((d) => d && !off(d.id)),
    st: st?.findings ? { ...st, findings: Object.fromEntries(Object.entries(st.findings).filter(([k, f]) => (!keys || keys.has(k)) && !darkFinding(f, a, w, dark))) } : st };
}

// --- a task ---

// Who wrote something: null for the person, and for an address or an ID that says nobody "Someone".
const by = (v) => { const n = whoName(v); return n === "You" ? null : n ?? "Someone"; };
export function rowOf(row, w, body = null) {
  return {
    id: row.id, rev: row.rev, title: redact(row.title), by: by(row.by), ws: row.ws ?? null, project: last(row.project) || null, maybe: arr(row.maybe).filter((id) => w.on(id)), due: time(row.due),
    state: row.state, why: row.why ?? null, says: stateWords(row, body), next: nextOf(row), new: !(row.seenAt >= row.updated), at: row.updated ?? row.at ?? null,
  };
}
// Whose texts the list needs: those that say more than the row does.
export const wantsBody = (row) => row.state === "needs" && row.why === "result";

function messagesOf(row, body, a) {
  return arr(row.refs).map((r) => {
    const text = str(body.texts?.[refKey(r)]), src = arr(a?.sources).find((s) => s.id === r.source);
    return { key: refKey(r), by: r.source === CHAT ? null : by(r.by), at: time(r.at), where: r.source === CHAT ? "" : r.path ? last(r.path) : str(r.where), text: redact(text), cut: isCut(text), url: linkOf(r, src) };
  }).sort((x, y) => (x.at ?? 0) - (y.at ?? 0)).slice(-REFS_MAX);
}
const linkOf = (ref, src) => (ref?.url && src && refOk({ url: ref.url }, { origins: src.origins }) ? ref.url : null);
function lookOf(row, body) {
  const key = lookKey(row), l = row.look?.key === key ? row.look : null, b = body.look?.key === key ? body.look : null, text = redact(str(b?.question));
  const none = { text, claims: [], why: null };
  if (row.state === "looking") return { ...none, is: "runs" };
  if (!key || !l) return null;
  if (hasFound(row)) return { ...none, is: "found", claims: arr(b?.claims).map((c) => ({ text: redact(c.text), url: web(arr(c.links)[0]) })) };
  if (l.to === "over") return { ...none, is: l.why === "nothing" ? "none" : "failed", why: lookSays({ why: l.why }) || null };
  return l.to === "wait" ? { ...none, is: "failed", why: lookSays(b?.waits ?? { why: l.why }) || null } : null;
}
function draftOf(row, body, a) {
  if (!showsReply(row, body)) return null;
  const r = body.reply, text = replyText(r), to = answersTo(row, r.key);
  return { key: r.key, text, edited: typeof r.edited === "string", gaps: gapsOf(text), to: to ? by(to.by) : null, open: to ? linkOf(to, arr(a?.sources).find((s) => s.id === to.source)) : null,
    newer: r.newer ? { key: r.newer.key, text: replyText(r.newer) } : null, writing: isWriting(row) };
}
function runOf(row, w) {
  const r = row.run;
  if (!r) return null;
  const at = r.terminal ? w.goes(r.terminal) : null;
  return { session: at?.session ?? null, made: at?.made ?? null, card: r.card?.id ? { ws: r.card.ws, id: r.card.id } : null, pr: web(r.card?.pr), branch: str(r.card?.branch) || null, started: r.started ?? null };
}
// Which presses count in the state it's in.
export function canOf(row, body) {
  if (row.state === "done") return ["back"];
  if (row.state === "away") return ["undo"];
  if (row.state === "looking" || (row.state === "working" && !row.run?.handed)) return ["stop"];
  const free = ["suggested", "needs"].includes(row.state), reply = showsReply(row, body);
  return [...(free ? ["done", "away", "place", "start"] : []), ...(canAnswer(row, body) && !body?.question?.menu ? ["answer"] : []), ...(reply ? ["reply"] : []), ...(reply && body.reply.newer ? ["take", "keep"] : [])];
}
// One task whole. body: its texts, or null when they can't be read just now.
export function taskOf(row, body, w, a) {
  if (!body) return { is: "unread" };
  const q = row.state === "needs" ? body.question : null, res = body.result;
  return {
    ...rowOf(row, w, body), is: "here", ask: redact(body.ask), messages: messagesOf(row, body, a), look: lookOf(row, body),
    result: res ? { text: redact(res.text), links: arr(res.links).filter(web), outcome: res.outcome ?? null } : null,
    question: q ? { text: redact(q.text), menu: q.menu === true, draft: q.draft ?? null, why: q.why ?? null } : null,
    draft: draftOf(row, body, a), start: null, run: runOf(row, w), log: arr(body.log).slice(-40).map((x) => ({ at: x.at, what: redact(x.what) })), can: canOf(row, body),
  };
}

// --- the assistant ---

export const limitOf = (a, st, now) => ({ used: belongsTo(a, st) ? turnsToday(st, now) : 0, of: Number(a.dailyTurns) || DAILY_TURNS });
const unreadOf = (a, st, w) => { const dark = darkSources(a, w); return belongsTo(a, st) ? failingSources(a, st, w.now).filter((s) => !dark.has(s.id)).map((s) => ({ s, c: st.checks[s.id] })) : []; };
const unreadLine = ({ s, c }) => ({ name: s.title, why: str(c.lastError), since: c.firstErrorAt ?? c.errorAt ?? null });
// Where a task may be placed: [{ ws, projects: [{ key, name, folder }] }]. folder stays on the Mac.
export function placesOf(assistant, w) {
  return placesFor(w.defs, assistant?.spaces).map((p) => ({ ws: p.id, projects: p.projects.map((name) => ({ name, folder: folderOf(w.defs, p.id, name) }))
    .filter((x) => x.folder && !shut(x.folder, w)).map((x) => ({ key: w.key(p.id, x.folder), ...x })) }));
}
export const spacesOf = (assistant, w) => placesOf(assistant, w).map((p) => ({ ws: p.ws, projects: p.projects.map(({ key, name }) => ({ key, name })) }));
// Whether doing something on a task has to stay undone because phones may not have it any more, asked once more right before it's done by whoever
// does what a phone asked. isOff(ws): as the files say at this moment. to: where a start goes. defs: every workspace.
export function shutNow({ a, row = null, to = null }, isOff, defs) {
  const within = (f, d) => [d?.root, ...arr(d?.folders)].filter((r) => str(r) && (f === r || f.startsWith(`${r}/`))).reduce((n, r) => Math.max(n, r.length), 0);
  // Whose a folder is: the workspace with the folder nearest above it. Of two that have the same one, any that's on.
  const owner = (f) => arr(defs).map((d) => ({ id: d?.id, n: within(f, d) })).filter((x) => x.n).sort((x, y) => y.n - x.n || isOff(x.id) - isOff(y.id))[0]?.id ?? null, w = { on: (id) => !isOff(id), owner, none: isOff.any === false };
  return !w.on(a.ws) || (to && (!w.on(to.workspace) || shut(to.project, w))) || Boolean(row && darkOf(row, w, a));
}
// The list as sent. shown: { [group]: how many }. bodies: { [id]: body } of those wantsBody() names, when they're read.
export function tasksOf({ a, st, assistant, file, bodies = {}, shown = {} }, w) {
  const agent = { ws: a.ws, id: a.id, gen: a.gen, name: a.name, mode: a.mode, paused: Boolean(a.paused), unread: unreadOf(a, st, w).map(unreadLine) };
  const spaces = spacesOf(assistant, w);
  const all = { agent, groups: null, spaces, limit: limitOf(a, st, w.now), runner: w.runner };
  if (file.corrupt) return { state: "damaged", ...all, said: "Its tasks file is damaged: nothing is changed" };
  const groups = groupsOf(file, w, a, shown);
  return { state: "here", ...all, groups: Object.fromEntries(Object.entries(groups).map(([k, g]) => [k, { count: g.count, more: g.more > 0, rows: g.rows.map((r) => rowOf(r, w, bodies[r.id] ?? null)) }])) };
}
export function groupsOf(file, w, a, shown = {}) {
  const many = Object.fromEntries(["needs", "suggested", "working", "done"].map((k) => [k, Number.isInteger(shown?.[k]) ? Math.max(1, Math.min(SHOWN_MAX, shown[k])) : GROUP_FIRST]));
  const { needs, suggested, working, done } = rowsOf(lit(file, w, a), { shown: many });
  return { needs, suggested, working, done };
}

// --- what rings ---

// What of an agent needs the person, for the alerts of a phone (phone/alertitems.js): [{ what: "task" | "finding", id, title, sign, since,
// rests, asks?, ends? }]. asks: the terminal of a task's agent whose question it is. ends: the one whose turn ended, for what came of a run. file: its tasks when it's the assistant, whose report is told by them alone, else null. sign: which question, result or
// opening it is, as the Mac's own notices tell them apart. rests: outside the agent's hours, so it doesn't begin to ring now. What was
// there from the start (state.quiet) is none of it, and nothing is of a trial or a paused agent.
export function ringsFor(a, st, file, w) {
  const now = w.now;
  if (a.mode !== "live" || a.paused || st?.corrupt || file?.corrupt) return [];
  const own = st && belongsTo(a, st) ? st : null, quiet = own?.quiet ?? {}, dark = darkSources(a, w);
  const one = (what, id, title, sign, since, rests) => ({ what, id, title: redact(title), sign, since: since ?? null, rests });
  if (file) return taskEvents(lit(file, w, a), quiet).map((e) => { const { why, run } = file.tasks[e.id]; return { ...one("task", e.id, e.title, e.key, e.at, !tasksNow(a, now)), ...(run?.terminal && { [why === "ask" ? "asks" : "ends"]: run.terminal }) }; });
  return !own ? [] : needsYouItems(a, own, { now }).map((x) => own.findings[x.findingId]).filter((f) => !darkFinding(f, a, w, dark) && !quiet[eventKey(f)])
    .map((f) => one("finding", f.id, f.title, eventKey(f), f.raisedAt ?? f.updated, !liveNow(a, f.source, now)));
}

// --- the other always-on agents ---

function findingOf(f, a, now) {
  const e = arr(f.evidence), pick = (f.raisedAt != null || f.status === "resolved" ? e.at(-1) : e[0]) ?? null, src = arr(a.sources).find((s) => s.id === (pick?.source ?? f.source)), until = f.snoozed ? time(f.snoozed.until ?? f.snoozed) : null;
  return {
    id: f.id, rev: f.updated ?? null, title: redact(f.title), reason: redact(f.raisedAt != null && f.due && f.status === "open" ? dueReason(f, now) : f.reason), next: redact(f.next), due: time(f.due), at: f.raisedAt ?? f.updated ?? null, new: !f.seenAt,
    snoozed: until > now ? until : null, url: linkOf(pick?.ref, src), where: pick?.ref?.path ? last(pick.ref.path) : whereOf(src, pick?.thread ?? f.thread), trial: f.trial === true,
  };
}
// The state of what holds its watches: null while one is active.
function watchOf(a, now) {
  const all = arr(a.watches).map((w) => ({ is: watchState(w, now), id: w.id }));
  return all.some((x) => x.is === "active") ? null : all[0] ?? { is: "stopped", id: null };
}
const CHECKING_MS = 15 * 60e3; // alwaysfacts projectAgent's: a check that began longer ago was stopped
// One agent as sent. st: its saved report as parseState read it, or null while there's none.
export function agentOf(a, st, w) {
  const now = w.now, live = belongsTo(a, st) ? st : null, setup = !runsChecks(a), watch = watchOf(a, now), dark = darkSources(a, w);
  const seen = live ? { ...live, findings: Object.fromEntries(Object.entries(live.findings).filter(([, f]) => !darkFinding(f, a, w, dark))) } : null;
  const checking = Boolean(live && Object.values(live.checks).some((c) => c.checking && now - c.checking < CHECKING_MS)), unread = unreadOf(a, st, w);
  // Whether a script changed since its approval takes running a program: the next check says so then (its kind is "approval").
  const approved = (s) => Boolean(s.approval), scheduled = !a.paused && !setup && arr(a.sources).some((s) => { const x = arr(a.watches).find((y) => arr(y.sources).includes(s.id)); return x && approved(s) && nextAttempt(x, live?.checks?.[s.id] ?? {}, now) != null; });
  const says = st?.corrupt ? "Its saved report is damaged" : rowLabel({ ...agentRow(a, seen, { now, checking }), watch: watch?.is ?? null, look: unread.length > 0 || arr(a.sources).some((s) => !dark.has(s.id) && !approved(s)) }, { scheduled });
  const rep = !setup && seen ? reportOf(a, seen, { now }) : { active: [], tracked: [], resolved: [] }, list = (l, n = LIST_MAX) => l.slice(0, n).map((f) => findingOf(f, a, now));
  const waits = rep.tracked.filter((f) => !f.handled), over = [...rep.tracked.filter((f) => f.handled), ...rep.resolved].sort((x, y) => endOf(y) - endOf(x));
  return {
    id: a.id, gen: a.gen, name: a.name, mode: setup ? "setup" : a.mode, paused: Boolean(a.paused), watch, says, checked: seen ? reportOf(a, seen, { now }).lastOk : null, checking,
    unread: setup ? [] : unread.map((x) => ({ ...unreadLine(x), fix: ["access", "approval"].includes(x.c.errorKind) ? "mac" : null })),
    needs: list(rep.active), later: list(waits), over: list(over, OVER_MAX), more: rep.active.length > LIST_MAX || waits.length > LIST_MAX, limit: limitOf(a, st, now),
    can: setup ? [] : [...(!a.paused && !watch ? ["check"] : []), a.paused || ["paused", "stopped"].includes(watch?.is) ? "resume" : "pause"],
  };
}
const endOf = (f) => Number(f.handled?.at ?? f.handled ?? f.resolvedAt ?? f.updated) || 0;

// --- a conversation ---

export const CHAT_SHOWN = 50, NEEDS_MAX = 20, CHAT_BYTES = 256 * 1024 - 4096;
const CHAT_HELD = 20e3; // a lock on it that's older is said
// The rows of Needs you that an answer has, as a phone may have them now: { title, task } for one of the assistant's tasks,
// { title, ws, agent, finding? } for another agent's, else { title, ws? }. A row whose workspace isn't known is one of those that belong
// to none (w.loose). What it's about may be gone since: then it's only sent while no workspace is off, and leads nowhere. The Mac's list goes by
// folders for whose a row is, and a phone has rules of its own: while one is off, w.whose(group, of, at) says its workspace by those, or null,
// when it's no phone's or that can't be told.
// tasks: the assistant's that a phone may have, { [key]: id }. w.finds(ws, agent, finding): whether that finding may be had, null: it's gone.
function needsIn(inbox, tasks, w) {
  const out = [];
  for (const [g, r] of arr(inbox?.groups).flatMap((g) => arr(g?.rows).map((r) => [g, r]))) {
    const o = r.of && !w.none && g.key !== "agents" ? { ...r.of, ws: w.whose(g.key, r.of, inbox.at) ?? "" } : r.of;
    if (!o || (o.ws === null ? !w.loose : !w.on(o.ws)) || (o.home != null && !w.on(o.home))) continue;
    const title = redact(str(o.title ?? r.text)), ws = o.ws === null ? {} : { ws: o.ws };
    if (o.task) { const task = tasks.get(o.task); if (task || w.none) out.push({ title, ...(task ? { task } : {}) }); }
    else if (o.agent) { const is = w.finds(o.home, o.agent, o.finding); if (is || (is === null && w.none)) out.push({ title, ws: o.home, ...(is && { agent: o.agent, ...(o.finding && { finding: o.finding }) }) }); }
    else out.push({ title, ...ws });
  }
  return out;
}
// An answer's words with the line over those rows as it is for the n of them that a phone may have.
const lined = (text, inbox, n) => (!inbox?.groups?.length ? text : text.split("\n").map((l) => (l === needsLine(inbox.n, inbox.at) ? needsLine(n, inbox.at) : l === newLine(inbox.n) ? (n ? newLine(n) : null) : l)).filter((l) => l !== null).join("\n"));
// One agent's conversation as sent. chat: as parseChat read it, with what lies in .chat-in taken in (takeRequest). file: the assistant's
// tasks, or null for another agent. before: a turn's id, for the ones before it. who: who answers now. held: since when its file is locked.
// w also has loose: whether what belongs to none may be had, and finds and whose (needsIn).
export function chatOf({ a, st, chat, file = null, before = null, who, held = null }, w) {
  const now = w.now, has = new Map(chat.turns.map((t) => [t.id, t])), running = chat.running && now - (chat.running.at ?? 0) < CHAT_RUNNING_STALE_MS ? chat.running : null;
  const agent = { ws: a.ws, id: a.id, gen: a.gen, name: a.name, mode: runsChecks(a) ? a.mode : "setup", paused: Boolean(a.paused), unread: runsChecks(a) ? unreadOf(a, st, w).map(unreadLine) : [] };
  const all = { agent, by: who, limit: limitOf(a, st, now) }, ended = (t) => has.get(`${t.id}-a`), over = (t) => ended(t)?.error && ended(t).why === "limit";
  if (chat.corrupt || (chat.gen && chat.gen !== a.gen)) return { state: "here", ...all, turns: [], more: false, waiting: { why: "busy", since: null, said: "The conversation's file is damaged; it was left as it is" } };
  const said = (t) => t.cancelled ? "cancelled" : running?.id === t.id ? "answering" : chat.pending.includes(t.id) || over(t) ? "waits" : ended(t)?.error ? "failed" : "said";
  // The tasks an answer names that a phone may have: the one its link opens, and those its messages belong to.
  const byKey = new Map(Object.values(file?.tasks ?? {}).filter((r) => !darkOf(r, w, a)).flatMap((r) => [[r.id, r.id], [r.finding ?? r.id, r.id]]));
  const one = (t) => {
    const base = { id: t.id, by: t.role === "agent" ? "agent" : "me", at: time(t.at) };
    if (t.role !== "agent") return { ...base, text: redact(str(t.text)).slice(0, CHAT_TEXT_MAX), is: said(t) };
    if (withheld(t, { off: (id) => !w.on(id), none: w.none })) return { ...base, text: "", is: "withheld" };
    const refs = arr(t.refs).map((r) => { const src = arr(a.sources).find((s) => s.id === r.source); return { where: src?.title ?? "", by: by(r.author), at: time(r.at), url: linkOf(r.ref, src) }; });
    const tasks = [...new Set([/^task\/(.+)$/.exec(str(t.link))?.[1], ...arr(t.refs).map((r) => r.finding)].map((k) => byKey.get(k)).filter(Boolean))];
    const all = needsIn(t.inbox, byKey, w), needs = all.slice(0, NEEDS_MAX), text = w.none ? str(t.text) : lined(str(t.text), t.inbox, all.length);
    return { ...base, text: redact(text).slice(0, CHAT_TEXT_MAX), is: t.error ? "failed" : t.kind === "summary" ? "summary" : "said", ...(refs.length && { refs }), ...(t.draft && { draft: redact(str(t.draft.text)).slice(0, CHAT_TEXT_MAX) }), ...(tasks.length && { tasks }), ...(needs.length && { needs }) };
  };
  const list = chat.turns.filter((t) => !(t.role === "agent" && t.error && t.why === "limit")), at = before == null ? list.length : Math.max(0, list.findIndex((t) => t.id === before));
  const from = Math.max(0, at - CHAT_SHOWN), turns = list.slice(from, at).map(one), sizes = turns.map((t) => Buffer.byteLength(JSON.stringify(t)) + 1);
  let cut = 0, size = sizes.reduce((n, x) => n + x, 0);
  while (size > CHAT_BYTES) size -= sizes[cut++];
  const first = chat.pending.map((id) => has.get(id)).find(Boolean), limited = first ? null : chat.turns.find((t) => t.role === "me" && over(t));
  const why = !first ? null : !runsChecks(a) ? "setup" : running ? (running.id === first.id ? "answering" : "turn") : who === "nobody" ? "nobody" : held !== null && now - held > CHAT_HELD ? "busy" : null;
  const waiting = why ? { why, since: why === "answering" ? running.at : time(first.at), ...(why === "busy" && { said: "The conversation is busy" }) } : limited ? { why: "limit", since: time(ended(limited).at) } : null;
  return { state: "here", ...all, turns: turns.slice(cut), more: from + cut > 0, waiting };
}
