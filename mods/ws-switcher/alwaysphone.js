// What a phone gets of the assistant's tasks and of what the other always-on agents found, and what of it stays on the Mac.
// Pure, for the part for phones (phone/tasks.js) and node tests. The rules are the Mac's own: which group a task is in, its words and
// its next step are assistfacts.js', what counts as needing the person is alwaysfacts.js'.
//
// w, what stands around it, made anew for each answer:
//   { on(ws) -> whether phones may have it, owner(folder) -> the id of the workspace a folder is in, or null, defs: the workspaces that
//     are on, key(ws, folder) -> the folder's key, goes(terminal) -> { session, made } or null, runner, now }
import { runsChecks, failingSources, watchState, nextAttempt, agentRow, rowLabel, reportOf, belongsTo, dueReason, refOk, httpsOrigin, redact, turnsToday, DAILY_TURNS } from "./alwaysfacts.js";
import { CHAT, REFS_MAX, GROUP_FIRST, rowsOf, stateWords, nextOf, whoName, whereOf, refKey, isCut, isWriting, showsReply, replyText, answersTo, gapsOf, lookKey, hasFound, lookSays, placesFor, folderOf } from "./assistfacts.js";

export const SHOWN_MAX = 200, LIST_MAX = 50, OVER_MAX = 20;
const arr = (v) => (Array.isArray(v) ? v : []), str = (v) => (typeof v === "string" ? v : "");
const last = (p) => str(p).split("/").filter(Boolean).pop() ?? "";
const time = (v) => { const t = typeof v === "number" ? v : Date.parse(v ?? ""); return Number.isFinite(t) ? t : null; };
const web = (u) => (typeof u === "string" && httpsOrigin(u) ? u : null);

// --- the fence ---

const shut = (folder, w) => { const of = str(folder).startsWith("/") ? w.owner(folder) : null; return of !== null && !w.on(of); };
// The sources that read a folder of a workspace that's off: what they brought is that one's.
const darkSources = (a, w) => new Set(arr(a?.sources).filter((s) => shut(s.folder, w)).map((s) => s.id));
// Whether a task stays on the Mac: it's for a workspace that's off or gone, ran in one, stands on a card there, is about a folder of
// one, or came out of one. Asked by every call, by the chat and by the alerts. a: the agent that keeps it.
export function darkOf(row, w, a = null) {
  if ([row?.ws, row?.run?.ws, row?.run?.card?.ws].some((id) => id != null && !w.on(id))) return true;
  if (shut(row?.project, w)) return true;
  const dark = darkSources(a, w);
  return dark.size > 0 && arr(row?.refs).some((r) => dark.has(r.source));
}
// The same for what another agent found: any of it came out of a source that reads a folder of one that's off.
export function darkFinding(f, a, w, dark = darkSources(a, w)) { return dark.has(f.source) || arr(f.evidence).some((e) => dark.has(e.source)); }
// The tasks a phone may have, as a tasks file: whatever is counted is counted over these.
export const lit = (file, w, a = null) => ({ ...file, tasks: Object.fromEntries(Object.entries(file?.tasks ?? {}).filter(([, r]) => !darkOf(r, w, a))) });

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
  const free = ["suggested", "needs"].includes(row.state), reply = showsReply(row, body);
  return [...(free ? ["done", "away", "place"] : []), ...(reply ? ["reply"] : []), ...(reply && body.reply.newer ? ["take", "keep"] : [])];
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

const limitOf = (a, st, now) => ({ used: belongsTo(a, st) ? turnsToday(st, now) : 0, of: Number(a.dailyTurns) || DAILY_TURNS });
const unreadOf = (a, st, w) => { const dark = darkSources(a, w); return belongsTo(a, st) ? failingSources(a, st, w.now).filter((s) => !dark.has(s.id)).map((s) => ({ s, c: st.checks[s.id] })) : []; };
const unreadLine = ({ s, c }) => ({ name: s.title, why: str(c.lastError), since: c.firstErrorAt ?? c.errorAt ?? null });
// Where a task may be placed: [{ ws, projects: [{ key, name, folder }] }]. folder stays on the Mac.
export function placesOf(assistant, w) {
  return placesFor(w.defs, assistant?.spaces).map((p) => ({ ws: p.id, projects: p.projects.map((name) => ({ name, folder: folderOf(w.defs, p.id, name) }))
    .filter((x) => x.folder && !shut(x.folder, w)).map((x) => ({ key: w.key(p.id, x.folder), ...x })) }));
}
// The list as sent. shown: { [group]: how many }. bodies: { [id]: body } of those wantsBody() names, when they're read.
export function tasksOf({ a, st, assistant, file, bodies = {}, shown = {} }, w) {
  const agent = { ws: a.ws, id: a.id, gen: a.gen, name: a.name, mode: a.mode, paused: Boolean(a.paused), unread: unreadOf(a, st, w).map(unreadLine) };
  const spaces = placesOf(assistant, w).map((p) => ({ ws: p.ws, projects: p.projects.map(({ key, name }) => ({ key, name })) }));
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
