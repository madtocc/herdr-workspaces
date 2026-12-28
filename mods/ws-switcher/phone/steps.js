// One step of a card's To try, from a phone: ticked, unticked, marked as one that didn't work, or that taken back. The rules for the
// text are the Mac's own (inboxfacts.js); how it's written is cardput.js.
//
//   card_step { ws, card, n, was, do, said?, pics? }
//
// pics left out: a step that's marked already keeps the pictures it has. [] takes them away.
// was: what stood for the list the person looked at (boardrows.js trySum()). It's compared with the list in the very text that the
// step then goes into, so a step never lands on another one, and what else changed on the card meanwhile stays as it is.

import { split } from "../boardplan.js";
import { withToTry, withFailed, withoutFailed, saidOf, SAID_MAX } from "../inboxfacts.js";
import { entryOf } from "./cards.js";
import { trySum, tryOf } from "./boardrows.js";
import { no } from "./homes.js";

const DO = { tick: (t, n) => withToTry(t, n, true), untick: (t, n) => withToTry(t, n, false), failed: withFailed, back: withoutFailed };
const PIC = /^[0-9a-f]{16}$/, MOST = 4;

// The steps in a card's whole text, as the board has them.
export const triesOf = (name, text) => entryOf(`${name}.md`, "", Buffer.from(text)).tries;
// A change to what's below the front matter alone: what stands above is never taken for a step.
const below = (text, fn) => { const { body } = split(text); return text.slice(0, text.length - body.length) + fn(body); };
// Whether the step that was put in place is on the card as it is now, by its words, its box and its note, wherever it stands: as
// often as in what was written.
function stands(now, put, n) {
  const key = (x) => JSON.stringify([x.text, x.checked, x.failed]), one = key(put.items[n]), count = (t) => t.items.filter((x) => key(x) === one).length;
  return count(now) >= count(put);
}
// This Mac's day.
export const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export class Steps {
  // put: cardput.js. pictures: picput.js. did({ phone, name, what, how, ws, card }): something was written.
  constructor({ reads, put, pictures, did = () => {}, now = Date.now }) {
    Object.assign(this, { reads, put, pictures, did, now });
    reads.gate.add("card_step", "one", (phone, a, _line, [ws]) => this.step(phone, a, ws.id), null, false, null, true);
  }

  async step(phone, { card, n, was, do: what, said = "", pics: asked = null }, ws) {
    const pics = asked ?? [];
    if (typeof card !== "string" || !Object.hasOwn(DO, what) || !Number.isSafeInteger(n) || n < 0 || typeof was !== "string") throw no("failed", "not a step");
    if (typeof said !== "string" || !Array.isArray(pics) || pics.length > MOST || new Set(pics).size !== pics.length || !pics.every((p) => typeof p === "string" && PIC.test(p))) throw no("failed", "not what goes with a step");
    const { board, home } = this.reads, bad = what === "failed";
    if (bad && saidOf(said).length > SAID_MAX) return { is: "no", why: "long" };
    let other = null, lacks = [];
    const r = await this.put.edit(ws, card, (text) => {
      const tries = triesOf(card, text);
      if (trySum(tries) !== was) { other = tries; return { no: "changed" }; }
      if (n >= tries.items.length) return { no: "none" };
      if (!bad) return below(text, (t) => DO[what](t, n));
      const files = pics.map((p) => this.pictures.get(phone.id, ws, p)?.file ?? null);
      lacks = pics.filter((_, i) => files[i] === null);
      const kept = asked === null ? tries.items[n].failed?.pics ?? [] : null;
      if (lacks.length) return { no: "pictures" };
      return below(text, (t) => withFailed(t, n, { day: dayOf(this.now()), said, pics: kept ?? files.map((f) => (f.startsWith(`${home}/`) ? `~${f.slice(home.length)}` : f)) }));
    }, phone);
    if (r.instead) return r.instead;
    if (r.is === "gone" && r.put === undefined) return { is: "gone" };
    const list = (tries) => tryOf(tries, { there: (p) => board.picture(p), sent: board.backOf(ws, card)?.sent });
    if (r.why === "changed") return { is: "changed", try: list(other) };
    if (r.why === "none") throw no("failed", "no such step");
    if (r.is === "no") return { is: "no", why: r.why, ...(r.why === "pictures" && { pics: lacks }) };
    const now = triesOf(card, r.text ?? r.put);
    if (r.is === "in" && r.text !== r.put && !stands(now, triesOf(card, r.put), n)) return { is: "changed", try: list(now) };
    if (bad && pics.length) this.pictures.sent(phone.id, ws, pics); // their 30 days begin
    this.did({ phone: phone.id, name: phone.name, what: "step", how: what, ws, card });
    return r.is === "in" ? { is: "in", try: list(now) } : this.put.told(r);
  }
}
