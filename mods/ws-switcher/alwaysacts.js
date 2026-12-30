// What the person does with an always-on agent's report, and its Check now, Pause and Resume, by one rule for whoever is asked:
// the switcher's store (always.js, a press in the window) and the part for phones. alwaysfacts.js has the rules.
//
// Every write is made under the workspace's lock (locked) and is a compare-and-swap on the text that was read (writeTextFile's
// expected). io: { home(), exec, read(path) -> text or null, writeTextFile(path, text, expected) }.
// What it refuses is an Error in the words the page shows, with `why` in one word for a phone: changed, state, setup, paused, ended,
// busy, damaged or gone.
import { ROOT, LOCK_SH, lockPath, plainId, agentsPath, parseAgentsFile, serializeAgentsFile, statePath, parseState, serializeState, belongsTo,
  snoozeFinding, handleFinding, markSeen, markVisit, runsChecks, watchState } from "./alwaysfacts.js";

const no = (why, text) => Object.assign(new Error(text), { why });
const agentDir = (io, a) => `${io.home()}/${ROOT}/${a.ws}/${a.id}`;

// fn while holding the workspace's lock (made with its folder, the person's alone).
export async function locked(io, ws, fn) {
  if (!plainId(ws)) throw no("gone", "No such workspace");
  const lock = lockPath(io.home(), ws);
  await io.exec("mkdir", ["-p", "-m", "700", `${io.home()}/${ROOT}/${ws}`]).catch(() => {});
  const r = await io.exec("sh", ["-c", LOCK_SH, "sh", lock, "50"]).catch(() => ({ code: 1 }));
  if (r.code !== 0) throw no("busy", "Another window or the background runner is saving this workspace's agents: try again");
  try { return await fn(); }
  finally { await io.exec("rm", ["-rf", lock]).catch(() => {}); }
}

export async function agentOf(io, ws, id) {
  const file = parseAgentsFile(await io.read(agentsPath(io.home(), ws)));
  if (file.corrupt) throw no("damaged", `${ws}'s agents file is damaged (${file.corrupt})`);
  const a = file.agents.find((x) => x.id === id);
  if (!a) throw no("gone", "That agent isn't there any more");
  return a;
}
// agents.json changed by fn(file) -> { next, out }.
export async function editAgents(io, ws, fn) {
  const path = agentsPath(io.home(), ws), text = await io.read(path), file = parseAgentsFile(text);
  if (file.corrupt) throw no("damaged", `${ws}'s agents file is damaged (${file.corrupt}); it was left as it is`);
  const { next, out } = fn(file);
  await io.writeTextFile(path, serializeAgentsFile(next), text);
  return out;
}
// Its one agent changed by fn.
export const inAgent = (id, fn) => (file) => {
  if (!file.agents.some((x) => x.id === id)) throw no("gone", "That agent isn't there any more");
  return { next: { ...file, agents: file.agents.map((x) => (x.id === id ? fn(x) : x)) }, out: { agent: id } };
};
// The state a finding lives in: the agent's saved report. fn(state) -> { ok, state } or { ok: false, error, stale? }.
export async function editFindings(io, a, fn) {
  const path = statePath(io.home(), a), text = await io.read(path);
  // No report yet: nothing to mark (a visit or a look never makes one).
  if (text == null) return { agent: a.id };
  const st = parseState(text);
  if (st.corrupt) throw no("damaged", "Its saved report is damaged: nothing was changed");
  if (!belongsTo(a, st)) throw no("damaged", "Its saved report belongs to an earlier agent of that name");
  const r = fn(st);
  if (!r.ok) throw no(r.gone ? "gone" : r.stale ? "changed" : "state", r.error);
  if (r.state !== st) await io.writeTextFile(path, serializeState(r.state), text);
  return { agent: a.id };
}

// Whether Check now counts for it: else why not, thrown.
export function mayCheck(a, now = Date.now()) {
  if (a.paused) throw no("paused", "It's paused: resume it, then Check now");
  if (!runsChecks(a)) throw no("setup", "Start its trial first: nothing is checked in Setup");
  const states = (a.watches ?? []).map((w) => watchState(w, now));
  if (!states.includes("active")) throw no(states.includes("paused") || states.includes("stopped") ? "paused" : "ended", "Its watch is paused, stopped or expired: resume it or edit its end first");
}
export const ALWAYS_ACTS = ["snooze", "handled", "seen", "visit", "pause", "check-now"];
// One of them, under the lock, which whoever asks holds. ask: as always.js names its fields; a rev is optional, as in the window.
export async function act(io, ask, now = Date.now()) {
  const ws = String(ask.ws ?? "");
  // Resume (paused: false) with a watch starts that one too: one press, whichever of the two held it.
  if (ask.action === "pause") return editAgents(io, ws, inAgent(ask.agent, (a) => ({ ...a, paused: Boolean(ask.paused),
    watches: (a.watches ?? []).map((w) => (!ask.paused && w.id === ask.watch && ["paused", "stopped"].includes(w.state) ? { ...w, state: "active", stateAt: now } : w)) })));
  const a = await agentOf(io, ws, ask.agent);
  switch (ask.action) {
    // Snooze, Handled and Seen: the agent's own record only (nothing is sent, no source or ledger changes).
    case "snooze": return editFindings(io, a, (st) => snoozeFinding(st, ask.finding, { until: ask.until, now, rev: ask.rev ?? null, hours: (a.watches ?? [])[0]?.hours ?? null }));
    case "handled": return editFindings(io, a, (st) => handleFinding(st, ask.finding, { now, rev: ask.rev ?? null }));
    case "visit": return editFindings(io, a, (st) => ({ ok: true, state: markVisit(st, now) }));
    case "seen": return editFindings(io, a, (st) => ({ ok: true, state: markSeen(st, ask.findings, now) }));
    case "check-now": {
      mayCheck(a, now);
      const path = `${agentDir(io, a)}/.check-now`;
      await io.writeTextFile(path, String(now), await io.read(path));
      return { agent: a.id };
    }
    default: throw new Error(`Unknown ask ${ask.action}`);
  }
}
