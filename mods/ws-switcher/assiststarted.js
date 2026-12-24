// The agents that a press on Start gave the assistant's tasks, noted in its costs.json (costfacts.js), so that its page can say
// how many there were this month and ask History what they cost. Not Herdr's own runs (a reply, a piece of research), and not an
// agent that the board or a person put on a task's card.
//
// One is noted as soon as its terminal is there; what a stop of Herdr left out is noted by the next look, from its task. Its
// conversation is known a little later, and is looked for from the note and not from the task, which may be done and gone by
// then. An address can be another terminal's after a restart: only one with the start's own tab is asked.
import { terminalOf } from "./runfacts.js";
import { monthsKept } from "./costfacts.js";
import { dayKey } from "./alwaysfacts.js";

const LOOK = 10000;

export class StartedWork {
  // work: the AssistWork.
  constructor(work) { this.w = work; this.last = 0; }
  costs() { return this.w.always()?.costs ?? null; }
  note(a, row, terminal) { this.costs()?.start(a, { id: row.run.id, at: row.run.started, terminal, tab: row.run.tab }); }

  // tasks: tasks.json as the look read it.
  async look(a, tasks) {
    const costs = this.costs(), now = this.w.clock();
    if (!costs || now - this.last < LOOK) return;
    this.last = now;
    const noted = await costs.started(a), kept = monthsKept(now);
    if (!noted) return;
    const rows = Object.values(tasks.tasks).filter((r) => r.run?.terminal && r.run.tab && !r.run.handed && Number.isFinite(r.run.started));
    for (const r of rows) if (kept.includes(dayKey(r.run.started).slice(0, 7)) && !noted.some((x) => x.id === r.run.id)) this.note(a, r, r.run.terminal);
    const open = noted.filter((x) => !x.conv);
    if (!open.length) return;
    const terms = this.w.terminals() ?? [], agents = this.w.agents() ?? [];
    for (const x of open) {
      const term = x.tab ? terminalOf(x, terms) : null;
      if (!term) continue;
      const app = agents.find((g) => g.address === x.terminal)?.app ?? rows.find((r) => r.run.id === x.id)?.run.app ?? (term.state === "live" ? null : "claude");
      const conv = app ? await this.w.conversation(x.terminal, app).catch(() => null) : null;
      if (conv) costs.start(a, { ...x, conv: `${conv.provider}/${conv.id}` });
    }
  }
}
