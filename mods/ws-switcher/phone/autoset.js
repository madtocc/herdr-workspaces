// An automation switched on or off from a phone, and a run that waits its turn taken out.
//
//   auto_set { ws, name, act, on }      { is: "in", auto, same? }: its row as it is by now
//   run_cancel { ws, run, act }         { is: "in", run }, or no: gone, started (it began meanwhile, `now` is its row), nobody, silent
//
// The switch is written into the automation's own file here, so it works with everything else on the Mac closed: one line of it, compared
// with what's there right before, and with what came out for it (put.js, exact). Whoever switched last wins, and nothing else that was
// written meanwhile is lost. Then whoever runs automations is asked to read the files again, because a folder watch may tell of it
// seconds later.

import crypto from "node:crypto";
import fs from "node:fs";
import { CANCEL_PHONE } from "../phoneasks.js";
import { onIn, splitFront, switched } from "../autofacts.js";
import { put, sweep } from "./put.js";
import { no as stop } from "./homes.js";
import { OFF, no } from "./autoruns.js";

const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };

export class AutoSet {
  constructor(autos) {
    Object.assign(this, { autos, does: autos.does, runs: autos.runs, asker: autos.asker });
    const { gate, reads } = autos;
    this.does.kind("auto-set", { off: "automations", judge: (x) => this.judged(x), tells: async (x) => ({ auto: await autos.rowOn(x.ws, x.by?.name ?? x.named) }), over: (x) => this.after(x) })
      .kind("run-cancel", { off: "automations", judge: (x) => this.judgedCancel(x), tells: async (x) => ({ run: await autos.runRow(x.ws, x.by.run) }), over: (x) => this.asker.clear(x) });
    gate.add("auto_set", "one", async (phone, a, _l, [d]) => { await reads.ready(); return this.set(phone, a, d); }, null, false, null, true)
      .add("run_cancel", "one", async (phone, a, _l, [d]) => { await reads.ready(); return this.cancel(phone, a, d); }, null, false, null, true);
  }

  set(phone, { name, act, on }, d) {
    if (typeof on !== "boolean") throw stop("failed", "on or off");
    return this.does.once({ phone, ws: d.id, what: "auto-set", act, asked: [name, on] }, async (run) => {
      if (this.runs.off()) return no("off", OFF);
      const a = await this.autos.its(d, name);
      if (!a) return no("gone");
      const every = a.scope === "global", its = { ws: d.id, every };
      let wrote = false;
      sweep(a.file); // what one that was ended in the middle took out goes back in first
      const r = await put(a.file, (text) => {
        if (text === null) return { no: "gone" };
        if (!splitFront(text).has) return { no: "broken" };
        return onIn(text, its) === on ? text : switched(text, { on, ...its, all: this.autos.gate.look().all.map((x) => x.id) });
      }, {
        begin: (was) => { wrote = true; run.begin({ look: { what: "auto", on: name, how: on ? "on" : "off" }, by: { name, every, on, was: sha(was) } }); },
        last: () => this.does.still(run.entry, run.key), exact: true,
      });
      if (r.is !== "in") return no(r.why === "busy" ? "write" : r.why === "unsafe" ? "broken" : r.why);
      if (!wrote) { run.entry.named = name; return { is: "in", same: true }; }
      this.asks(run.entry);
      await this.autos.shows(d.id, (p) => (p.automations?.[d.id] ?? []).find((x) => x.name === name)?.enabled === on, 2000);
      return { is: "in" };
    });
  }
  // Nobody waits for the answer to this one: with nobody there the file has it.
  asks(x) { if (this.runs.runner().by !== "nobody") try { this.asker.send(x, { do: "look" }, this.autos.wait); } catch (e) { this.autos.log("asking the Mac to look:", e?.code ?? e?.name); } }
  // Its ask goes once somebody took it, or nobody can any more.
  after(x) { this.asker.end(x).then(() => this.asker.clear(x)).catch((e) => this.autos.log("a look that was asked for:", e?.code ?? e?.name)); }
  judged({ ws, by }) {
    const file = this.runs.fileOf(ws, by.name, by.every), clean = sweep(file), text = read(file);
    if (text === null || !clean) return { is: "unsure" };
    return onIn(text, { ws, every: by.every }) === by.on ? { is: "in" } : sha(text) === by.was ? { is: "never" } : { is: "unsure" };
  }

  cancel(phone, { run: id, act }, d) {
    return this.does.once({ phone, ws: d.id, what: "run-cancel", act, asked: [id] }, async (run) => {
      if (this.runs.off()) return no("off", OFF);
      if (typeof id !== "string" || !id || id.length > 100) return no("gone");
      const of = async () => (await this.runs.all([d])).runs, r = (await of()).find((x) => x.id === id);
      if (r && r.status !== "queued") return no("gone");
      if (!r) return this.began(d, id, await this.autos.shows(d.id, (p) => (p.runs ?? []).some((x) => x?.ws === d.id && x.was === id)));
      if (this.runs.runner().by === "nobody") return no("nobody");
      run.begin({ look: { what: "auto", on: r.name, how: "cancel" }, by: { name: r.name, run: id } });
      this.asker.send(run.entry, { do: "cancel", workspace: d.id, run: id }, this.autos.wait);
      const end = await this.asker.end(run.entry, run.step);
      if (end.is === "back") return no("silent");
      if (end.is === "no" && end.why === "started") return this.began(d, id, await this.autos.shows(d.id, (p) => (p.runs ?? []).some((x) => x?.was === id)));
      if (end.is === "no") return no(end.why);
      if (end.is !== "in") return null;
      await this.autos.shows(d.id, (p) => (p.runs ?? []).find((x) => x?.id === id)?.status !== "queued");
      return { is: "in" };
    });
  }
  // It isn't in the queue any more: with the run that came of it, once that's in the list.
  async began(d, id, is) {
    const { runs } = await this.runs.all([d]), r = runs.find((x) => x.was === id);
    return is || r ? no("started", { now: r ? await this.autos.runRow(d.id, r.id) : null }) : no("gone");
  }
  judgedCancel(x) {
    const r = this.autos.reads.needs.runner().runs.find((y) => y?.id === x.by.run && y.ws === x.ws);
    if (r?.status === "skipped" && r.note === CANCEL_PHONE) return { is: "in" };
    return this.autos.stood(x);
  }
}
