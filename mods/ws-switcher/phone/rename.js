// Rename from a phone. The name goes on the session's labels, where the list reads it at once, also with Herdr's window
// closed; the window puts it on the tab or pane that Rename there would name (main.js), and in the bottom panel the label
// is the name. It counts once or not at all, and it doesn't wait behind what's typed into the session: nothing is typed.

import { no, short } from "./homes.js";
import { Numbers } from "./acts.js";
import { Wire } from "./wire.js";
import { cleaned, goesOf, lengthOf, LONGEST, NAME, AT, IN, OFF, PANEL } from "./namefacts.js";

const HEARD = 1000, LOOK = 20; // ms: how long the list may take to have the label, and between two looks
const ERROR = Symbol("error"); // what the call answers in place of an outcome; the phone's `outcome` hears `never`
const never = (word) => ({ is: "never", [ERROR]: word });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export class Renaming {
  // reads: reads.js. lives: live.js, for the numbers. refuses(phone id). socket(): the engine's.
  constructor({ reads, lives, refuses, socket, log = () => {} }) {
    Object.assign(this, { reads, lives, refuses, socket, log });
    reads.gate.add("rename", "one", (phone, a, line, [ws]) => this.rename(phone, a, ws), null, true);
  }

  async rename(phone, a, ws) {
    if (!Numbers.good(a.n)) throw no("failed", "not a number of ours");
    if (typeof a.session !== "string" || !Number.isInteger(a.made) || typeof a.name !== "string") throw no("failed", "not a rename");
    const said = await this.lives.numbers.take(phone.id, a.n, () => this.give(phone, a, ws.id));
    if (said[ERROR]) throw no(said[ERROR]);
    return said;
  }

  async give(phone, a, ws) {
    const name = cleaned(a.name), engine = this.reads.engine;
    if (lengthOf(name) > LONGEST) return { is: "no", why: "long" };
    const off = { is: "no", why: "engine" };
    if (await engine.known() !== "running") return off;
    await this.reads.sessionsNow();
    let wire = null, sent = false;
    try {
      wire = await new Wire(this.socket() ?? "").connect();
      for (let i = 0; i < 3; i++) {
        const t = await wire.call("terminal.get", { terminal: a.session }, (r) => ({ live: r?.state === "live", made: r?.created_ms, panel: Boolean(r?.labels?.["ws.drawer"]) }));
        // From here until the label is sent nothing waits.
        const now = this.reads.gate.look();
        if (!now.on.some((d) => d.id === ws)) return never("not_there");
        const barred = this.refuses(phone.id);
        if (barred) return never(barred);
        const at = this.reads.gate.sessionAt(a.session, a.made);
        if (at === undefined) { await this.reads.gate.settle(); continue; } // which folders are whose is being read
        if (!t.live || t.made !== a.made || at?.ws !== ws) return { is: "gone" };
        // A name that's taken away is the one the list shows right now. The window goes by that, and until it has, the list.
        let off = null;
        if (!name) {
          this.reads.tellSessions();
          const shown = this.reads.sessions.by.get(ws)?.find((r) => r.id === a.session && r.made === a.made);
          if (!shown) { await wait(LOOK); continue; }
          off = this.takes(shown, t.panel, ws);
          if (off === null) return { is: "in", name: shown.name }; // its title, its program's: nothing to rename
        }
        const labels = { [NAME]: name, [AT]: a.n, ...(t.panel ? { [PANEL]: name, [IN]: a.n } : !name && { [OFF]: off }) };
        const done = wire.call("terminal.label", { terminal: a.session, labels }, () => true);
        sent = true;
        await done;
        return { is: "in", name: await this.called(a, ws, name) };
      }
      return never("busy");
    } catch (e) {
      // The engine went away: whether a label that was sent got there, nobody knows. Its own word is that it did nothing.
      if (["gone", "late"].includes(e?.kind) || !wire) return sent ? { is: "unsure" } : off;
      if (e?.kind === "not_found") return { is: "gone" };
      this.log("a rename:", e?.kind ?? e?.name ?? "?");
      return never("failed");
    } finally {
      wire?.close();
    }
  }

  // What emptying the field takes from this record's session (namefacts.js goesOf()), or null: nothing.
  takes(shown, panel, ws) {
    if (panel) return shown.namedBy === "given" || shown.namedBy === "panel" ? "" : null;
    const seat = this.reads.sessions.paneOf(shown.id, ws);
    // The tab of one that was dragged isn't the one its label names, whose name the list has: that one's isn't to be taken.
    const by = shown.namedBy === "tab" && short(seat.tab ?? "", 120) !== shown.name ? "" : shown.namedBy;
    return goesOf(this.reads.engine.terminals.get(shown.id)?.labels, by, seat);
  }

  // What the list says from now on, once it has the label.
  async called(a, ws, name) {
    const has = () => this.reads.engine.terminals.get(a.session)?.labels[AT] === a.n;
    for (const until = Date.now() + HEARD; !has() && Date.now() < until;) await wait(LOOK);
    this.reads.tellSessions();
    const record = this.reads.sessions.by.get(ws)?.find((r) => r.id === a.session && r.made === a.made);
    return (has() ? record?.name : name || record?.name) ?? name;
  }
}
