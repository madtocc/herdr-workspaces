// A phone goes on with an old conversation: whether it can (`goes_on`), and the start itself, which start.js does (`do continue`).
//
// No agent keeps a second session out of a conversation that's open: both take messages, and its file goes on in two
// branches. So it's asked in four places whether somebody has it: every session of that agent, fresh (holds.js); the
// launcher's own guard, bin/herdr-ws-once, which also decides between two that begin at the same moment; the starts of
// other phones that are on their way here; and last the agent's own first screen. One it can't tell of is "maybe", never free.
//
// It's started as the Mac's History does it (histfacts.js resumeArgv()): with the words the launcher noted, else the + menu's.
// Nothing here names a session a phone can't see: it's told as one that's open outside Herdr is.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { no, under } from "./homes.js";
import { inside, placeKey, realOf, same } from "./fence.js";
import { parsePreset } from "../presetfacts.js";
import { programAt } from "../skipfacts.js";
import { exitOf } from "../agentargv.js";
import { Look } from "./starts.js";

const facts = ["../history/", "../../ws-history/"].map((d) => fileURLToPath(new URL(`${d}histfacts.js`, import.meta.url))).find((f) => fs.existsSync(f));
const { PROVIDERS, resumeArgv, shellWords } = facts ? await import(pathToFileURL(facts).href) : {};

const PROVIDER = { claude: "claude", codex: "codex", agy: "antigravity", pi: "pi" }; // those a phone can go on with
export const programName = (agent) => PROVIDERS?.[PROVIDER[agent]]?.name ?? null;
const KINDS = { "claude-code": "claude", claude: "claude", codex: "codex", pi: "pi", antigravity: "agy", agy: "agy" };
const SHELL = /^-?(?:ba|z|fi|da|k|tc|c|nu)?sh$|^nu$|^login$/;
const ID = /^[0-9A-Za-z][\w.-]*$/;
const SLOW = 2000;    // ms for a folder or a file to answer
const LISTED = 3000;  // how long the session that was faster may take to be in the list
const AGAIN = 1000;   // when a phone may ask again about what only the disk still has to say
const MOMENT = 200;
const LOCKED = 75;    // the launcher: somebody else has it

const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
const base = (p) => String(p ?? "").split("/").pop();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LAUNCHES = /^herdr-ws-/;
export const kindOf = (t) => (t.coder ? KINDS[t.coder] : KINDS[t.status?.app]) ?? null;
// The agent has ended and the person's shell is in front again: what it reported last still stands there.
export const atShell = (t) => !t.coder && SHELL.test(t.program);
// Its program goes on beside a conversation: what its words name is the one it came from, not one it holds.
const forks = (args) => args.some((w) => /^--fork(?:-session|=.*)?$/.test(w));
const names = (word, id) => word.split(/[^0-9A-Za-z-]+/).includes(id);
const programIn = (argv) => base(argv[programAt(argv)]);
// What's asked of the disk: null when it isn't there, undefined when it can't be told, or not in time.
export async function told(ask) {
  let t;
  const late = new Promise((r) => { t = setTimeout(r, SLOW); });
  try { return await Promise.race([ask, late]); }
  catch (e) { return e?.code === "ENOENT" || e?.code === "ENOTDIR" ? null : undefined; }
  finally { clearTimeout(t); }
}
const run = (file, args, env) => new Promise((done) => execFile(file, args, { timeout: 5000, maxBuffer: 32e6, env }, (e, out) => done({ code: e ? (typeof e.code === "number" ? e.code : null) : 0, out: String(out ?? "") })));

export class GoesOn {
  // reads: reads.js. starts: starts.js. start: start.js. once: herdr-ws-once, ask(file, args, env): runs a program, for a test.
  constructor({ reads, starts, start, home, log = () => {}, once = fileURLToPath(new URL("../bin/herdr-ws-once", import.meta.url)), ask = run }) {
    Object.assign(this, { reads, starts, start, home, log, once, ask, mine: new Map(), notes: null });
    if (!facts || !reads.gate.names().includes("starts")) return;
    reads.gate.add("goes_on", "conv", (_phone, { conv }, line) => this.answer(conv, line));
    start.more.set("continue", { find: (def, p) => this.find(def, p), after: (p, it) => this.mine.set(p.who, it), look: (o, p, it) => this.look(o, p, it), goesOn: this }); // goesOn: for handing.js
  }

