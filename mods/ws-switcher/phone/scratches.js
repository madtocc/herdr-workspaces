// Something started in Scratch from a phone: a new folder in ~/.herdr/scratch and a new space over it, with a shell or an agent in it.
//
// No place a phone can name leads into ~/.herdr (fence.js), so this makes the path itself, from this Mac's clock and the cleaned name, by the
// window's own rule (scratchfacts.js). What the page shows, and what's signed, is ~/.herdr/scratch, by the workspace's name; the made folder's
// has what was typed in it, so it's in no list and no log.
//
// The folder is one step of the start: noted, then made. undo() takes it back by that note alone, and only an empty one that nobody is in: with
// rmdir, never with anything that could take a file along. What an agent left in it stays, and the window tidies it like any other.

import fs from "node:fs";
import crypto from "node:crypto";
import { Look } from "./starts.js";
import { short } from "./homes.js";
import { placeKey } from "./fence.js";
import { cleaned } from "./namefacts.js";
import { startOf } from "../phonestartfacts.js";
import { scratchRoot, folderName, spaceName } from "./scratchfacts.js";

const MOST = 9; // folders of one name in one minute, as in the window
// Says nothing of the name, and is another one in each start.
const printOf = (act, name) => crypto.createHash("sha256").update(`${act}\0${name}`).digest("hex").slice(0, 32);
const word = (v) => (v === "-" ? null : v);

export class Scratches {
  constructor({ reads, starts, start, home, log = () => {} }) { Object.assign(this, { reads, starts, start, log, root: scratchRoot(home) }); }

  // The one place there is in Scratch: { key, name, at }, at: where the folder really is or would be. Null: this workspace isn't in there, or it
  // leads into another one's.
  async place(def) {
    if (!def.scratch || def.error) return null;
    const { homes, gate } = this.reads, [at, own] = [await homes.real(this.root), await homes.real(def.root)];
    // It isn't there before the first one in Scratch, and a folder that isn't there counts as an off workspace's until the lists of worktrees were read.
    if (at) await homes.strays?.see([at]);
    return at && at === own && homes.owner(at, gate.look().all)?.id === def.id ? { key: placeKey(def.id, this.root), name: short(def.name, 80) || def.id, at } : null;
  }

  // What the page shows, as starts.js list() has it for the others.
  async list(def, want, phone) {
    const { gate, settings } = this.reads, { reading } = await this.starts.folders(def), place = reading ? null : await this.place(def);
    const it = place && (want === undefined || want === null || want === place.key) ? place : null;
    let who = [], late = false;
    if (it || reading) try { who = (await this.starts.all(def, it?.at ?? null)).map((x) => x.row); } catch (e) { if (e?.word !== "busy") throw e; late = true; }
    const before = this.starts.last(phone, def.id);
    return {
      state: reading || late ? "reading" : !it ? "no-folder" : gate.running() ? "ready" : "not-running", place: late ? null : it?.key ?? null, who,
      places: { root: place && { place: place.key, name: place.name }, projects: [] }, last: who.some((r) => r.who === before) ? { who: before } : null, face: settings.face(phone) !== false,
    };
  }

  // --- the start ---

  // made: the folder, once it's there. Its place has the workspace's name then too. shell: making.js's row of one.
  async find(def, p, { made, shell }) {
    const { reading } = await this.starts.folders(def), place = await this.place(def);
    if (!place || place.key !== p.place) return { why: reading ? "busy" : "place" };
    if (made === null) try { fs.mkdirSync(place.at); } catch (e) { if (e.code !== "EEXIST") throw e; }
    const its = { place: { ...place, at: made ?? place.at } };
    if (p.who === "shell") return { ...its, row: shell, launch: () => ({ argv: null }) };
    const look = new Look(), it = (await this.starts.all(def, its.place.at, look)).find((x) => x.row.who === p.who);
    return it ? { ...its, ...this.starts.begins(it, { model: word(p.model), effort: word(p.effort) }, look) } : { why: "who" };
  }
  prepare(run, f) {
    if (run.folder) return null;
    const name = run.name, now = new Date(this.start.now());
    for (let n = 1; n <= MOST; n++) {
      const its = folderName({ name, now, n }), at = `${f.place.at}/${its}`;
      // Somebody's, so it's never noted as this start's. Nor is one that another start noted and may not have made: taking that back would take this.
      if (fs.lstatSync(at, { throwIfNoEntry: false }) || this.noted(its)) continue;
      this.start.step(run, f, "folder", { print: printOf(run.x.act, its) });
      try { fs.mkdirSync(at); } catch (e) { if (e.code !== "EEXIST") throw e; this.start.step(run, f, "folder", {}); continue; }
      run.folder = { now, n };
      return { made: at };
    }
    return { is: "no", why: "busy" };
  }
  noted(name) { return [...this.start.presses.known()?.values() ?? []].some((x) => x.state === "begun" && x.note?.print === printOf(x.act, name)); }
  // What the space is called, as its label carries it: the window cuts a long name in the middle of a sign.
  called(run) { return cleaned(spaceName({ name: run.name, ...run.folder })); }

  // Answers { left: true } for one that stays: somebody is in it, or something.
  async undo(x) {
    const print = x.note?.print;
    if (!print) return {};
    let names, root;
    try { root = fs.realpathSync(this.root); names = fs.readdirSync(root); } catch (e) { if (e.code === "ENOENT") return {}; throw e; }
    const its = names.find((n) => printOf(x.act, n) === print), at = `${root}/${its}`;
    if (!its) return {};
    const real = await this.stood(x);
    // From here on nothing waits, so nobody comes in between.
    const s = fs.lstatSync(at, { throwIfNoEntry: false });
    if (!s) return {};
    if (!s.isDirectory() || real.some((p) => p === at || p.startsWith(`${at}/`))) return { left: true };
    try { fs.rmdirSync(at); return {}; } catch (e) {
      if (e.code === "ENOENT") return {};
      if (e.code !== "ENOTEMPTY") this.log("a scratch folder that nothing came of:", e.code ?? e.name);
      return { left: true };
    }
  }
  // Where the engine's terminals stand and began, by their real paths, but for that start's own: a no comes only once that one is gone.
  async stood(x) {
    const real = new Map(), { engine, homes } = this.reads;
    for (;;) {
      if (engine.state !== "running") throw Object.assign(new Error("the engine's list isn't known"), { away: true });
      const all = [...engine.terminals.values()].filter((t) => { const s = startOf(t.labels); return t.live && !t.id.includes("/") && !(s?.act === x.act && s.phone === x.phone); }).flatMap((t) => [t.folder, t.began]).filter(Boolean);
      const news = [...new Set(all)].filter((p) => !real.has(p));
      if (!news.length) return all.map((p) => real.get(p));
      for (const p of news) real.set(p, (await homes.real(p)) ?? p);
    }
  }
}
