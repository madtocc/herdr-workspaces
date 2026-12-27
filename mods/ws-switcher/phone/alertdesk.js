// Whether the person is at this Mac, for the phones that stay silent meanwhile (`quiet`, alerts.js). A look starts two programs
// (desk.js), so there's one only while such a phone has something it hasn't rung for: right away, then each 30 seconds, one
// for all phones. Nothing is remembered for longer than that. What can't be read counts as "somebody is there".

import * as real from "./desk.js";
import { plan } from "./alertfacts.js";

const THERE = 30000;  // how long "somebody is there" holds
const AWAY = 2000;    // "nobody is" only for the phones of the same moment: somebody may have sat down since
const LONGEST = 4000; // for a look without an end

// Whether this phone would ring now if nobody were at the Mac, or once the minute after a "5 things wait" is over.
export const heldBack = (phone, items, now) => phone.quiet === true && plan({ ...phone, manyAt: null }, items, { now, away: true }).send === "ring";

export class AlertDesk {
  constructor({ desk = real, now = Date.now, log = () => {} } = {}) { Object.assign(this, { desk, now, log, last: null, asking: null }); }

  // true: it's locked, or nobody touched it for five minutes.
  async away() {
    const l = this.last, now = this.now();
    if (l && now >= l.at && now - l.at < (l.away ? AWAY : THERE)) return l.away;
    return this.asking ??= this.look().finally(() => { this.asking = null; });
  }
  async look() {
    const at = this.now();
    let away = false, t;
    try { away = this.desk.away(await Promise.race([this.desk.look(), new Promise((r) => { t = setTimeout(r, LONGEST, null); })])) === true; }
    catch (e) { this.log("whether someone uses the Mac:", e?.name ?? "?"); }
    clearTimeout(t);
    this.last = { at, away };
    return away;
  }
  // When to look again while something is held back.
  next() { return (this.last?.at ?? this.now()) + THERE; }
  forget() { this.last = null; }
}