  // --- the two ways in ---

  async answer(conv, line) {
    const c = await this.may(conv);
    if (!c) throw no("not_there");
    const f = await this.can(c, c.ws);
    if (f.why === "reading") this.later(line);
    if (f.why) return { can: false, why: f.why, ...(f.open !== undefined && { open: f.open }) };
    const { sum, name, kind: who, asks, sign, model, effort } = f.row;
    return { can: true, sum, place: f.place.key, name, who, asks, sign, model, effort };
  }
  // For start.js, as starts.one() answers. All of it is asked again, and behind every other start of the same conversation.
  async find(def, p) {
    const own = [...this.start.runs.values()].find((r) => r.p === p), before = own ? await this.queue(own) : null;
    const c = await this.may(p.who);
    if (!c || !c.ws.includes(def.id)) throw no("not_there");
    const f = await this.can(c, [def.id], { before });
    if (f.why === "reading") throw no("busy");
    if (f.why) return f;
    // The page has its key of whichever workspace of this conversation came first.
    return [f.place.key, ...c.ws.map((ws) => placeKey(ws, f.place.at))].includes(p.place) ? f : { why: "changed" };
  }
  // Until every start of the same conversation that came before this one is up or over: the session of one that's up, or null.
  async queue(own) {
    for (;;) {
      const all = [...this.start.runs.values()], ahead = all.slice(0, all.indexOf(own)).filter((r) => r.p.do === "continue" && r.p.who === own.p.who && !r.over);
      const up = ahead.find((r) => r.says.is === "in");
      if (up) return { id: up.says.session, made: up.says.made };
      if (!ahead.length || this.start.stopped) return null;
      await sleep(20);
    }
  }
  // As ties.may(), once it can be told.
  async may(conv) {
    for (let i = 0; i < 20; i++) {
      await this.reads.ready();
      const c = this.reads.ties.may(conv);
      if (c !== undefined) return c;
    }
    throw no("busy");
  }
  later(line) { if (line) setTimeout(() => { if (!line.over) this.reads.gate.nudge("history", null, line); }, AGAIN).unref(); }

  // --- whether it can, and with what ---

  // { row, place, still, launch } for start.js, as starts.one() has them, or { why, open }. wss: the workspaces it may start in, the first one that has the folder.
  async can(c, wss, { before = null } = {}) {
    if (!c.row) { await this.reads.history.one({ conv: c.conv }); return { why: "reading" }; } // it's asked for with that, and the phone hears when it's there
    const { row } = c;
    if (c.conv.includes("/") || row.helper || row.sub || row.parent || c.by?.who === "agent") return { why: "helper" };
    const look = new Look();
    await look.mark(`${this.starts.appHome}/shared.json`);
    const entry = await this.entry(c.agent, look);
    if (!entry || !ID.test(c.id)) return { why: "agent" };
    const at = row.folder ? await told(realOf(row.folder)) : null, there = at && await told(fs.promises.stat(at));
    if (at === undefined || there === undefined) return { why: "reading" };
    if (!there?.isDirectory()) return { why: "gone" };
    const place = await this.place(wss, at);
    if (!place.key) return { why: place.why };
    let held = await this.held(c, at, { before });
    // One that began this very moment is in the guard, or says itself what it holds, a moment later.
    if (held?.why === "maybe") { await sleep(MOMENT); held = await this.held(c, at, { before }); }
    return held ?? { ...await this.what(c, entry, at, look), place };
  }
  // The + menu's own entry of an agent, also when it's hidden there. null: not installed, or none of the four.
  async entry(agent, look) {
    const p = PROVIDERS[PROVIDER[agent]], window = this.starts.window(), list = window["new-menu.agents"]?.[""];
    if (!p) return null;
    const all = Array.isArray(list) ? list.filter((a) => a?.installed && a.shell !== true && Array.isArray(a.run) && a.run.length && a.run.every((w) => typeof w === "string")) : await this.starts.agents(window, look);
    const of = all.filter((a) => KINDS[programIn(a.run)] === agent), a = of.find((x) => x.key === p.program || x.key === agent) ?? of[0];
    return a ? { name: typeof a.name === "string" && a.name ? a.name : p.name, run: a.run } : null;
  }
  // The folder in the first of these workspaces that has it, by the fence: { key, at, name, own? }, or { why }.
  async place(wss, at) {
    const { fence } = this.reads.files;
    let why = "place";
    for (const ws of wss) {
      let g = null;
      try { await fence.learn(ws, at); g = fence.known(ws); } catch (e) { if (e?.word !== "not_there") throw e; continue; }
      const is = fence.opens(ws, at);
      if (is === undefined) why = "reading";
      const p = is && g ? inside(g, at) : null;
      if (p) return same(p.at, at) ? { key: p.key, at, name: p.name, ...(p.kind === "root" && { own: true }) } : { key: placeKey(ws, at), at, name: base(at) };
    }
    return { why };
  }

