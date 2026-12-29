// What a card's column, folder and agent may be, for a phone: the choices of the board's own dialog, by its own rules and in its
// order (`card_picks`). What a phone sends back is looked up here and never made a path of.

import { boardOf, folderChoices } from "../boardplan.js";
import { agentChips } from "../startfacts.js";
import { columnLabel } from "../slicefacts.js";
import { numberOf } from "./boardrows.js";
import { short } from "./homes.js";
import { Look } from "./starts.js";

const PRIORITIES = ["high", "medium", "low"];

export class Picks {
  constructor({ reads, starts }) {
    Object.assign(this, { reads, starts });
    reads.gate.add("card_picks", "one", (_p, _a, _l, [ws]) => this.answer(ws.id));
  }
  async answer(id) {
    const r = await this.reads.board.one(id);
    if (r.instead) return r.instead;
    const { first, columns, folders, runs } = await this.of(r.ws), said = { first, columns, folders, runs };
    return { n: numberOf(said), ...said };
  }
  // They're all read now. has(field, value, own): whether a card may have that col, priority, folder or runs, null for none. own:
  // what it has already, which may stay. It waits for nothing, so it can be asked in the middle of a write.
  async of(ws) {
    const b = boardOf(ws), columns = [...new Set(b.columns)].map((col) => ({ col, name: columnLabel(col) }));
    const folders = [{ folder: null, name: short(ws.name, 80) }], runs = [{ runs: null, name: short(b.agent, 80) }];
    for (const f of folderChoices({ root: ws.root, folders: ws.listed, children: this.reads.homes.about(ws).children })) {
      const folder = this.written(ws, f);
      if (folder && !folders.some((x) => x.folder === folder)) folders.push({ folder, name: short(f.split("/").at(-1), 120) });
    }
    const look = new Look(), presets = await this.starts.presets(ws, look);
    let agents = [];
    try { agents = await this.starts.agents(this.starts.window(), look); } catch (e) { if (e?.word === "busy") throw e; } // without the New menu mod there are only presets
    for (const [name, label] of agentChips(presets, agents)) if (name) runs.push({ runs: name, name: label });
    const all = { col: columns, folder: folders, runs };
    return { first: b.columns[0], columns, folders, runs, has: (field, value, own) => value === (own ?? undefined) || (field === "priority" ? value === null || PRIORITIES.includes(value) : all[field].some((x) => x[field] === value)) };
  }
  // A folder as the dialog writes it on a card: by its place in the workspace's own, else from ~. "": that one itself.
  written(ws, f) {
    const { home } = this.reads.homes;
    return f === ws.root ? "" : f.startsWith(`${ws.root}/`) ? f.slice(ws.root.length + 1) : f === home ? "~" : f.startsWith(`${home}/`) ? `~${f.slice(home.length)}` : f;
  }
}
