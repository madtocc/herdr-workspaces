// What a person answers on their phone: accept, decline, changes to a spec or decision, a round's answers, or what they found
// when they checked a criterion by hand (hands.js: holds, fails). The phone signs it (signfacts.js), and herdr-ws-spec
// `signed` checks and writes it. This hands it over and says what became of it.
//
//   decide { ws, item, text, sig }   { is, … }: "in", "no" with why, "running", "never", "unsure"
//   decided { ws, n }                the same, for a phone that lost its line before it heard
//
// Once it's handed over it goes on to its end, whatever becomes of the line or of this program: it runs in a group of its
// own, and all it needs is in its input before anything else happens. Only one that hangs is ended, after 90 seconds. What
// takes longer than a phone waits is "running", and the phone asks again. Nothing of what was answered goes to the log.

import fs from "node:fs";
import { spawn } from "node:child_process";
import * as F from "../specfacts.js";
import * as S from "../signfacts.js";
import { no, short } from "./homes.js";
import { onlyShell } from "./engine.js";

const WAIT = 15000;                       // how long a phone waits for the answer
const FIND = 10000;                       // and for the lists, where they aren't read yet
const TEXT = Math.ceil(S.LONGEST / 3) * 4, SIG = 200; // the longest each may be, in base64
const LEFT = 60000;                       // an answer begun longer ago than this, and not ended: its command was killed
const LONGEST = 90000;                    // a command that runs longer than this hangs: it's ended, and what it left is finished
const NOT = { is: "no" }, RUNS = { is: "running" };
const WHY = new Set(["changed", "status", "waiting", "missing", "nobody", "question", "signature", "phone", "mac", "clock", "number", "version", "text", "off", "busy", "trouble", "done"]);

export class Decides {
  // reads: reads.js. refuses(phone id): why it may not come in, or null. did({ … }): an answer that counted (did.js).
  // pathFile: the PATH a commit's hooks may need. wait, longest: ms, for a test.
  constructor({ reads, home, bin, node, refuses, pathFile, did = () => {}, log = () => {}, wait = WAIT, longest = LONGEST }) {
    Object.assign(this, { reads, papers: reads.papers, home, bin, node, refuses, pathFile, did, log, wait, longest, running: new Map(), files: new Map(), looking: null });
    reads.gate.add("decide", "one", (phone, a, _l, [ws]) => this.decide(phone, a, ws)).add("decided", "one", (phone, a, _l, [ws]) => this.decided(phone, a, ws));
  }

  async decide(phone, { item, text, sig }, ws) {
    if (typeof text !== "string" || typeof sig !== "string" || text.length > TEXT || sig.length > SIG) return { ...NOT, why: "text" };
    const bytes = S.unbase64(text), p = bytes && S.partsOf(bytes);
    if (!p) return { ...NOT, why: bytes && S.otherVersion(bytes) ? "version" : "text" };
    if (p.phone !== phone.id) return { ...NOT, why: "phone" }; // a phone hands over its own answers only
    if (p.ws !== ws.id || p.item !== item) return { ...NOT, why: "text" };
    const input = JSON.stringify({ text, sig }), key = `${ws.id} ${p.n}`, had = this.running.get(key);
    // The same press again joins the one that's under way. Another one with its number is for the command to refuse.
    if (had?.input === input) return this.soon(had.done);
    const done = this.make(phone, ws, p, input);
    if (!had) {
      this.running.set(key, { input, done });
      done.catch(() => {}).finally(() => this.running.delete(key));
    }
    return this.soon(done);
  }
  async make(phone, ws, p, input) {
    const what = p.of === "spec" ? "specs" : "decisions";
    let x;
    try { ({ x } = await this.papers.find(ws, p.item, what, Date.now() + FIND)); }
    catch (e) {
      if (e?.word === "not_there" && this.papers.isRead(ws.id) && !this.papers.kept.get(ws.id)?.on) return { ...NOT, why: "off" };
      throw e;
    }
    const PATH = await this.papers.path(), open = await this.papers.still(ws, x); // its worktree may be a switched-off one's by now
    // The last look before it's handed over: from here on nothing here can take it back.
    if (this.refuses(phone.id)) throw no("removed");
    this.reads.gate.ws(ws.id);
    if (!open) throw no("not_there");
    const o = await this.run(ws.id, ["signed", "--at", x.file], input, PATH);
    return this.said(phone, ws.id, o, x);
  }
  async decided(phone, { n }, ws) {
    if (typeof n !== "string" || !S.NUMBER.test(n)) throw no("failed", "not a number of ours");
    const had = this.running.get(`${ws.id} ${n}`);
    if (had) return this.soon(had.done, 2000);
    const PATH = await this.papers.path();
    return this.soon(this.run(ws.id, ["signed", "--did", n, "--phone", phone.id], "", PATH).then((o) => this.said(phone, ws.id, o, null)));
  }

