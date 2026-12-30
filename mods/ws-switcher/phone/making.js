// A terminal in a space that's there, and a new space with a shell or an agent in it, made from a phone.
//
//   make_starts { ws, place? }        what the pages show: what `starts` says of who and where (starts.js), the shell, and the
//                                     workspace's spaces
//   do terminal, do space, do scratch the starts themselves: kinds of start.js, which does each once or not at all
//
// The shell is the engine's own: no command goes with it. It's a label that says so (spacefacts.js), and a new space is only a
// new id in one: Herdr's window makes the space when it's open or opens, and gives it its name.
//
// In the Scratch workspace only `scratch` can be made: a new space over a new folder of its own (scratches.js).

import crypto from "node:crypto";
import { SHELL, SPACE } from "./spacefacts.js";
import { short } from "./homes.js";
import { Scratches } from "./scratches.js";

const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
const TERMINAL = { who: "shell", name: "Terminal", sum: sha("shell"), asks: "-", sign: false };
const ROW = { ...TERMINAL, app: null, model: null, effort: null, models: [], efforts: [], pics: false };
// What a page of a new space showed besides its row, so that nobody makes one elsewhere than they saw.
const seenOf = (def, place) => sha(JSON.stringify([def.name, place.key, place.name]));
const base = (p) => String(p ?? "").split("/").filter(Boolean).pop() ?? "";

export class Making {
  constructor({ reads, starts, start, home, appHome, log = () => {} }) {
    Object.assign(this, { reads, starts, start, home, appHome, log });
    if (!reads.gate.names().includes("starts")) return;
    reads.gate.add("make_starts", "one", (phone, a, line, [def]) => this.answer(phone, def, a, line));
    const look = (seen, p) => this.look(seen, p), scratches = (this.scratches = new Scratches({ reads, starts, start, home, log })), aNew = () => `sp${crypto.randomBytes(16).toString("hex")}`;
    start.more.set("terminal", { look, find: (def, p) => this.terminal(def, p), goes: (_f, run) => ({ labels: this.labels(run, run.p.in, this.asked(run)) }) })
      .set("space", { look, find: (def, p) => this.space(def, p), goes: (_f, run) => ({ labels: this.labels(run, aNew(), run.name) }) })
      .set("scratch", { look, find: async (def, p, _phone, { made }) => this.shown(def, p, await scratches.find(def, p, { made, shell: ROW })), prepare: (run, f) => scratches.prepare(run, f), undo: (x) => scratches.undo(x), goes: (_f, run) => ({ labels: this.labels(run, aNew(), scratches.called(run)) }) });
  }

  // --- what the pages show ---

  async answer(phone, def, { place: want }, line) {
    const { engine, files, gate, sessions } = this.reads, call = "make_starts";
    await Promise.all([engine.known(), sessions.see()]);
    const { state, place, who, places, last, face } = await (def.scratch ? this.scratches : this.starts).list(def, want, phone);
    if (state === "reading") files.hears(line, call, def.id); else gate.unfollow(line, call);
    const at = place && [places.root, ...places.projects].flatMap((p) => (p ? [p, ...(p.trees ?? [])] : [])).find((p) => p.place === place);
    const keys = def.scratch || def.error ? new Map() : await this.keys(def, places);
    const a = { place, who, places, last, face, scratch: def.scratch === true, shell: TERMINAL, spaces: def.scratch || def.error ? [] : this.spaces(def, keys), seen: at ? seenOf(def, { key: at.place, name: at.name }) : null };
    return { state, n: parseInt(sha(JSON.stringify([state, a])).slice(0, 12), 16), ...a };
  }
  // The keys of the spaces' folders by path, only of those that `places` tells of. By real paths, as spaceFor() goes.
  async keys(def, { root, projects }) {
    const told = new Set([root, ...projects].flatMap((p) => (p ? [p, ...(p.trees ?? [])] : [])).filter((p) => p.state !== "gone").map((p) => p.place));
    const its = (await this.starts.folders(def)).places.filter((p) => told.has(p.key));
    const paths = [...new Set(this.reads.sessions.spacesOf(def).map((s) => s.at).filter(Boolean))];
    const keys = new Map();
    for (const at of paths) { // one after another, so that a share that doesn't answer holds no more threads than homes.js lets it
      const real = await this.reads.homes.real(at), key = real && its.find((p) => p.at === real)?.key;
      if (key) keys.set(at, key);
    }
    return keys;
  }
  // The one used last, then the newest first: by the newest session in each. place: its folder's key, when it's one of `places`.
  spaces(def, keys) {
    const { homes, gate, sessions } = this.reads, now = gate.look(), all = sessions.spacesOf(def, now).reverse().sort((a, b) => b.newest - a.newest);
    const used = this.starts.window()["workspaces.last"]?.[def.id], last = all.find((s) => s.id === used) ?? all.find((s) => s.newest > 0);
    return [...all].sort((a, b) => Number(b === last) - Number(a === last)).map((s) => {
      // A folder that isn't this workspace's may be one of a switched-off one, so its name isn't told either.
      const folder = homes.shown(s.at, def, now.all);
      const place = keys.get(s.at);
      return { space: s.id, name: short(s.name || s.asked || (folder && base(s.at)), 80) || "Space", folder, ...(folder && place && { place }), ...(s === last && { last: true }) };
    });
  }

  // --- the starts ---

  // Asked again, at once, right before the engine is: one that was moved or closed meanwhile is found gone.
  has(id, space) { return Boolean(this.its(id, space)); }
  its(id, space) { const { gate, sessions } = this.reads, now = gate.look(), def = now.on.find((d) => d.id === id); return def && sessions.spacesOf(def, now).find((s) => s.id === space); }
  // While only labels name the space, one more session in it carries that name too: the one that has it may end before the window opens.
  asked({ x, p }) { const s = this.its(x.ws, p.in); return s?.name ? null : s?.asked; }
  async terminal(def, p) {
    const f = await this.shell(def, p);
    if (f.why) return f;
    return this.has(def.id, p.in) ? { ...f, still: () => this.has(def.id, p.in) } : { why: "space" };
  }
  async space(def, p) {
    const word = (v) => (v === "-" ? null : v);
    const f = p.who === "shell" || def.scratch ? await this.shell(def, p) : await this.starts.one(def, p.who, p.place, { model: word(p.model), effort: word(p.effort) });
    return this.shown(def, p, f);
  }
  // Only what the page showed.
  shown(def, p, f) { return f.why || seenOf(def, f.place) === p.seen ? f : { why: "changed" }; }
  // The engine's own shell in one of the folders, found as starts.js one() finds it.
  async shell(def, p) {
    const at = def.error || def.scratch ? null : (await this.starts.folders(def)).places.find((x) => x.key === p.place && !x.gone);
    return at ? { row: ROW, place: { key: at.key, at: at.at, name: at.name, ...(at.kind === "root" && { own: true }) }, launch: () => ({ argv: null }) } : { why: "place" };
  }
  // name: what a new space is called, null: after its folder.
  labels(run, space, name = null) {
    return { "herdr.space": space, "herdr.tab": run.tab, "herdr.seen": "0", ...(run.p.who === "shell" && { [SHELL]: "shell" }), ...(name && { [SPACE]: name }) };
  }
  // A shell is up as soon as it's there. Null: it's an agent, or over, and startlook.js says it.
  look({ live }, p) { return p.who === "shell" && live ? { how: "up", seen: null } : null; }
}