  // The words the launcher noted of a conversation, the last ones count. The file is read again once it's another one.
  words(id) {
    const file = `${this.home}/.herdr/resume/started`;
    let stamp = "none";
    try {
      const s = fs.statSync(file, { bigint: true });
      stamp = `${s.ino} ${s.mtimeNs} ${s.size}`;
      if (this.notes?.stamp !== stamp) this.notes = { stamp, by: new Map(fs.readFileSync(file, "utf8").split("\n").filter((l) => l.indexOf("\t") > 0).map((l) => [l.slice(0, l.indexOf("\t")), l.slice(l.indexOf("\t") + 1)])) };
    } catch (e) { if (e?.code !== "ENOENT") throw e; this.notes = { stamp, by: new Map() }; }
    return this.notes.by.get(id) ?? "";
  }
  noted(c) { return ["claude", "agy"].includes(c.agent) ? this.words(c.id) : ""; } // of the other two there are none
  // beside: the command of one that goes on beside it, by these words. The launcher doesn't ask who has the conversation then.
  async what(c, entry, at, look, beside = null) {
    const session = { provider: PROVIDER[c.agent], id: c.id, file: c.row.file ?? c.file, words: this.noted(c) };
    // The words of a preset of a workspace that's off go: no name of it, and none of its text for the agent, which would tell of it in its chat.
    const hides = (f) => { const now = this.reads.gate.look(); return now.all.some((d) => now.isOff(d.id) && under(f, d.dir)); }, given = beside ? beside(session) : resumeArgv(session, entry.run);
    const of = given.slice(0, programAt(given)), presets = of.flatMap((w, i) => (w === "--instructions" ? [{ i, hidden: hides(of[i + 1]) }] : [])), words = given.filter((_, i) => !presets.some((p) => p.hidden && (i === p.i || i === p.i + 1)));
    const argv = beside ? words : ["env", "HERDR_WS_ONCE=1", ...words.slice(words[0] === "env" ? 1 : 0)];
    // Its preset, while the file is there: without it the launcher goes on all the same.
    const own = argv.slice(0, programAt(argv)), i = own.lastIndexOf("--instructions"), file = i > 0 && shellWords(session.words) ? own[i + 1] : null, body = file ? await look.text(file) : null;
    const name = typeof body === "string" ? base(file).replace(/\.md$/, "") : "";
    const files = new Map(), read = async (f) => { if (!files.has(f)) files.set(f, look.text(f)); const t = await files.get(f); if (t === undefined) throw new Error("it can't be read"); return t; };
    const account = typeof body === "string" ? parsePreset(name, file, body, "every").account : undefined;
    const today = await this.starts.asks(argv, at, account, read, () => this.starts.env.said(), look);
    // Codex goes on with the approvals that conversation had last (never asking, with full access, too), whatever its settings say today.
    const asks = c.agent === "codex" && today === "yes" ? "unknown" : today;
    const { model, effort } = this.starts.knobs(argv.slice(programAt(argv)), await this.starts.lists(this.starts.window(), look));
    return {
      row: { name: name || entry.name, kind: name ? "preset" : "agent", app: c.agent, sum: sha(`${JSON.stringify(argv)}\n${typeof body === "string" ? sha(body) : "-"}`), asks, sign: asks !== "yes", model, effort, models: [], efforts: [], task: "first" },
      still: () => look.same() && this.noted(c) === session.words && presets.every((p) => hides(of[p.i + 1]) === p.hidden), // the words and not their file: every start on this Mac writes in it
      // The preset's text that `sum` is of, for the launcher to read: it takes that of one file.
      launch: () => ({ argv, task: "", ...(typeof body === "string" && own.filter((w) => w === "--instructions").length === 1 && { checked: body }) }),
    };
  }

