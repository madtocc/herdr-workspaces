// A phone puts slices back whose builder is gone (`slice_back`): what Put back does on the Mac, by the same command, herdr-ws-spec spec unstart.
// That decides everything: whether a builder still lives, which branch stays, and that nothing is written when one slice can't go back.
//
// The card's lock is taken first, so nobody starts an agent on it meanwhile. The command asks the engine about each builder; without one it
// isn't run at all, and what it gets as `hc` (hcget.js, by ~/.herdr/phone/hc/hc) never starts one. One that's killed after its time may have written:
// then the card says what counts. Safe to send again: what's back already is `in`.

import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { no } from "./homes.js";
import { gitPath } from "./git.js";
import { awayOn } from "./boardrows.js";
import { Held } from "../cardhold.js";
import { boardOf } from "../boardplan.js";

const LONG = 30000; // ms for the command, as on the board
const MOST = 20;
const HC = `#!/bin/sh\nexec "$HERDR_WS_NODE" "$HERDR_WS_HCGET" "$@"\n`, HCGET = fileURLToPath(new URL("./hcget.js", import.meta.url));
const WHY = { busy: "busy", changing: "busy", write: "write", unknown: "engine" }; // the command's word for it; one that isn't here: the spec can't be read, or doesn't take it
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const low = (v) => String(v ?? "").trim().toLowerCase();

export class SliceBack {
  // cards: cardstarts.js, for the card's lock. refuses(phone id): why it may not come in, or null. did: did.js board().
  constructor({ reads, cards, refuses, did = () => {}, log = () => {}, longest = LONG }) {
    Object.assign(this, { reads, cards, refuses, did, log, longest });
    reads.gate.add("slice_back", "one", (phone, a, _line, [ws]) => this.back(phone, a, ws.id), null, false, null, true);
  }

  async back(phone, { card: name, slices }, ws) {
    if (typeof name !== "string" || !Array.isArray(slices) || !slices.length || slices.length > MOST || !slices.every((s) => typeof s === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/.test(s))) throw no("failed", "not slices");
    const all = [...new Set(slices.map((s) => s.toUpperCase()))], first = await this.card(ws, name);
    if (first.said) return first.said;
    let lock;
    try { lock = await this.cards.lock(ws, name); } catch (e) {
      if (e instanceof Held) return { is: "held", slice: all[0], held: this.cards.saidOf(e) };
      this.log("a card's lock:", e?.message);
      return { is: "no", why: "write" };
    }
    try {
      const r = await this.puts(phone, ws, name, all);
      this.reads.cards.touch(ws);
      if (r.is !== "in") return r;
      return { ...r, card: await this.reads.board.card(ws, { card: name }) };
    } finally { await lock.free(); }
  }
  // The card as its file is now: { e: its entry, def, now }, or { said }: what's said instead.
  async card(ws, name) {
    const { board, cards } = this.reads;
    cards.touch(ws);
    const r = await board.one(ws), e = r.instead ? null : cards.named(r.ws, r.now, name);
    return e ? { e, def: r.ws, now: r.now, who: r.ctx.who } : { said: r.instead ?? { is: "gone" } };
  }
  // Right before the command: its workspace is on, the phone may come in, and the card may be read.
  last(phone, ws, file) {
    const now = this.reads.gate.look(), def = now.on.find((d) => d.id === ws);
    if (!def || this.refuses(phone.id) !== null) throw no("not_there");
    try { return this.reads.needs.may(fs.realpathSync.native(file), def, now); } catch { return false; }
  }

