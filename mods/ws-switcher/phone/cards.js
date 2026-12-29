// The cards of the workspaces that are on, as the board reads them (boardplan.js cardFromText), kept until their files change.
// For the board on a phone (board.js) and for how many wait in Needs you (needs.js).
//
// Whether a file may be read is asked each time, by where it really lies, of needs.js may() alone. Each workspace has its own
// here: two may have a card of the same name.

import fs from "node:fs";
import crypto from "node:crypto";
import { cardFromText, split } from "../boardplan.js";
import { cardHead, headField, reviewItem, wholeTryOf } from "../inboxfacts.js";
import { trySum } from "./boardrows.js";

const AGAIN = 60000;             // a folder is listed again this often, whatever the watch said
const LONGEST = 8 * 1024 * 1024; // a longer file is no card
export const TEXT = 128 * 1024;  // of a card's text a phone gets at most this many bytes

const AROUND = 2;                // a card's text has a line break before and after it (cardfields.js withFields): they don't count, so what a phone could save it can change
// A card's file as it's kept: { name (without .md), dot (its name begins with one: no card of the board), card (cardFromText), waits
// (its status as Needs you reads it), row (its row in Needs you, for whatever status it has; needs.js gives it a workspace), tries (wholeTryOf), text (below the front matter, LF), size (that text's bytes), whole, sum
// (of the file), utf8 }.
export function entryOf(name, file, bytes) {
  const raw = bytes.toString("utf8"), all = split(raw).body.replace(/\r\n/g, "\n"), size = Buffer.byteLength(all), whole = size <= TEXT + AROUND;
  const text = !whole ? new TextDecoder("utf-8", { ignoreBOM: true }).decode(Buffer.from(all).subarray(0, TEXT), { stream: true }) : all; // no half a sign at the end
  const waits = String(headField(cardHead(raw).head, "status") ?? "").toLowerCase();
  return {
    name: name.slice(0, -3), dot: name.startsWith("."), card: cardFromText(raw, name, file), waits, row: waits ? reviewItem("", name, file, raw, waits) : null,
    tries: whole ? wholeTryOf(all) : cutTry(wholeTryOf(all)), text, size, whole, sum: crypto.createHash("sha256").update(bytes).digest("hex"), utf8: Buffer.from(raw).equals(bytes),
  };
}

// Of a text that's too long for one answer, what stands around its steps isn't sent whole either. Its sum is of all of it.
function cutTry(t) {
  let left = TEXT / 4; // signs, of up to 4 bytes each
  const some = (s) => { const r = s === null || !left ? null : s.slice(0, left).toWellFormed(); left -= r?.length ?? 0; return r; };
  return { ...t, sum: trySum(t), items: t.items.map((x) => ({ ...x, before: some(x.before), more: some(x.more) })), after: some(t.after) };
}

export class Cards {
  // may(at, ws, now): needs.js's. watched(): whether it's heard when a folder changes. folder and entry(name, file, bytes, stat):
  // the notes are kept the same way (noteread.js).
  constructor({ may, watched = () => false, folder = "tasks", entry = entryOf }) { Object.assign(this, { may, watched, folder, entry, by: new Map() }); }
  forget() { this.by.clear(); }
  only(ids) { for (const id of this.by.keys()) if (!ids.includes(id)) this.by.delete(id); }
  // Something in that workspace's folder changed: it's listed again. What was read of a file stays while that one is the same.
  touch(ws) { const k = this.by.get(ws); if (k) k.at = null; }

  // Every file that counts as a card, in the folder's order, dotted ones too: how many wait on the Mac counts those.
  read(ws, now) {
    let k = this.by.get(ws.id);
    if (!k) this.by.set(ws.id, k = { at: null, names: [], files: new Map() });
    const dir = `${ws.dir}/${this.folder}`;
    if (k.at === null || !this.watched() || Math.abs(Date.now() - k.at) >= AGAIN) {
      let names = [];
      try { names = fs.readdirSync(dir).filter((n) => n.endsWith(".md")); } catch {}
      this.listed(k, names, (n) => this.one(ws, now, k, n, `${dir}/${n}`));
      k.names = names;
      k.at = Date.now();
      const there = new Set(k.names);
      for (const n of k.files.keys()) if (!there.has(n)) k.files.delete(n);
    }
    return k.names.map((n) => this.one(ws, now, k, n, `${dir}/${n}`)).filter(Boolean);
  }
  // Before a new list takes the last one's place, with the files as they were read under that one. read(name): one as it is now.
  listed(_k, _names, _read) {}
  // Those of the board.
  of(ws, now) { return this.read(ws, now).filter((e) => !e.dot); }
  // One by its name, out of the folder's own list. A name is never made into a path.
  named(ws, now, name) { return this.of(ws, now).find((e) => e.name === name) ?? null; }

  one(ws, now, k, name, file) {
    let fd = null;
    try {
      const at = fs.realpathSync.native(file);
      if (!this.may(at, ws, now)) { k.files.delete(name); return null; }
      const had = k.files.get(name), stamp = (s) => `${at}\n${s.ino} ${s.mtimeNs} ${s.size}`, s = fs.statSync(at, { bigint: true });
      if (had?.stamp === stamp(s)) return had.entry;
      // Not through a link that's put there now, and a pipe doesn't make this wait.
      fd = fs.openSync(at, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      const is = fs.fstatSync(fd, { bigint: true }), entry = is.isFile() && is.size <= LONGEST ? this.entry(name, file, fs.readFileSync(fd), is) : null;
      k.files.set(name, { stamp: stamp(is), entry });
      return entry;
    } catch { k.files.delete(name); return null; } finally { if (fd !== null) fs.closeSync(fd); }
  }
}
