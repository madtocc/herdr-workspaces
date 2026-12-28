// The criteria of a spec that wait for a check by hand, for a phone (`hands`): those that Specs draws Checked and It doesn't at
// (ws-specs/viewfacts.js criterionRows). What the person found comes back through decide.js, signed over the sum that's given here.
//
//   hands { ws, item, follow? }   { state: "here", n, at, item, title, checks: [{ n, text, left, sum }] }, { state: "gone" }, { off: "specs" }

import * as F from "../specfacts.js";
import * as S from "../signfacts.js";
import { no } from "./homes.js";
import { before } from "./papers.js";
import { numberOf } from "./boardrows.js";

export class Hands {
  constructor({ reads }) {
    this.reads = reads;
    reads.gate.add("hands", "one", (_p, a, _l, [ws], _now, since) => this.answer(ws, a.item, since), null, false, { what: "specs", key: (_a, [ws]) => ws.id });
  }
  async answer(ws, item, since = Date.now()) {
    const { papers } = this.reads, by = since + papers.within;
    await this.reads.ready();
    try { return await papers.wanting(ws.id, () => before(this.read(ws, item, by), by)); }
    catch (e) {
      if (e?.word !== "not_there" || !papers.isRead(ws.id)) throw e;
      return papers.kept.get(ws.id).on ? { state: "gone" } : { off: "specs" };
    }
  }
  async read(ws, item, by) {
    const { papers } = this.reads, { x } = await papers.find(ws, item, "specs", by), { said, text } = await papers.both(ws, x, by, "spec", "show", x.r.id);
    if (said.error) throw no("unreadable", "herdr-ws-spec can't read it");
    // The words are the file's own, as herdr-ws-spec reads them when the answer comes.
    const words = new Map(F.parseSpec(text).criteria.map((c) => [c.n, c.text]));
    const checks = (Array.isArray(said.criteria) ? said.criteria : []).map((c) => ({ n: c.n, text: words.get(c.n), left: F.exceptOf({ except: c.checkByHand }) }))
      .filter((c) => c.text !== undefined && c.left.length).map((c) => ({ ...c, sum: S.checkSum(c) }));
    const { title } = x.r;
    return { state: "here", n: numberOf([title, checks]), at: Date.now(), item: x.r.id, title, checks };
  }
}
