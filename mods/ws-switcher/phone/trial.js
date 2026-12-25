// Tries a new version of Herdr's engine out, because it updates itself: whether typing still changes no size. On a terminal
// of its own (`cat`, in /) in the engine that runs, gone again within a second. When typing moves the size, nothing more
// is typed or fitted from a phone until an update of Workspaces, and Settings, Phone says so.

import crypto from "node:crypto";
import { Wire } from "./wire.js";
import { read, write } from "./book.js";

const LABEL = "ws.phone.trial"; // finds what was left over; the name is another one each time, because a name can be taken
const AGAIN = 5000;                       // a try that couldn't be finished is made again after this
const PANE = [101, 31], DRAGGED = [91, 29];
const same = (a, b) => a[0] === b[0] && a[1] === b[1];

export class Trial {
  // file: engine.json, the version that passed last. left(): the addresses of our terminals the engine still has.
  constructor({ socket, file, left = () => [], log = () => {} }) {
    Object.assign(this, { socket, file, left, log, version: null, is: { ok: true, why: null }, running: null, at: 0 });
  }
  // What typing stands at: { ok, why }. "trying": not known yet.
  typing() { return this.is; }

  // Before a session is opened on an engine of this version. Tried once for each version.
  async ready(version) {
    if (this.version === version && this.is.why !== "trying") return;
    if (this.version === null) { try { if (JSON.parse(read(this.file)?.toString() ?? "null")?.passed === version) { this.version = version; return; } } catch {} }
    if (this.is.why === "trying" && this.version === version && Date.now() - this.at < AGAIN) return;
    this.running ??= this.run(version).finally(() => { this.running = null; });
    await this.running;
  }
  // Each second while a session is open: a try that couldn't be finished.
  look() { if (this.is.why === "trying" && !this.running) this.ready(this.version).catch(() => {}); }

  async run(version) {
    this.version = version;
    this.is = { ok: false, why: "trying" };
    let r = null;
    try { r = await this.measure(); } catch (e) { this.log("trying the engine out didn't work:", e?.kind ?? e?.code ?? "?"); }
    this.at = Date.now();
    if (!r) return;
    this.is = r.typing ? { ok: true, why: null } : { ok: false, why: "engine" };
    if (!r.typing) return this.log(`Herdr's engine ${version}: typing from a phone changes a session's size, so it's off`);
    if (!r.window) this.log(`Herdr's engine ${version}: after a key from a phone, a pane that's dragged keeps its size until it's clicked`);
    try { write(this.file, `${JSON.stringify({ passed: version })}\n`); } catch (e) { this.log("engine.json:", e?.code ?? "can't be written"); }
  }
  // Only a finished one can be removed.
  async clear(w, terminal) {
    await w.call("terminal.kill", { terminal }, () => null).catch(() => {});
    for (let i = 0; i < 20; i++) {
      try { return await w.call("terminal.rm", { terminal }, () => null); }
      catch (e) { if (e?.kind === "not_found" || w.over) return; await new Promise((r) => setTimeout(r, 50)); }
    }
    this.log("a terminal of ours is still there:", terminal);
  }
  // { typing: a key leaves the size alone, window: the pane's next size still counts }.
  async measure() {
    const w = await new Wire(this.socket() ?? "").connect();
    let t = null;
    try {
      for (const old of this.left()) await this.clear(w, old);
      t = await w.call("terminal.run", { argv: ["/bin/cat"], cwd: "/", rm: true, name: `phone-check-${crypto.randomBytes(4).toString("hex")}`, labels: { [LABEL]: "1" } }, (r) => r.address ?? r.terminal?.address);
      const pane = await w.attach({ terminal: t, cols: PANE[0], rows: PANE[1] }, {}), phone = await w.still(t);
      let r = null;
      // Herdr's own window may take the size of a new terminal in the same moment, so one bad round says nothing yet.
      for (let i = 0; i < 3 && !r?.typing; i++) {
        if (i) await new Promise((r) => setTimeout(r, 150));
        pane.resize(...PANE);
        const before = (await w.get(t)).size;
        phone.write(Buffer.from("x"));
        const typed = (await w.get(t)).size;
        pane.resize(...DRAGGED);
        const dragged = (await w.get(t)).size;
        if (same(before, PANE)) r = { typing: same(typed, PANE), window: same(dragged, DRAGGED) };
      }
      return r; // null: none of it says anything
    } finally {
      if (t) await this.clear(w, t);
      w.close();
    }
  }
}
export const isTrial = (t) => t.labels?.[LABEL] === "1";
