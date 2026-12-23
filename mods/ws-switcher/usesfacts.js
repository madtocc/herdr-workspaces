// What the assistant's agents can use: the connectors of the Claude account they run on, which of them the person left on, and
// the rule that keeps the others from an agent. Pure, byte-copied to ws-always (scripts/copies.txt), so Setup, the Start card
// and what starts an agent (assistwork.js) go by the same.
//
//   ~/.herdr/always-on/<ws>/<agent>/connectors.json   what each account has, as last read: { v, rev, accounts: { [account]:
//       { at, servers: [{ name, state }], failed, reading, tools: { at, names, failed, reading } } } }
//       names: the tools of the three below, as Claude calls them. failed: when a read last failed, null once one didn't.
//   assistant.json's uses   only what the person changed in Setup: { [id]: { on, rules } }, rules being what turns it off, so
//       that holds also while no list can be read
//   a task's texts' uses    what the person changed on its Start card, for that task alone: { [id]: on }
//
// Slack, Gmail and Google Calendar begin off, every other connector on, also one that appears later. With one of those three on,
// an agent can only read with it: every tool that isn't in Herdr's own read list (connfacts.js) is denied by name, from the tools
// it has just before the start. When those can't be read, the whole connector is denied.
import { CONNECTORS } from "./assistfacts.js";
import { READ_TOOLS, WRITE_TOOLS } from "./connfacts.js";

export const CONNS_V = 1;
export const LIST_MS = 10 * 60e3;       // a list older than this is read again
export const LIST_RUN_MS = 45e3;        // a read takes this long at most
export const TOOLS_AGAIN_MS = 10e3;     // tools that couldn't be read are tried again after this
const SERVERS_MAX = 100, TOOLS_MAX = 300, ACCOUNTS_MAX = 10, NAME_MAX = 120;
const RULE = /^mcp__[A-Za-z0-9_-]{1,150}$/, TOOL = /^mcp__[A-Za-z0-9_-]{1,250}$/, ID = /^[\p{L}\p{N}]{1,80}$/u;

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const arr = (v) => (Array.isArray(v) ? v : []);
const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined);
const uniq = (l) => [...new Set(l)];

// --- names ---