  // --- who has it ---

  // { why: "held" | "maybe", open }, or null: nobody. before: a start's session that isn't known to hold it yet. except: a
  // terminal that doesn't count.
  async held(c, at, { before = null, except = null } = {}) {
    const { engine, holds } = this.reads, agent = c.agent, had = this.mine.get(c.conv);
    // The engine doesn't tell of every change of the program in front, so its list may still have the shell there.
    for (let i = 0; engine.listing && i < 100; i++) await sleep(10); // one that's on its way began before
    if (engine.state === "running") await engine.list();
    const [guard, all] = await Promise.all([this.guard(c), this.sessions(agent, except)]);
    const has = before ? [before] : [], may = [];
    if (guard?.terminal && !(guard.core === holds.core && guard.terminal === except)) has.push((guard.core === holds.core && engine.terminals.get(guard.terminal)) || null);
    await Promise.all(all.map(async ({ t, args }) => {
      const { conv, is } = kindOf(t) ? await holds.now(t.id, t.made) : { conv: null, is: "starts" }, now = engine.terminals.get(t.id);
      if (!now?.live || now.made !== t.made || atShell(now)) return; // it ended meanwhile
      if (is === "sure") { if (conv === c.conv) has.push(t); return; }
      const several = holds.several(t.id, t.made), named = !forks(args) && args.some((w) => names(w, c.id));
      if (several.includes(c.conv)) has.push(t);
      else if (several.length) return; // others, and which those are is known
      // Before the first message an agent may say nothing of the one it was started with.
      else if ((had?.id === t.id && had.made === t.made) || (is !== "unknown" && named)) has.push(t);
      else if (is === "unknown" && (named || (at && same((await told(realOf(t.folder))) ?? t.folder, at)))) may.push(t);
    }));
    if (has.length) return { why: "held", open: await this.open(has) };
    return may.length || guard?.unsure ? { why: "maybe", open: await this.open(may) } : null;
  }
  // The live sessions of an agent, and those where the launcher is still at work: [{ t, args }], args: the words of its program.
  async sessions(agent, except) {
    const mine = [...this.reads.engine.terminals.values()].filter((t) => t.live && t.front && !t.id.includes("/") && t.id !== except && !atShell(t) && (LAUNCHES.test(t.coder ?? "") || kindOf(t) === agent));
    if (!mine.length) return [];
    const { out } = await this.ask("/bin/ps", ["-ww", "-o", "pid=,args=", "-p", mine.map((t) => t.front).join(",")], { LC_ALL: "C" });
    const by = new Map(out.split("\n").map((l) => /^\s*(\d+)\s+(.*)$/.exec(l)).filter(Boolean).map((m) => [Number(m[1]), m[2].split(/\s+/)]));
    return mine.map((t) => ({ t, args: by.get(t.front) ?? [] }));
  }
  // The launcher's guard: { terminal, core }, { unsure }, or null: nobody.
  async guard(c) {
    const id = PROVIDERS[PROVIDER[c.agent]].resume({ id: c.id, file: c.row?.file ?? c.file }).at(-1);
    const { code, out } = await this.ask("/bin/sh", [this.once, "who", c.agent, id], { ...process.env, HOME: this.home, HERDR_WS_RESUME_DIR: `${this.home}/.herdr/resume` });
    if (code === 1) return null;
    const [terminal, core] = out.trim().split("\t");
    if (code === 0 && terminal) return { terminal, core };
    this.log("who goes on with a conversation can't be told:", String(code));
    return { unsure: true };
  }
  // The way to the first of these that a phone can see, or null.
  async open(list) {
    for (const t of list) {
      if (!t) continue;
      let s;
      for (let i = 0; i < 5 && (s = this.reads.sessions.at(t.id, t.made)) === undefined; i++) await this.reads.ready();
      if (s) return { session: t.id, made: t.made, ws: s.ws };
    }
    return null;
  }

