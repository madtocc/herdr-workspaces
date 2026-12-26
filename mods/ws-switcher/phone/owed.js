// What the ledger (~/.herdr/resume/origins) hasn't got yet, kept in ~/.herdr/phone/owed.json: a restart forgets none of it, and the
// ledger gets no line sooner, or more often, than it would (holds.js).
//
//   { v: 1, begun: [[line, made, at]], lines: [line], waits: [{ id, made, chain, was, guess }] }
//
// begun: who started a session, until the launcher's line says it or this one is written: its line, when the starter's terminal was
// made, and when it was seen. lines: those that couldn't be written, or whose workspace isn't known. waits: the sessions of these
// last ones, with what will say where each was (sessions.js seat()).
// The file is there only while something is owed. One that's cut off or no JSON says nothing. One that can't be read now (too many
// files are open, say) is tried again: until then nobody knows, and nothing is written over it.

import fs from "node:fs";
import path from "node:path";
import { write } from "./book.js";

const list = (v, fits) => (Array.isArray(v) ? v.filter(fits) : []);
const isLine = (l) => typeof l === "string" && l.split("\t").length === 9 && !/[\r\n]/.test(l);

export class Owed {
  constructor(file, log = () => {}) { Object.assign(this, { file, log, text: null, why: null }); }
  // What was owed when this program began, or null: that can't be read now.
  read() {
    let text = "", o = null;
    try { text = fs.readFileSync(this.file, "utf8"); } catch (e) { if (e.code !== "ENOENT") { this.tell(e); return null; } }
    try { o = JSON.parse(text); } catch {}
    this.text = text;
    return {
      begun: list(o?.begun, (b) => Array.isArray(b) && isLine(b[0]) && Number.isFinite(b[2])), lines: list(o?.lines, isLine),
      waits: list(o?.waits, (w) => typeof w?.id === "string" && Number.isFinite(w.made) && Array.isArray(w.chain) && w.chain.every((t) => typeof t?.id === "string" && t.labels && typeof t.labels === "object")),
    };
  }
  // Written only when it's something else than the file says.
  keep({ begun, lines, waits }) {
    const text = begun.length || lines.length || waits.length ? `${JSON.stringify({ v: 1, begun, lines, waits })}\n` : "";
    if (this.text === null || text === this.text) return;
    try { if (text) { fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 }); write(this.file, text); } else fs.rmSync(this.file, { force: true }); this.text = text; this.why = null; } catch (e) { this.tell(e); }
  }
  tell(e) { if (this.why !== e.code) this.log("what the ledger hasn't got yet (owed.json):", String(e.code)); this.why = e.code; }
}