// A server as Claude lists it ("claude.ai Slack", "plugin:figma:figma", "context7"), without what says where it's from.
const bare = (server) => { const s = String(server ?? "").trim(); return s.startsWith("claude.ai ") ? s.slice(10).trim() : s.startsWith("plugin:") ? s.split(":").pop() : s; };
// As the person reads it: "Slack", "Figma", "Context7".
export const connName = (server) => { const s = bare(server).replace(/[-_\s]+/g, " ").trim(); return (s.slice(0, 1).toUpperCase() + s.slice(1)).slice(0, 60) || String(server).slice(0, 60); };
// What one is kept by. The same for a connector and a server the person added for the same service: they have one switch.
export const connId = (server) => { const s = connName(server).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").slice(0, 80); return ID.test(s) ? s : "other"; };
// Its name in a tool rule. Claude writes everything but letters, digits, "_" and "-" as "_" (measured with 2.1.354), and for a
// claude.ai connector several of them in a row as one. Where the two differ, both are named: a rule for no server does nothing.
export function rulesOf(server) {
  const s = String(server ?? "").replace(/[^a-zA-Z0-9_-]/g, "_");
  return uniq([s, ...(String(server).startsWith("claude.ai ") ? [s.replace(/_+/g, "_").replace(/_$/, "")] : [])]).map((x) => `mcp__${x}`).filter((x) => RULE.test(x));
}
// The three an agent can only read with, by the ids above.
export const readOnly = (id) => Object.hasOwn(CONNECTORS, id);

// --- what an account has ---

// `claude mcp list`'s lines: "<name>: <address or command> - <mark> <state>".
export function parseList(text) {
  const out = [];
  for (const l of String(text ?? "").split("\n")) {
    const m = /^(claude\.ai .+?): https?:\/\/.* - (.+)$/.exec(l) ?? /^(\S.*?): .* - (.+)$/.exec(l);
    if (m && m[1].length <= NAME_MAX) out.push({ name: m[1], state: /connected/i.test(m[2]) && !/not connected/i.test(m[2]) ? "ok" : /auth/i.test(m[2]) ? "auth" : /fail|not connected|error/i.test(m[2]) ? "failed" : "" });
  }
  return out;
}
export const emptyConns = () => ({ v: CONNS_V, rev: 0, accounts: {} });
const cleanServers = (l) => arr(l).filter((s) => typeof s?.name === "string" && s.name && s.name.length <= NAME_MAX).slice(0, SERVERS_MAX).map((s) => ({ name: s.name, state: ["ok", "auth", "failed"].includes(s.state) ? s.state : "" }));
export function parseConns(text) {
  let j = null;
  try { j = JSON.parse(text ?? "null"); } catch { j = null; }
  if (obj(j)?.v !== CONNS_V) return emptyConns();
  const n = (v) => (Number.isFinite(v) ? v : null);
  return { v: CONNS_V, rev: Number(j.rev) || 0, accounts: Object.fromEntries(Object.entries(obj(j.accounts) ?? {}).filter(([k, v]) => /^[A-Za-z0-9._-]{1,80}$/.test(k) && obj(v)).slice(-ACCOUNTS_MAX).map(([k, v]) => [k, {
    at: n(v.at), servers: Array.isArray(v.servers) ? cleanServers(v.servers) : null, failed: n(v.failed), reading: n(v.reading),
    tools: obj(v.tools) ? { at: n(v.tools.at), names: Array.isArray(v.tools.names) ? v.tools.names.filter((x) => typeof x === "string").slice(0, TOOLS_MAX) : null, failed: n(v.tools.failed), reading: n(v.tools.reading) } : null }])) };
}
export const reading = (x, now = Date.now()) => Boolean(x?.reading) && now - x.reading < LIST_RUN_MS;
export const listStale = (acc, now = Date.now()) => !acc?.servers || !(now - (acc.at ?? 0) < LIST_MS);
export const toolsStale = (acc, now = Date.now()) => { const t = acc?.tools; return !t ? true : t.failed ? now - t.failed > TOOLS_AGAIN_MS : !(now - (t.at ?? 0) < LIST_MS); };

// An account's servers as the person sees them: [{ id, name, rules, state, read }], each name once, the three first. read: with
// it on, an agent can only read.
export function connectorsOf(servers) {
  const by = new Map();
  for (const s of arr(servers)) {
    const id = connId(s.name), was = by.get(id);
    if (!was) by.set(id, { id, name: connName(s.name), rules: rulesOf(s.name), state: s.state ?? "", read: readOnly(id) });
    else { was.rules = uniq([...was.rules, ...rulesOf(s.name)]); if (s.state === "ok") was.state = "ok"; }
  }
  const order = Object.keys(CONNECTORS), at = (c) => (c.read ? order.indexOf(c.id) : order.length);
  return [...by.values()].sort((x, y) => at(x) - at(y) || (x.name.toLowerCase() < y.name.toLowerCase() ? -1 : 1));
}

// --- what's on ---

export const cleanUses = (v) => Object.fromEntries(Object.entries(obj(v) ?? {}).filter(([k, x]) => ID.test(k) && typeof obj(x)?.on === "boolean").slice(0, 200).map(([k, x]) => [k, { on: x.on, rules: arr(x.rules).filter((r) => RULE.test(r)).slice(0, 10) }]));
export const cleanPicks = (v) => Object.fromEntries(Object.entries(obj(v) ?? {}).filter(([k, x]) => ID.test(k) && typeof x === "boolean").slice(0, 200));
// Whether one is on: the task's own pick, else what Setup says, else how it begins.
export const isOn = (id, uses, picks = null) => own(picks, id) ?? own(uses, id)?.on ?? !readOnly(id);
// Setup's record after a switch: only what isn't as it begins.
export function withUse(uses, id, on, rules) {
  const next = { ...uses };
  delete next[id];
  if (on !== !readOnly(id)) next[id] = { on, rules };
  return cleanUses(next);
}
// A task's picks after a press on its Start card: only what isn't as Setup has it.
export function withPick(picks, uses, id, on) {
  const next = { ...picks };
  delete next[id];
  if (on !== isOn(id, uses)) next[id] = on;
  return next;
}

// --- the rule ---

// Of a connector's tools (names, null when they couldn't be read), those an agent mustn't have when it can only read with it:
// [rule], or null when that can't be told and the whole connector has to go.
function writes(id, rule, names) {
  const mine = arr(names).filter((t) => t.startsWith(`${rule}__`));
  if (!mine.length || !mine.every((t) => TOOL.test(t))) return null;
  const reads = new Set(Object.values(READ_TOOLS[id] ?? {}).flat().map((t) => `${rule}__${t}`));
  return uniq([...arr(WRITE_TOOLS[id]).map((t) => `${rule}__${t}`), ...mine.filter((t) => !reads.has(t))]);
}
// The connectors on that an agent wouldn't get at all, since their tools can't be read: [id]. names: the tools read.
export const blindOf = (items, names) => items.filter((c) => c.read && c.on && c.rules.every((r) => !writes(c.id, r, names))).map((c) => c.id);

// What the Start card hands over: { [id]: { on, rules } } as it showed them.
export const shownOf = (items) => Object.fromEntries(items.map((c) => [c.id, { on: c.on, rules: c.rules }]));
export const cleanShown = (v) => (obj(v) ? cleanUses(v) : null);

// The rule for one start: { deny, more, blind }. deny: what the agent is refused, for denyArgs.
//   shown: what the card showed (null: it couldn't name them, and then what begins off stays off)   uses: Setup's
//   servers: what its account has now   tools: the three's tools now, null when they couldn't be read
//   without: the ones the card said the agent wouldn't get
// more: connectors it would get that the card didn't show. blind: ones shown on that it wouldn't get, unsaid. With either,
// nothing should start.
export function grant({ shown = null, uses = {}, servers = [], tools = null, without = [] }) {
  const deny = new Set(), more = [], blind = [], all = (l) => l.forEach((r) => deny.add(r));
  const now = connectorsOf(servers), nowOf = (id) => now.find((c) => c.id === id);
  for (const id of Object.keys(CONNECTORS)) {
    const s = own(shown, id), rules = uniq([CONNECTORS[id], ...(s?.rules ?? []), ...(own(uses, id)?.rules ?? []), ...(nowOf(id)?.rules ?? [])]);
    if (!s?.on || without.includes(id)) { all(rules); continue; }
    const ways = rules.map((r) => [r, writes(id, r, tools)]);
    for (const [r, w] of ways) all(w ?? [r]);
    if (ways.every(([, w]) => !w)) blind.push(id);
  }
  // What's off in Setup or on the card, by every name it was seen under.
  for (const [id, u] of Object.entries(uses)) if (!u.on && !own(shown, id)?.on) all(u.rules);
  for (const [id, s] of Object.entries(shown ?? {})) if (!s.on && !readOnly(id)) all(s.rules);
  for (const c of now) {
    if (c.read) continue;
    const s = own(shown, c.id);
    if (s ? !s.on : !isOn(c.id, uses)) all(c.rules);
    else if (shown && !c.rules.every((r) => s?.rules.includes(r))) more.push(c.name);
  }
  return { deny: [...deny].sort(), more, blind };
}

// --- words ---

export const usesWords = (n) => (n === 0 ? "no connectors" : n === 1 ? "1 connector" : `${n} connectors`);
export const listed = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
export const nameOf = (id) => ({ slack: "Slack", gmail: "Gmail", googlecalendar: "Google Calendar" }[id] ?? connName(id));
