// A group typed on a phone that only workspaces use which are switched off for phones. On the Mac the workspace joins it,
// in the Mac's spelling, or the Mac would show two groups. A phone can't be told that it was there: it goes on seeing the
// name as it was typed, and the group's own place in the list, which is where the others are, doesn't count for it.
//
//   ~/.herdr/phone/spelled.json   { ws: { typed, real } }
//
// That ends when the workspace's group changes, and when one that's on has the group too without having typed it here:
// then it's a group a phone may see as it is.

import { read, write } from "./book.js";

export class Spelled {
  constructor({ file, log = () => {} }) { Object.assign(this, { file, log, by: null }); }

  notes() {
    if (this.by) return this.by;
    this.by = new Map();
    try {
      const o = JSON.parse(read(this.file)?.toString("utf8") ?? "{}");
      for (const [ws, n] of Object.entries(o)) if (typeof n?.typed === "string" && typeof n.real === "string") this.by.set(ws, { typed: n.typed, real: n.real });
    } catch (e) { this.log("the typed groups can't be read:", e?.code ?? e?.name); }
    return this.by;
  }
  save() { write(this.file, `${JSON.stringify(Object.fromEntries(this.by))}\n`); }

  // The workspace is about to get this group. Before its file is written, so that there's no moment in which a phone sees
  // the other spelling. Throws when it can't be kept: then the group isn't set either.
  note(ws, typed, real) {
    const had = this.notes().get(ws);
    if (had?.typed === typed && had.real === real) return;
    this.by.delete(ws);
    this.by.set(ws, { typed, real });
    try { this.save(); } catch (e) { this.by.delete(ws); throw e; }
  }
  // real -> typed, for the groups of those that are on (their defs, with the groups as the files have them).
  names(on) {
    const by = this.notes(), names = new Map();
    let gone = false;
    for (const [ws, { real }] of [...by]) {
      const d = on.find((x) => x.id === ws);
      if (!d || d.error) continue; // off, or its file has a mistake just now: nothing to say about its group
      if (d.group !== real || on.some((x) => x.group === real && by.get(x.id)?.real !== real)) { by.delete(ws); gone = true; }
    }
    if (gone) try { this.save(); } catch (e) { this.log("the typed groups:", e?.code ?? e?.name); }
    // Two that typed it differently, one of them while the other was off: one name for both, or a phone would see two groups.
    for (const [ws, { typed, real }] of by) if (!names.has(real) && on.some((d) => d.id === ws && d.group === real)) names.set(real, typed);
    return names;
  }
  shown(_ws, group, on) { return this.names(on).get(group) ?? group; }
  // What homes.js listed() works with: the workspaces with their groups as a phone sees them, and the order without the
  // places of those groups.
  list(on, saved) {
    const names = this.names(on);
    if (!names.size) return { defs: on, saved };
    return { defs: on.map((d) => (names.has(d.group) ? { ...d, group: names.get(d.group) } : d)), saved: { ...saved, order: saved.order.filter((e) => typeof e === "string" || !names.has(e.group)) } };
  }
}
