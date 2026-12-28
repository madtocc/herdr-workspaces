// The one way a phone changes a card's file: through put.js, so whole or not at all, and into the card as it is at that moment.
// Which file it is says the folder's own list (cards.js), never a path made of what a phone sent.

import fs from "node:fs";
import { no } from "./homes.js";
import { put, settled } from "./put.js";

const AFTER = 20; // ms after a write until it's looked at once more
class Gone extends Error {}

export class CardPut {
  // refuses(phone id): why it may not come in, or null.
  constructor({ reads, refuses }) { Object.assign(this, { reads, refuses }); }

  // ws, name: the workspace's id and the card's name. change(text): the whole file as it is now, to the new one, or { no: why }. It's asked
  // again when somebody else wrote in between. Answers { is: "in", text, put } or put()'s { is: "no", why }, { is: "gone" }: no such card any more,
  // or { instead }: what stands for this board (switched off, or its settings can't be read). Throws not_there for a workspace
  // that's off and a phone that was removed, also when that happened right before the write: then nothing was written.
  //
  // Nobody takes a lock for a card, so another program that compared it a moment before may put its own in place a millisecond
  // after. So the file is read once more, and `text` is what stands there then; `put` is what was written. Whoever says that
  // something is on the card looks for it in `text`.
  async edit(ws, name, change, phone) {
    const { board, cards, gate, needs } = this.reads;
    cards.touch(ws); // the folder as it is now, not as of when it was last heard of
    const r = await board.one(ws);
    if (r.instead) return { instead: r.instead };
    const e = cards.named(r.ws, r.now, name), file = e?.card.file;
    if (!e) return { is: "gone" };
    const last = () => {
      const now = gate.look(), def = now.on.find((d) => d.id === ws);
      if (!def || this.refuses(phone.id) !== null) throw no("not_there");
      let at = null;
      try { at = fs.realpathSync.native(file); } catch {}
      if (at === null || !needs.may(at, def, now)) throw new Gone();
    };
    let said;
    try {
      said = await put(file, (text) => (text === null ? { no: "gone" } : change(text)), { last });
      if (said.is === "in") {
        await new Promise((r) => setTimeout(r, AFTER));
        last(); // it may be a link by now
        let now;
        try { now = await settled(file); } catch { return { is: "no", why: "write" }; }
        if (now.bytes === null) throw new Gone();
        said = { is: "in", text: now.text ?? now.bytes.toString("utf8"), put: said.text };
      }
    }
    catch (x) { if (x instanceof Gone) return { is: "gone" }; throw x; }
    cards.touch(ws);
    if (said.is === "no" && said.why === "gone") return { is: "gone" };
    return said.is === "no" && said.why === "unsafe" ? { is: "no", why: "write" } : said;
  }
}