  // An answer whose command was killed in the middle (the Mac restarted, say) is finished here, or noted as never come, as
  // when its phone asks; until then its agent would hear nothing. Runs at the start and every few seconds, one at a time, and
  // reads a workspace's signed.jsonl only when it changed or something in it is still open. At most one try a minute each.
  look() {
    return this.looking ??= this.finish().catch((e) => this.log("an answer left half done:", e?.message ?? e?.name)).finally(() => { this.looking = null; });
  }
  async finish() {
    const { homes } = this.reads, now = Date.now();
    for (const { id } of homes.all()) {
      const file = `${homes.root}/${id}/decisions/signed.jsonl`;
      let stamp;
      try { const s = fs.statSync(file); stamp = `${s.ino} ${s.size} ${s.mtimeMs}`; } catch { this.files.delete(id); continue; }
      let f = this.files.get(id);
      if (f?.stamp !== stamp) {
        const by = new Map(), tried = f?.tried ?? new Map();
        try { for (const l of F.parseJsonl(fs.readFileSync(file, "utf8"))) if (S.NUMBER.test(l.n)) by.set(l.n, { ...by.get(l.n), ...l }); } catch { continue; }
        this.files.set(id, f = { stamp, open: [...by.values()].filter((r) => r.state === "begun"), tried });
      }
      for (const r of f.open) {
        if (now - r.at < LEFT || now - (f.tried.get(r.n) ?? 0) < LEFT || this.running.has(`${id} ${r.n}`)) continue;
        f.tried.set(r.n, now);
        let o;
        // One that can't be finished holds up none behind it.
        try { o = await this.run(id, ["signed", "--did", r.n, "--phone", String(r.phone)], "", await this.papers.path()); }
        catch (e) { this.log("an answer left half done:", e?.message ?? e?.name); continue; }
        this.log(`${r.phone}: an answer left half done: ${o.is}`);
        if (o.is === "in") this.counted({ id: r.phone, name: r.name }, id, o);
      }
    }
  }

  soon(done, wait = this.wait) {
    let t;
    return Promise.race([done, new Promise((ok) => { t = setTimeout(ok, wait, RUNS); })]).finally(() => clearTimeout(t));
  }
  // herdr-ws-spec's answer as an object. Without `hc` on its PATH, which would start the engine; a commit gets the
  // person's own PATH, because a hook of theirs may need what's on it.
  run(ws, args, input, PATH) {
    return new Promise((done, fail) => {
      let own = null, text = "";
      try { own = fs.readFileSync(this.pathFile, "utf8").trim() || null; } catch {}
      const child = spawn(this.node, [this.bin, "--workspace", ws, ...args, "--json"], { cwd: this.home, env: { HOME: this.home, PATH, ...(own ? { HERDR_WS_GIT_PATH: own } : {}) }, detached: true, stdio: ["pipe", "pipe", "ignore"] });
      // Killed anywhere, it's finished or noted as never come by the next command (herdr-ws-spec finishBegun).
      const late = setTimeout(() => { child.kill("SIGKILL"); fail(no("failed", `herdr-ws-spec ${args[0]}: it took too long`)); }, this.longest);
      child.on("error", (e) => { clearTimeout(late); fail(no("failed", `herdr-ws-spec ${args[0]}: ${e.code ?? "didn't start"}`)); });
      child.stdin.on("error", () => {});
      child.stdin.end(input);
      child.stdout.on("data", (b) => { text += b; });
      child.on("close", (code) => {
        clearTimeout(late);
        let o = null;
        try { o = JSON.parse(text); } catch {}
        // Nothing is said of whether it counted: the phone asks with its number.
        if (typeof o?.is !== "string") fail(no("failed", `herdr-ws-spec ${args[0]}: no answer (exit ${code})`)); else done(o);
      });
      child.unref();
    });
  }

  // As a phone may hear it: a decision it waits for only with a name while it's in a workspace that's on.
  said(phone, ws, o, x) {
    if (o.is === "in") {
      this.counted(phone, ws, o, x);
      return { is: "in", at: o.at, do: o.do, ...(o.count ? { count: o.count } : {}), hears: this.hears(o.told, x), ...(S.byHand(o.do) ? { card: o.card ? short(o.card, 255) : null, noted: o.noted !== false } : {}) };
    }
    if (o.is !== "no") return { is: ["never", "running", "unsure"].includes(o.is) ? o.is : "unsure" };
    const why = WHY.has(o.why) ? o.why : "trouble", now = this.reads.gate.look();
    this.log(`${phone.id}: an answer didn't count: ${why}`);
    return {
      ...NOT, why, ...(why === "status" && o.status ? { status: short(o.status, 20) } : {}),
      ...(why === "waiting" ? { waiting: (o.waiting ?? []).map((id) => this.papers.named(String(id), now)) } : {}),
      ...(why === "missing" ? { missing: (o.missing ?? []).map((m) => short(m, 200)) } : {}),
    };
  }
  counted(phone, ws, o, x = null) {
    this.papers.read(ws).catch(() => {}); // so it's out of the list soon, and the phones hear that it changed
    this.did({ phone, ws, what: o.do, of: o.of, on: o.title ?? x?.r.title ?? o.item, count: o.count, criterion: o.criterion, n: o.n, at: o.at });
  }
  // When its agent hears of it: "turn" when its turn ends, "ended" it's gone, "nobody" waits for it, "closed" not before
  // Herdr is open or its background runner runs, "unknown".
  hears(told, x) {
    if (!told) return "nobody";
    const { engine, sessions, needs } = this.reads;
    if (engine.state === "not-running") return "closed";
    if (engine.state !== "running") return "unknown";
    const at = Date.parse(told.at ?? "") || (x?.at ?? null), now = this.reads.gate.look();
    if (told.tab) {
      // A card's agent is known by its terminal and its tab, as whoever tells it goes by (tellfacts.js agentThere): the card may not name it.
      const { t, stands } = this.papers.stands(told.terminal, at, now);
      if (stands === "off" || t.labels["herdr.tab"] !== told.tab || onlyShell(t, t.status?.state)) return "ended";
    } else {
      const a = this.papers.agent({ by: `${told.to} ${told.terminal}`, at }, now);
      if (a?.state !== "here") return a?.state === "ended" ? "ended" : "unknown";
    }
    return sessions.windows().length || needs.alive() ? "turn" : "closed";
  }
}