  // --- its first ten seconds ---

  // What only this kind of start can be told by its screen, or null: then it's as with any other.
  async look(o, p, it) {
    const agent = p.who.slice(0, p.who.indexOf(":")), locked = (o.shellInFront || !o.live) && exitOf(o.screen) === LOCKED, own = !locked && openElsewhere(o.screen, agent);
    if (locked || own) {
      const c = this.reads.ties.may(p.who) ?? null;
      let open = null;
      for (const until = Date.now() + LISTED; c; await sleep(50)) {
        open = (await this.held(c, null, { except: it.id }))?.open ?? null;
        if (open || own || Date.now() > until) break;
      }
      return { why: "held", open };
    }
    // Codex calls itself idle also where it lets nobody write: it's up once there's a line to write in.
    return agent === "codex" && o.report?.state === "idle" && !prompts(o.screen) ? { how: "begins", seen: o.before } : null;
  }
}

// --- what an agent's own screen says ---

// eslint-disable-next-line no-control-regex
const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-Z\\^_])|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;
const RULE = /^[─━]{3}/;
const NOTICE = 6; // rows that a notice may have below its first
const OPEN = {
  claude: { says: /^[^\p{L}\p{N}\s❯>›⏺●•⎿│┃|]\s+This conversation is also open in another terminal\b/u, turn: /^[❯⏺●]\s/ },
  codex: { says: /^\s*🔒\s+This conversation is open in another app\b/u, turn: /^[›•]\s?/, with: /\br (?:to )?retry\b[^]*\bf fork\b/ },
  agy: { says: /^⚠\s+Conversation already open\b/, turn: /^[>●]\s/, with: /⎿\s+When you opened this conversation it was already open\b/ },
};
const rowsOf = (screen) => String(screen ?? "").replace(/\r\n?/g, "\n").replace(ESCAPES, "").split("\n").map((r) => r.trimEnd());
// Without the box to write in, which stands between the last two rules.
function above(rows) {
  const last = rows.findLastIndex((r) => RULE.test(r)), first = rows.slice(0, Math.max(0, last)).findLastIndex((r) => RULE.test(r));
  return first >= 0 && /^[❯>]/.test(rows[first + 1] ?? "") ? rows.slice(0, first) : rows;
}
// Whether an agent says itself that somebody else has this conversation open. It's the last thing on its screen, in a row of
// its own that starts where only the agent writes: what was said in the conversation stands above it, or further in. A narrow
// screen breaks the sentence, so rows are read together.
export function openElsewhere(screen, agent) {
  const is = OPEN[agent];
  if (!is) return false;
  const rows = above(rowsOf(screen)).filter((r) => r.trim() && !RULE.test(r));
  for (let i = rows.length - 1; i >= 0 && i >= rows.length - 1 - NOTICE; i--) {
    if (i < rows.length - 1 && is.turn.test(rows[i + 1])) return false;
    const all = [rows[i], ...rows.slice(i + 1).map((r) => r.trim())].join(" ").replace(/(\S) +/g, "$1 ");
    if (is.says.test(all)) return !is.with || is.with.test(all);
  }
  return false;
}
// Whether Codex shows its line to write in.
const prompts = (screen) => rowsOf(screen).filter((r) => r.trim()).slice(-8).some((r) => /^›/.test(r));
