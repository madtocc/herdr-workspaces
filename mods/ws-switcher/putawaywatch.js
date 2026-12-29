// What keeps an eye on what's put away (putawayfacts.js) while no Needs you is open: this window's copy of
// the log, for the bell, and in one window (or the background runner) the Not nows that are used up: a card
// that left Review or got a new step, a spec or decision that changed or stopped waiting, a check's text, a
// pull request's need. Only things with a Not now are looked at.

import {
  LOG_FILE, BELL_KEY, CHANGED_KEY, emptyState, readState, write, withLines, bellMarks, laterMarks,
  lookAtCards, lookAtSpecs, overAllow, overPrs, listTimes, writtenSince,
} from "./putawayfacts.js";
import { specItems, cardNow, cardKey, cardFiles, CARDS_SH, finishOf } from "./inboxfacts.js";

export const READ_MS = 1000;   // the log is read this often, and at once when a screen says it wrote
export const LOOK_MS = 5000;   // cards, checks and pull requests with a Not now
export const SPECS_MS = 60000; // specs and decisions (herdr-ws-spec), and when Specs says it changed something
const NEEDS = ["Checks failing", "Changes requested", "Conflicts"]; // notif.js NEEDS_PR

export class PutAway {
  // readTextFile, exec, shared, setShared: Herdr's (or the runner's). specCli(): herdr-ws-spec's path.
  constructor({ home, readTextFile, exec, shared, setShared, specCli }) {
    Object.assign(this, { home, readTextFile, exec, shared, setShared, specCli });
    this.state = emptyState();
    this.readAt = 0;
    this.lookAt = 0;
    this.specsAt = 0;
    this.seen = null;       // CHANGED_KEY and workspaces.specs.changed as last acted on
    this.specsSeen = null;
    this.reading = false;
    this.looking = false;   // apart from reading: a look waits for herdr-ws-spec, a press mustn't
    this.missed = { cards: new Set(), specs: new Set() }; // what the last look didn't find (putawayfacts.js lookAway)
    this.moved = new Map(); // a card's file -> the name it was found under, so its folder isn't read at each look
  }

  file() { return `${this.home()}/${LOG_FILE}`; }

  // lead: this one looks for what's used up (one window, or the runner).
  async tick(now = Date.now(), lead = true) {
    const said = this.shared(CHANGED_KEY)?.at ?? null;
    if (!this.reading && (said !== this.seen || now - this.readAt >= READ_MS)) {
      this.reading = true;
      this.seen = said;
      this.readAt = now;
      this.state = await readState({ readTextFile: this.readTextFile, exec: this.exec, file: this.file() });
      this.reading = false;
      if (lead) {
        const bell = bellMarks(this.state);
        if (JSON.stringify(bell) !== JSON.stringify(this.shared(BELL_KEY) ?? bellMarks(null))) this.setShared(BELL_KEY, bell);
      }
    }
    if (!lead || this.looking) return;
    this.looking = true;
    try { await this.look(now); }
    catch (e) { console.log(`ws-switcher: couldn't look at what's put away: ${e?.message ?? e}`); }
    this.looking = false;
  }

  async look(now) {
    if (this.state.broken) return;
    const lines = [];
    if (now - this.lookAt >= LOOK_MS) {
      this.lookAt = now;
      lines.push(...await this.cards(now));
      // A window starts with the lists kept from when Herdr was last open: only ones newer than what was put away count.
      const times = listTimes(this.shared), since = (section) => (m) => writtenSince(times, section, m);
      lines.push(...overAllow(this.state, this.shared("workspaces.automations") ?? {}, this.shared("workspaces.automations.global") ?? [], now, since("allow")));
      lines.push(...overPrs(this.state, this.shared("workspaces.prs") ?? {}, NEEDS, now, since("prs")));
    }
    const specs = this.shared("workspaces.specs.changed")?.at ?? null;
    if (specs !== this.specsSeen || now - this.specsAt >= SPECS_MS) {
      this.specsSeen = specs;
      this.specsAt = now;
      lines.push(...await this.specs(now));
    }
    if (!lines.length) return;
    const r = await write({ exec: this.exec, setShared: this.setShared, file: this.file() }, lines, this.state);
    if (r.ok) this.state = withLines(this.state, lines);
  }

  async cards(now) {
    const defs = this.shared("workspaces.defs") ?? [];
    const defOf = (id) => defs.find((d) => d.id === id && !d.error);
    const folders = new Map(); // tasks folder -> its cards, read once a look and only for a card that's missing
    // A file that can't be read didn't leave.
    const read = async (file) => { try { return await this.readTextFile(file); } catch { return undefined; } };
    const r = await lookAtCards({
      exec: this.exec, now, missed: this.missed.cards,
      marks: laterMarks(this.state, "review").filter((m) => defOf(m.ws) && typeof m.file === "string"),
      textOf: async (m) => {
        const moved = this.moved.get(m.file);
        if (moved) {
          const text = await read(moved);
          if (typeof text === "string" && cardKey(m.ws, moved, text) === m.key) return text;
          this.moved.delete(m.file);
        }
        return read(m.file);
      },
      findCard: async (m) => {
        const dir = m.file.slice(0, m.file.lastIndexOf("/"));
        if (!folders.has(dir)) folders.set(dir, await this.cardsIn(dir));
        if (!folders.get(dir)) return undefined;
        for (const [file, text] of folders.get(dir)) if (cardKey(m.ws, file, text) === m.key) { this.moved.set(m.file, file); return text; }
        return null;
      },
      cardOf: (m, text) => cardNow(m.key, m.ws, m.file, text, finishOf(defOf(m.ws).board)),
    });
    this.missed.cards = r.missed;
    return r.lines;
  }

  // A tasks folder's cards (path -> text), or null when it couldn't be read.
  async cardsIn(dir) {
    try {
      const r = await this.exec("sh", ["-c", CARDS_SH, "sh", dir], { timeout: 15000 });
      return r.code === 0 ? cardFiles(dir, r.stdout) : null;
    } catch { return null; }
  }

  async specJson(args) {
    try {
      const r = await this.exec(this.specCli(), [...args, "--json"], { timeout: 30000 });
      return r.code === 0 ? JSON.parse(r.stdout) : null;
    } catch { return null; }
  }

  async specs(now) {
    const marks = laterMarks(this.state, "specs");
    const lines = [], missed = new Set();
    for (const ws of new Set(marks.map((m) => m.ws))) {
      const dec = await this.specJson(["list", "--workspace", ws]);
      const sp = dec && await this.specJson(["spec", "list", "--workspace", ws]);
      const r = await lookAtSpecs({ exec: this.exec, marks: marks.filter((m) => m.ws === ws), dec, sp, items: specItems(ws, dec, sp), own: `${this.home()}/.herdr/workspaces/${ws}`, missed: this.missed.specs, now });
      if (!r) continue;
      lines.push(...r.lines);
      for (const id of r.missed) missed.add(id);
    }
    this.missed.specs = missed;
    return lines;
  }
}
