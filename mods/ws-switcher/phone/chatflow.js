// A workflow of Claude Code's: how many of its agents are done, and a row for each of them. The conversation only says that
// it began and that it's over; the rest stands in small files beside it, seen with 2.1.293 to 2.1.354:
//
//   <project>/<conversation>/subagents/workflows/<run>/journal.jsonl   a line `started` for each agent, then `result` or `failed`
//   <project>/<conversation>/subagents/workflows/<run>/agent-<id>.jsonl   each agent's own conversation
//   <project>/<conversation>/workflows/<run>.json                      written when it's over: each agent's model and numbers
//
// They're looked for beside the conversation's file where that lies now: the folder a result names is an old one once the
// conversation has moved. What can't be read says nothing: then the numbers are null.

import fs from "node:fs";
import path from "node:path";
import { lineOf, modelName } from "./chatwords.js";

const MOST = 32 << 20;       // bytes of one of these files
const EVERY = 1000;          // ms between two looks while one works and somebody follows
const NAME = /^[A-Za-z0-9][\w-]{0,99}$/;
const HOME = /^(.*\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}))(?:\.jsonl$|\/subagents\/)/;
const STATES = { done: "finished", error: "failed", result: "finished", failed: "failed" };

// The bytes of a file as text with a stamp of it, or null. No link, and nothing but a file.
function textOf(file, stamp = null) {
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const s = fs.fstatSync(fd), now = `${s.ino} ${s.size} ${s.mtimeMs}`;
    if (!s.isFile() || s.size > MOST) return null;
    return { stamp: now, text: now === stamp ? null : fs.readFileSync(fd, "utf8") };
  } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
}
const json = (s) => { try { const o = JSON.parse(s); return o && typeof o === "object" ? o : null; } catch { return null; } };
const number = (n) => (Number.isFinite(n) ? n : null);

// The journal's agents, in the order they began: Map id -> { label, end }. One that was tried again counts once.
export function agentsOf(text) {
  const all = new Map();
  for (const l of String(text ?? "").split("\n")) {
    const o = l ? json(l) : null; // the last line may be half a one
    if (typeof o?.agentId !== "string") continue;
    if (o.type === "started") { const had = all.get(o.agentId); all.set(o.agentId, { label: o.label ?? had?.label ?? null, end: null }); }
    if (!all.has(o.agentId)) continue;
    if (o.type === "result" || o.type === "failed") all.get(o.agentId).end = o.type;
  }
  return all;
}

export class Flows {
  // rows(): the conversation's Rows, file(): where its file is now, or null. tell(): numbers changed while it's followed.
  constructor({ rows, file, mask = () => [], tell = () => {}, every = EVERY }) { Object.assign(this, { rows, file, mask, tell, every, read: new Map(), timer: null }); }

  home() { const m = HOME.exec(this.file() ?? ""); return m ? { dir: m[1], conv: `claude:${m[2]}` } : null; }
  // What the journal of a run says: { stamp, agents }, read again only when it's another one than before.
  journal(home, run) {
    if (!home || typeof run !== "string" || !NAME.test(run)) return null;
    const file = path.join(home.dir, "subagents/workflows", run, "journal.jsonl"), had = this.read.get(file) ?? { stamp: null }, got = textOf(file, had.stamp);
    if (!got) return null;
    const { stamp, text } = got;
    if (stamp === had.stamp) return had;
    const now = { stamp, agents: agentsOf(text) };
    this.read.set(file, now);
    return now;
  }
  // The numbers of all its workflows, laid into their rows.
  look() {
    const rows = this.rows(), runs = rows.flows();
    if (!runs.length) return;
    const home = this.home();
    for (const { id, run } of runs) {
      const j = this.journal(home, run);
      if (j) rows.counts(id, { done: [...j.agents.values()].filter((a) => a.end).length, all: j.agents.size });
    }
  }
  follow(on) {
    clearInterval(this.timer);
    this.timer = !on ? null : setInterval(() => {
      if (!this.rows().flows().some((x) => x.works)) return;
      const { n } = this.rows();
      this.look();
      if (this.rows().n !== n) this.tell();
    }, this.every);
  }

  // The agents of the workflow in this row, or null when it's no workflow's.
  inside(id) {
    const rows = this.rows(), flow = rows.flowOf(id), home = this.home(), { mask } = this;
    if (!flow) return null;
    const agents = new Map(this.journal(home, flow.run)?.agents), known = new Map();
    if (!home || !NAME.test(flow.run ?? "")) return [];
    const record = json(textOf(path.join(home.dir, "workflows", `${flow.run}.json`))?.text);
    for (const r of Array.isArray(record?.workflowProgress) ? record.workflowProgress : []) if (r?.type === "workflow_agent" && typeof r.agentId === "string") { known.set(r.agentId, r); if (!agents.has(r.agentId)) agents.set(r.agentId, { label: null, end: null }); }
    const out = [];
    for (const [agent, a] of agents) {
      if (!NAME.test(agent)) continue;
      const r = known.get(agent), born = bornAt(path.join(home.dir, "subagents/workflows", flow.run, `agent-${agent}.jsonl`)), conv = born === null ? null : `${home.conv}/agent-${agent}`;
      if (conv) rows.speaks.add(conv);
      if (conv && rows.held.has(conv)) continue;
      out.push({ id: `f.${id}.${agent}`, k: "agent", at: number(r?.startedAt ?? born), turn: flow.turn, kind: "sub", for: lineOf(r?.label ?? a.label, mask).line, name: null, type: null, model: r?.model ? modelName(lineOf(r.model, mask).line) : null,
        state: STATES[r?.state] ?? STATES[a.end] ?? (flow.state === "works" ? "works" : flow.state === "stopped" ? "stopped" : "none"), ms: number(r?.durationMs), steps: number(r?.toolCalls), tokens: number(r?.tokens), conv });
    }
    return out;
  }
}
// When a file began, or null when there's none.
function bornAt(file) { try { const s = fs.lstatSync(file); return s.isFile() ? Math.trunc(s.birthtimeMs) : null; } catch { return null; } }
