// Whose each space of Herdr was when it was last seen: Map space id -> workspace id, kept in ~/.herdr/phone/spaces.json, because a
// window gives away the spaces of a workspace whose file is gone, and after a restart nothing else would say whose they were.
// Written only when one is another's. A file that's cut off or no JSON says nothing. One that can't be read now (too many files
// are open, say) is tried again: until then nobody knows, and nothing is written over it.

import fs from "node:fs";
import { write } from "./book.js";

export class Spaces {
  constructor(file, log = () => {}) { Object.assign(this, { file, log, by: null, text: null, why: null }); }
  known() {
    if (this.by) return this.by;
    let text = "";
    try { text = fs.readFileSync(this.file, "utf8"); } catch (e) { if (e.code !== "ENOENT") { this.tell(e); return null; } }
    let o = null;
    try { o = JSON.parse(text); } catch {}
    this.text = text;
    return (this.by = new Map(Object.entries(o && typeof o === "object" ? o : {}).filter(([, ws]) => typeof ws === "string" && ws)));
  }
  // undefined: that can't be read now.
  get(id) { const by = this.known(); return by ? by.get(id) ?? null : undefined; }
  // ids: the spaces there are. whose(id): its workspace now, null: it's in none, undefined: that isn't known.
  note(ids, whose) {
    const by = this.known();
    if (!by) return;
    const there = new Set(ids);
    for (const id of by.keys()) if (!there.has(id)) by.delete(id);
    for (const id of there) { const ws = whose(id); if (ws) by.set(id, ws); else if (ws === null) by.delete(id); }
    const text = `${JSON.stringify(Object.fromEntries([...by].sort(([a], [b]) => (a < b ? -1 : 1))))}\n`;
    if (text === this.text) return;
    try { write(this.file, text); this.text = text; this.why = null; } catch (e) { this.tell(e); }
  }
  tell(e) { if (this.why !== e.code) this.log("whose the spaces were (spaces.json):", String(e.code)); this.why = e.code; }
}