  // Under the lock. One that isn't started is back already: the command refuses the whole call for it, so it's asked again for the others.
  async puts(phone, ws, name, all) {
    const out = new Map(), wrote = [];
    let left = all;
    const done = () => {
      if (wrote.length) this.did({ phone, ws, what: "put-back", card: name, slices: wrote, on: this.title });
      return { is: "in", slices: all.map((s) => out.get(s)) };
    };
    while (left.length) {
      const { said, e, def, who } = await this.card(ws, name);
      if (said) return said;
      this.title = [e.card.id, e.card.title].filter(Boolean).join(" ");
      const spec = String(e.card.spec ?? "").trim(), row = (s) => (e.card.rows ?? []).find((r) => low(r.slice) === low(s)), lacks = left.find((s) => !row(s));
      if (!spec || spec.startsWith("-")) return { is: "no", why: "spec" };
      if (lacks) return { is: "gone", slice: lacks };
      if (await this.reads.engine.known() !== "running" || !this.reads.engine.socket()) return { is: "no", why: "engine" };
      if (!this.last(phone, ws, e.card.file)) return { is: "gone" };
      // Whether one in a workspace that's off has ended isn't told, so it counts as at work here as well as on the page.
      const { columns, finish } = boardOf(def), away = left.find((s) => columns.indexOf(low(row(s).status)) < columns.indexOf(finish) && awayOn(row(s), who));
      if (away) return { is: "held", slice: away, held: { open: null, starting: null } };
      let ran;
      try { ran = await this.runs(ws, ["spec", "unstart", spec, ...left]); } catch (x) { this.log("herdr-ws-spec spec unstart:", x?.code ?? x?.name); return { is: "no", why: "write" }; } // its folder can't be written
      const was = left, { j, killed } = ran, slice = typeof j?.slice === "string" ? j.slice.toUpperCase() : left[0];
      if (j?.ok === true) {
        for (const x of j.slices ?? []) out.set(String(x.slice).toUpperCase(), { slice: String(x.slice).toUpperCase(), branch: x.branch ?? null, kept: x.kept === true, said: x.branch ? x.why ?? null : null });
        wrote.push(...left);
        return done();
      }
      if (j?.error === "not-started" && left.includes(slice)) {
        out.set(slice, { slice, branch: row(slice).branch || null, kept: Boolean(row(slice).branch), said: null });
        left = left.filter((s) => s !== slice);
        continue;
      }
      if (j?.error === "agent") return { is: "held", slice, held: { open: this.open(j.agent?.terminal), starting: null } };
      if (j?.error === "finished") return { is: "no", why: "finished", slice };
      if (j?.error === "slice") return { is: "gone", slice };
      if (typeof j?.error === "string") return { is: "no", why: WHY[j.error] ?? "spec" };
      // It didn't end by itself, or said nothing: what the card says counts.
      this.log("herdr-ws-spec spec unstart:", killed ? "it took too long" : "no answer");
      const now = await this.card(ws, name);
      if (now.said) return now.said;
      const cols = boardOf(def), at = (s) => (now.e.card.rows ?? []).find((r) => low(r.slice) === low(s)), col = (r) => Math.max(0, cols.columns.indexOf(low(r?.status)));
      if (!was.every((s) => at(s) && col(at(s)) < cols.columns.indexOf(cols.start) && !at(s).terminal)) return { is: "no", why: killed ? "busy" : "write" };
      for (const s of was) out.set(s, { slice: s, branch: at(s).branch || null, kept: Boolean(at(s).branch), said: null });
      wrote.push(...was.filter((s) => row(s).status !== at(s).status || row(s).terminal));
      return done();
    }
    return done();
  }
  open(address) { const t = address ? this.reads.engine.terminals.get(address) : null; return this.cards.open(t?.id, t?.made); }
  // The folder with what the command has as `hc`.
  hc() {
    const dir = `${this.cards.home}/.herdr/phone/hc`, file = `${dir}/hc`;
    let had = null;
    try { had = fs.readFileSync(file, "utf8"); fs.accessSync(file, fs.constants.X_OK); } catch { had = null; }
    if (had !== HC) { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(`${file}.${process.pid}`, HC, { mode: 0o700 }); fs.renameSync(`${file}.${process.pid}`, file); }
    return dir;
  }
  // The command's answer: { j: its JSON or null, killed }.
  async runs(ws, args) {
    const { papers, engine } = this.reads, git = await gitPath();
    const env = { HOME: this.cards.home, PATH: [this.hc(), git && path.dirname(git), await papers.path()].filter(Boolean).join(":"), HC_SOCKET: engine.socket(), HERDR_WS_NODE: papers.node, HERDR_WS_HCGET: HCGET };
    return new Promise((done) => execFile(papers.node, [papers.bin, "--workspace", ws, ...args, "--json"], { cwd: env.HOME, env, timeout: this.longest, killSignal: "SIGKILL", maxBuffer: 8e6 }, (e, out) => done({ j: json(out), killed: Boolean(e?.killed) })));
  }
}
