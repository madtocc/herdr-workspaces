// What a long step still owes the board once it ended: a merge moves its card, a pull request that was opened gets its line on it. The job itself
// (longjob.js) can't write a card, so its end.json says `card: "owed"`, and the worker writes it, right then or at its next start.
//
//   settle(end, { ws, dir }, { change, says, all })  → end.json as it is by then
//     change(text, def, name, end)  one card's whole text to the new one. null: not its card. The same text: its card, and nothing to write.
//                        { text, held }: its card, and `held` (words, a list) says what of it stays as it is. Asked twice, so it only reckons.
//     says(text, name)   what the phone hears of a card that was its: { id, title, … }, or null. Of the workspace of the press alone
//     all                goes over every workspace that's on, and not only over that of the press
//
// From then on end.json has card: "moved", "held" (what's its stays as it is) or "none", with cards: [says()] and held: [{ id, title, held }], and no
// `facts` any more: what the job wrote down for change() (longs.js keeps those two from the phone). A card that can't be written now, or
// a workspace that's off: it stays owed. So `ended` and `tells` of a kind both wait for this, and the answer has its cards.

import fs from "node:fs";
import { cardFromText } from "../boardplan.js";
import { readJson, writeJson } from "./longjob.js";

export class CardOwed {
  // put: cardput.js.
  constructor({ reads, put, log = () => {} }) { Object.assign(this, { reads, put, log, going: new Map() }); }

  // One at a time for each folder: whoever asks meanwhile waits for the same.
  settle(_end, { ws, dir }, how) {
    const had = this.going.get(dir);
    if (had) return had;
    const p = this.now(ws, dir, how).catch((e) => { this.log("what a card is owed:", String(e?.code ?? e?.message ?? e)); return readJson(`${dir}/end.json`); }).finally(() => this.going.delete(dir));
    this.going.set(dir, p);
    return p;
  }
  async now(ws, dir, { change, says, all = false }) {
    const end = readJson(`${dir}/end.json`);
    if (end?.card !== "owed") return end;
    const { gate, homes, cards, board } = this.reads;
    await homes.settle(() => gate.look().all); // before that no file counts as a workspace's own
    const now = gate.look(), cardsOf = [], held = [];
    let some = 0, left = !now.on.some((d) => d.id === ws);
    // With the board switched off no card moves by itself, as on the Mac.
    for (const def of board.on() ? now.on.filter((d) => all || d.id === ws) : []) {
      cards.touch(def.id);
      for (const { name, card } of cards.of(def, now)) {
        const ask = (text) => { const r = change(text, def, name, end); return r === null || typeof r === "string" ? { text: r } : r; };
        let text, its = null;
        try { text = fs.readFileSync(card.file, "utf8"); } catch { continue; } // it went by now
        if (ask(text).text === null) continue;
        const r = await this.put.owed(def.id, name, (t) => { its = ask(t); return its.text === null ? { no: "not_its" } : its.text; });
        if (r.is === "gone" || r.why === "not_its") continue;
        if (r.is !== "in") { left = true; this.log("a card that's owed something can't be written:", r.why); continue; }
        some++;
        if (def.id !== ws) continue;
        const { id, title } = cardFromText(r.text, `${name}.md`), said = says(r.text, name);
        if (said) cardsOf.push(said);
        if (its.held) held.push({ id, title, held: its.held });
      }
    }
    if (left) return end;
    const { facts: _facts, ...rest } = end, next = { ...rest, card: !some ? "none" : held.length && !cardsOf.length ? "held" : "moved", cards: cardsOf, ...(held.length && { held }) };
    writeJson(`${dir}/end.json`, next);
    return next;
  }
}
