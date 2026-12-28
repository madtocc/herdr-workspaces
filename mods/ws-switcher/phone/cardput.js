// The one way a phone changes a card's file: through put.js, so whole or not at all, and into the card as it is at that moment.
// Which file it is says the folder's own list (cards.js), never a path made of what a phone sent.

import fs from "node:fs";
import { no } from "./homes.js";
import { put, settled, hold, lockOf } from "./put.js";

const AFTER = 20; // ms after a write until it's looked at once more
const WAITS = 50; // how often a card's lock is asked for, 20 ms apart
class Gone extends Error {}
const isThere = (file) => { try { fs.lstatSync(file); return true; } catch (e) { return e.code !== "ENOENT"; } };

export class CardPut {
  // refuses(phone id): why it may not come in, or null.
  constructor({ reads, refuses }) { Object.assign(this, { reads, refuses }); }

  // ws, name: the workspace's id and the card's name. change(text): the whole file as it is now, to the new one, or { no: why }. It's asked
  // again when somebody else wrote in between. Answers { is: "in", text, put, file } or put()'s { is: "no", why }, { is: "gone" }: no such card any more,
  // or { instead }: what stands for this board (switched off, or its settings can't be read). Throws not_there for a workspace
  // that's off and a phone that was removed, also when that happened right before the write: then nothing was written.
  // When it happened right after, it's written and may not be shown: { is: "not_there", put }, and { is: "gone", put } when the card went by
  // then. Whoever asked writes that down for Settings first, and then says not_there: the phone hears that nobody can tell (told()).
  //
  // herdr-ws-spec and this take one lock for a card (locked()), so what agents write into its slices is never lost. Herdr's own
  // window, an editor and the background runner take none: one that compared the card a moment before may put its own in place
  // after (that moment is 0.5 ms as a rule, 4 ms for one in twenty, 10 ms at most: put.js). So the file is read once more, and `text` is what stands there then; `put` is what was written. Whoever
  // says that something is on the card looks for it in `text`.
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
      said = await this.locked(file, () => put(file, (text) => (text === null ? { no: "gone" } : change(text)), { last }));
      if (said.is === "in") {
        const put = said.text;
        await new Promise((r) => setTimeout(r, AFTER));
        cards.touch(ws);
        try {
          last(); // it may be a link by now
          const now = await settled(file);
          said = now.bytes === null ? { is: "gone", put } : { is: "in", text: now.text ?? now.bytes.toString("utf8"), put, file };
        } catch { said = { is: isThere(file) ? "not_there" : "gone", put }; }
        return said;
      }
    }
    catch (x) { if (x instanceof Gone) return { is: "gone" }; throw x; }
    cards.touch(ws);
    if (said.is === "no" && said.why === "gone") return { is: "gone" };
    return said.is === "no" && said.why === "unsafe" ? { is: "no", why: "write" } : said;
  }

  // The same for what the Mac owes a card (owes.js), which no phone sees: it goes by the workspaces there are, also one that's off for phones.
  // change(text, workspace). Answers { is: "in", text }, { is: "gone" }, or { is: "no", why }.
  async owed(ws, name, change) {
    const { gate, homes } = this.reads, dir = `${homes.root}/${ws}`, def = gate.look().all.find((d) => d.id === ws && !d.gone);
    if (!def) return isThere(dir) ? { is: "no", why: "busy" } : { is: "gone" };
    if (def.error) return { is: "no", why: "busy" };
    let names;
    try { names = fs.readdirSync(`${dir}/tasks`); } catch (e) { return e.code === "ENOENT" ? { is: "gone" } : { is: "no", why: "write" }; }
    const file = names.includes(`${name}.md`) ? `${dir}/tasks/${name}.md` : null;
    if (!file) return { is: "gone" };
    const said = await this.locked(file, () => put(file, (text) => (text === null ? { no: "gone" } : change(text, def))));
    this.reads.cards.touch(ws);
    if (said.is !== "in") return said.why === "gone" ? { is: "gone" } : said;
    await new Promise((r) => setTimeout(r, AFTER));
    const now = await settled(file);
    return now.bytes === null ? { is: "gone" } : { is: "in", text: now.text ?? now.bytes.toString("utf8") };
  }

  // What a phone hears of a card that it changed and that can't be shown now: gone, if its file is, else not_there. That says only that
  // nobody can tell.
  told({ is }, file = null) {
    if (is === "gone" && !(file && isThere(file))) return { is };
    throw no("not_there");
  }

  // fn with that card's lock, `.<card>.md.lock` beside its real file: bin/herdr-ws-spec withCard() takes the same one. Each card has its own,
  // and not the one of the folder (.spec-cards.lock): that is held for seconds, while a command asks for terminals, and by
  // commands that write a card in the middle of it. Whoever has a card's lock waits for no other. After a second with somebody
  // else at it, or where none can be made, it goes on without: put() compares in any case.
  async locked(file, fn) {
    let at = null;
    try { at = fs.realpathSync.native(file); } catch {}
    const held = at === null ? null : await hold(lockOf(at), { waits: WAITS });
    try { return await fn(); } finally { held?.free?.(); }
  }
}
