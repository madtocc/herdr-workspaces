// alerts.json in ~/.herdr/phone: whether alerts are on, each phone's address, key and switches, and what has rung. Only the
// worker writes it. No name and no word of anything that waits stands in it, but each phone's key does: only for this account,
// and no error says what was in it.
//
//   { v: 1, on, worked, step1?, done?, again?, phones: { id: Phone }, marks: { k: Mark }, broken? }   Phone and Mark: alertfacts.js
//   step1, done, again: how far somebody is with setting alerts up (alertsetup.js)
//
// A file that can't be read doesn't mean "off": somebody had alerts on, and they'd stay away without a word. It's put aside as
// alerts.json.broken, and `broken` stands here until alerts are switched on again. The phones then need a new key each.
import fs from "node:fs";
import { read, write } from "./book.js";

const isMap = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const empty = () => ({ v: 1, on: false, worked: false, phones: {}, marks: {} });

function parse(text) {
  let s = null;
  try { s = JSON.parse(text); } catch { return null; } // its error would quote the file
  const whole = isMap(s) && s.v === 1 && typeof s.on === "boolean" && isMap(s.phones) && isMap(s.marks)
    && [...Object.values(s.phones), ...Object.values(s.marks)].every(isMap);
  return whole ? s : null;
}

export class AlertBook {
  #file; #state = null; #text = null;
  constructor(file) { this.#file = file; }

  get() {
    if (this.#state) return this.#state;
    let bytes = null, there = true;
    try { bytes = read(this.#file); there = bytes !== null; } catch (e) {
      if (e.code === "EMFILE" || e.code === "ENFILE") throw e; // too many files are open: nothing is wrong with this one
    }
    if (!there) return (this.#state = empty());
    const text = bytes === null ? null : bytes.toString("utf8"), state = text === null ? null : parse(text);
    if (state) { this.#text = text; return (this.#state = state); }
    const aside = `${this.#file}.broken`;
    fs.renameSync(this.#file, aside);
    try { fs.chmodSync(aside, 0o600); } catch {}
    this.put({ ...empty(), broken: true });
    return this.#state;
  }

  // The whole of it. Nothing is written when nothing changed.
  put(state) {
    const { broken, ...rest } = state, next = broken && !state.on ? state : rest;
    const text = `${JSON.stringify(next)}\n`;
    if (text !== this.#text) write(this.#file, text);
    this.#text = text; this.#state = next;
  }
}
