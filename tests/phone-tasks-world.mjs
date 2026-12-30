// What the tests of the assistant's tasks and of always-on agents on a phone stand on: a made-up home with Acme, Blog and Docs, an
// assistant (Helper, in Docs) and another agent (Watcher, in Acme), and the Mac's part as worker.js puts it together.
import fs from "node:fs";
import * as W from "./phone-start-world.mjs";
import { Does } from "../mods/ws-switcher/phone/does.js";
import { Tasks } from "../mods/ws-switcher/phone/tasks.js";
import * as F from "../mods/ws-switcher/alwaysfacts.js";
import * as A from "../mods/ws-switcher/assistfacts.js";
export { until, wait, number, ANN, BEN } from "./phone-start-world.mjs";

export const put = (f, v) => { fs.mkdirSync(f.slice(0, f.lastIndexOf("/")), { recursive: true }); fs.writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v)); };
export const now = Date.now(), HOUR = 3600e3;
const homes = [];
process.on("exit", () => { for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });

const src = (id, folder) => ({ ...F.newSource({ id, title: `The ${id}`, command: "node read.mjs", folder, origins: ["https://mail.example.com"] }), approval: { identity: "x", at: 1 } });
export const watch = (id, sources, more = {}) => ({ ...F.newWatch({ id, instruction: "what asks me", sources, hours: { from: "00:00", to: "23:59", days: "every" } }), ...more });
export const row = (id, more = {}) => ({ id, rev: 3, state: "suggested", why: null, from: null, kind: "work", title: `Title ${id}`, by: "Robin", due: null, ws: "acme", project: null, maybe: [], refs: [{ source: "mail", id: `m-${id}`, thread: "th", at: new Date(now - HOUR).toISOString(), where: "Inbox", by: "Robin", url: `https://mail.example.com/m/${id}` }], at: now - 9 * HOUR, updated: now - 8 * HOUR, seenAt: null, body: 1, alert: "recap", run: null, ...more });
export const finding = (id, more = {}) => ({ id, status: "open", title: `Found ${id}`, reason: "It fails", next: "Look", source: "builds", thread: "th", evidence: [{ source: "builds", id: `e-${id}`, at: now - HOUR, author: "Robin", text: "red", ref: { url: `https://mail.example.com/${id}` }, thread: "th" }], openedAt: now - HOUR, raisedAt: now - HOUR, updated: now - HOUR, ...more });

export async function world({ rows = [row("t-1")], bodies = {}, findings = [finding("f-1"), finding("f-2")] } = {}) {
  const h = W.home(), ws = `${h}/.herdr/workspaces`, on = `${h}/.herdr/always-on`;
  homes.push(h);
  for (const [id, name] of [["blog", "Blog"], ["docs", "Docs"]]) { put(`${ws}/${id}/workspace.jsonc`, { name, root: `${h}/work/${id}` }); fs.mkdirSync(`${h}/work/${id}`, { recursive: true }); }
  for (const p of ["acme/store", "acme/api", "blog/site"]) fs.mkdirSync(`${h}/work/${p}/.git`, { recursive: true });
  put(`${ws}/acme/workspace.jsonc`, { name: "Acme", root: `${h}/work/acme`, folders: ["store", "api"] });
  put(`${ws}/blog/workspace.jsonc`, { name: "Blog", root: `${h}/work/blog`, folders: ["site"] });
  const helper = { ...F.newAgent({ ws: "docs", name: "Helper", preset: "watcher", id: "helper", gen: "g1" }), mode: "live", sources: [src("mail", `${h}/work/docs`)], watches: [watch("w", ["mail"])] };
  const watcher = { ...F.newAgent({ ws: "acme", name: "Watcher", preset: "watcher", id: "watcher", gen: "g2" }), mode: "live", sources: [src("builds", `${h}/work/acme`), src("site", `${h}/work/blog/site`)], watches: [watch("w", ["builds", "site"])] };
  const w = { h, on, files: { assistant: `${on}/assistant.json`, tasks: `${on}/docs/helper/tasks.json`, agents: `${on}/acme/agents.json`, state: `${on}/acme/watcher/state.json` } };
  put(w.files.assistant, A.serializeAssistant({ ...A.emptyAssistant(), ws: "docs", agent: "helper", gen: "g1", since: 1 }));
  put(`${on}/docs/agents.json`, F.serializeAgentsFile({ ...F.emptyAgentsFile(), agents: [helper] }));
  put(w.files.agents, F.serializeAgentsFile({ ...F.emptyAgentsFile(), agents: [watcher] }));
  put(w.files.state, F.serializeState({ ...F.stateFor(watcher), findings: Object.fromEntries(findings.map((f) => [f.id, f])) }));
  Object.assign(w, {
    save: (list) => put(w.files.tasks, A.serializeTasks({ ...A.emptyTasks("g1"), rev: 40, tasks: Object.fromEntries(list.map((r) => [r.id, r])) })),
    body: (r, more = {}) => put(A.bodyPath(h, helper, r), A.serializeBody({ ...A.emptyBody(), ask: "Do it", ...more })),
    task: (id) => A.parseTasks(fs.readFileSync(w.files.tasks, "utf8")).tasks[id], textOf: (id) => A.parseBody(fs.readFileSync(A.bodyPath(h, helper, w.task(id)), "utf8")),
    agent: () => F.parseAgentsFile(fs.readFileSync(w.files.agents, "utf8")).agents[0], report: () => F.parseState(fs.readFileSync(w.files.state, "utf8")),
    off: (...ids) => { put(`${h}/off.json`, ids); put(`${h}/.herdr/phone/options.json`, { off: ids }); },
    // The background runner's sign of life.
    runner(alive = true) { put(`${h}/.herdr/runner/switch`, alive ? "on" : "off"); put(`${h}/.herdr/runner/alive`, { at: alive ? Date.now() : 1, pid: process.pid }); },
    // Each start of the Mac's part is ended with the world, also when its test fails.
    ended: new Map(), starts: [], start() { const m = mac(w); w.starts.push(m); return m; },
    async close() { for (const m of w.starts) await m.end(); await w.engine.close(); },
  });
  w.save(rows);
  for (const r of rows) w.body(r, bodies[r.id]);
  w.engine = await new W.StandIn(`${h}/e.sock`).open();
  return w;
}
// One start of the Mac's part over what's in the home.
function mac(w) {
  const m = W.mac(w.h), log = (...a) => m.logs.push(a.join(" "));
  const signKey = w.signKey ?? "k1", does = new Does({ gate: m.reads.gate, presses: m.presses, book: { phones: () => m.phones.map((p) => ({ ...p, signKey })) }, dir: m.dir, refuses: (id) => m.shut.get(id) ?? null, log });
  const tasks = new Tasks({ reads: m.reads, does, starts: m.starts, home: w.h, log, every: 10, ...w.times }), line = m.line();
  // gate.run as the worker does it; said: the answer's own bytes, without the call's number.
  const ask = async (call, args = {}, phone) => m.ask(line, call, { ws: undefined, ...args }, phone);
  return { ...m, does, tasks, line, other: m.line, ask, do: (args, phone) => ask("task_do", { task: "t-1", rev: 3, act: W.number(), ...args }, phone), always: (args) => ask("always_do", { ws: "acme", agent: "watcher", gen: "g2", act: W.number(), ...args }),
    nudges: () => line.said.filter((o) => o.event === "changed" && o.what === "always").length, end: () => (w.ended.get(m) ?? w.ended.set(m, m.stop()).get(m)) };
}
