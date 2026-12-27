// Reading conversations, in a process of its own: the largest ones are over 200 MB, and an open session must never wait
// for them. The worker's side is Reading, below. The process is this same file, started with "read-chats".
//
// They talk in lines of JSON: { id, what, args } there, { id, ok } or { id, error } back, { event } when something
// that's followed changed, and { on } when another conversation has its turn: a text that never ends leaves no time to say so later. Nothing that was read is ever logged, also not in the text of an error: only kinds, counts, times.
//
// The process goes through a file once, from its start, keeps the rows, and answers everything from them. It ends itself
// after a minute without a question and with nothing followed, when it holds too much memory, and with the worker.

import fs from "node:fs";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ChatFile, claudeFiles, no } from "./chatfile.js";
import * as claude from "./chatclaude.js";
import * as claudeOpen from "./chatclaudeopen.js";
import * as codex from "./chatcodex.js";
import * as codexOpen from "./chatcodexopen.js";
import * as agy from "./chatagy.js";
import * as pi from "./chatpi.js";
import { came, tailOf } from "./chatend.js";
import { AgyBeside, ClaudeBeside, claudeFolders, codexFolders, piFolders } from "./chatwhere.js";
import { find } from "./chatfind.js";
import { offered, open, picture, placed, restOf, sealed } from "./chatopen.js";
import { Flows } from "./chatflow.js";
import { endsOf } from "./chatheld.js";
import { Rows } from "./chatrows.js";
import { isSecretName, mask } from "./secret.js";
import { fit, tidy } from "./smaller.js";

const FLAG = "read-chats";
const HELD = 4;               // conversations at a time
const PICTURES = 4;           // and pictures that are being sent
const QUIET = 60000;          // ms without a question, with nothing followed, until the process ends
const LONGEST = 20000;        // ms a question may take before the process is ended
const MEMORY = 700 << 20;     // bytes it may hold
const FIRST = 800;            // ms after which what's known is said, although it's still reading
const ROWS = 40, INSIDE = 200, BYTES = 64 * 1024; // of one answer
const RETRY = 1000, REST = 60000; // ms until what's followed gets a fresh process; twice as long each time, up to a minute
const BAR = 60000;            // ms for which one the process had to be ended over isn't read; twice as long each time, up to an hour
const PLENTY = 1000;          // questions that may wait for the process
const KNOWN = 200;            // conversations of which the worker's side remembers what it said

// The agents whose conversations can be read: how their files are found, and what a line of them means.
// files(id) → the list of chatfile.js; kindOf(line); newReader(id, known) → { eventsOf(kind, line, pos), odd: lines it couldn't
// read }; opened, textAt, pictures: chatopen.js; tree: the way back from the newest line is the conversation (chatrows.js);
// placeless: its file doesn't say where it ran; keeps(id, at): whether a file, by its real
// place, lies in the folder of its own that it keeps for this one conversation.
// foldersIn(kind, line): the folders a line names as its own, beside(): what else says where a conversation ran (chatwhere.js).
const given = ({ by = null, folder = null }) => ({ by, folder, isSecretName, mask });
const under = (dir, at) => at.startsWith(`${fs.realpathSync(dir)}/`);
// Claude Code's scratchpad: /tmp/claude-<user>/<project>/<conversation>/scratchpad. By the real place alone, so neither a link in it
// nor a scratchpad that is a link itself leads anywhere else. A helper's conversation has none of its own.
const inPad = (id, at) => { const pads = `${fs.realpathSync("/tmp")}/claude-${process.getuid()}/`, [, whose, pad, ...file] = at.startsWith(pads) ? at.slice(pads.length).split("/") : []; return whose === id && pad === "scratchpad" && file.length > 0; };
const AGENTS = {
  claude: (home) => ({ ...claude, ...claudeOpen, foldersIn: claudeFolders, beside: (id) => new ClaudeBeside(`${home}/.claude/projects`, id), files: claudeFiles(`${home}/.claude/projects`), keeps: inPad, newReader: (id, known) => claude.newReader({ ...given(known), side: id.includes("/") }) }),
  codex: (home) => ({ ...codex, ...codexOpen, foldersIn: codexFolders, files: codex.codexFiles(`${home}/.codex`), newReader: (id, known) => codex.newReader(given(known)) }),
  agy: (home) => ({ ...agy, beside: (id) => new AgyBeside(home, id), files: agy.agyFiles(`${home}/.gemini/antigravity-cli/brain`), placeless: true, keeps: (id, at) => under(`${home}/.gemini/antigravity-cli/brain/${id}`, at), newReader: (id, known) => agy.newReader(given(known)) }),
  pi: (home) => ({ ...pi, foldersIn: piFolders, files: pi.piFiles(`${home}/.pi/agent/sessions`), newReader: (id, known) => pi.newReader(given(known)) }),
};
export const readable = (agent) => Object.hasOwn(AGENTS, agent);

// --- the process ---

// One conversation: its file and its rows. known: what the worker knows of it and its file doesn't say, { by: { who, name },
// folder, held, hold }: who began it, where, when sessions held it (stretchesOf in chatheld.js), and which conversations its rows
// mustn't name. went(folders): where it ran, each folder once for each reading of its file, and before any answer or any piece
// of news that came of the line that names it. So whoever hears of its words knows by then whose they are.
class Chat {
  constructor(agent, id, { first, times, tell, went, turn, known, pictured = null }) {
    Object.assign(this, { agent, id, tell, went, turn, pictured, beside: agent.beside?.(id) ?? null, known: known ?? {}, opened: Date.now(), whole: false, asked: 0, busy: 0, follows: false, lost: 0 });
    if (this.beside) this.beside.goes = turn;
    this.begin(first);
    this.began = this.rows.n;
    this.flows = new Flows({ rows: () => this.rows, file: () => { turn(); return this.file.last?.path ?? null; }, mask, tell: () => this.tell(this.rows.n) });
    this.file = new ChatFile({
      files: () => agent.files(id), times, turn,
      line: (b, pos) => {
        const kind = agent.kindOf(b), more = this.reader.eventsOf(kind, b, pos);
        this.names(agent.foldersIn?.(kind, b));
        for (const e of more ?? []) this.events.push(e);
      },
      piece: () => { this.says(); const more = this.events; if (more.length) { this.events = []; this.rows.add(more); } },
      back: (from) => { this.events.push({ e: "back", from }); },
      anew: (quiet) => { this.begin(Math.max(this.rows.n, Date.now()) + 1); this.whole = false; this.again = true; if (!quiet) this.anewAt = this.rows.n; },
      lost: () => { this.lost++; },
    });
  }
  begin(n) {
    this.rows = new Rows({ n, tree: this.agent.tree === true, mask, pictured: this.pictured });
    this.rows.hold(this.known.hold ?? []);
    if (this.known.held) this.rows.endsAt(endsOf(this.known.held));
    this.reader = this.agent.newReader(this.id, this.known);
    this.events = [];
    this.lost = 0;
    this.named = new Set(); // folders that were said
    this.unsaid = [];
  }
  names(folders) { for (const at of folders ?? []) if (!this.named.has(at)) { this.named.add(at); this.unsaid.push(at); } }
  says() { if (this.unsaid.length) { this.went(this.unsaid); this.unsaid = []; } }
  // Right before an answer leaves: what was written since it was read, and what stands beside its file. read: { at, files }, what
  // History has read (chats.js).
  async where(read) {
    if (this.whole && this.file.grew()) await this.read(LONGEST).catch(() => {}); // the next question hears why
    this.names(await this.beside?.look(read, this.file.paths()));
    this.says();
  }
  // Something else is known of it now: then its rows are others, too.
  learn(known) {
    const say = () => JSON.stringify([this.known.by ?? null, this.agent.placeless ? this.known.folder ?? null : null]), was = say();
    this.known = { ...this.known, ...known };
    if (say() !== was) this.file.again();
    else if (this.known.held && this.rows.endsAt(endsOf(this.known.held)) === null) this.file.again();
    const { n } = this.whole ? this.rows : {};
    this.rows.hold(this.known.hold ?? []);
    if (this.whole && this.follows && this.rows.n !== n) this.tell(this.rows.n); // others may follow it, too
  }
  get odd() { return this.lost + (this.reader.odd ?? 0); }
  // What the file says now. false: it takes longer than somebody should wait.
  async read(most) {
    const done = this.file.update().then(() => { this.whole = true; this.flows.look(); this.took ??= Date.now() - this.opened; return true; });
    let timer;
    const late = new Promise((r) => { timer = setTimeout(r, most, false); });
    try { return await Promise.race([done, late]); } finally { clearTimeout(timer); done.catch(() => {}); }
  }
  follow(on) {
    if (on === this.follows) return;
    this.follows = on;
    if (on) this.file.follow((e) => { if (!e) { this.whole = true; this.flows.look(); } this.tell(e ? null : this.rows.n); }); else this.file.unfollow();
    this.flows.follow(on);
  }
  close() { this.flows.follow(false); this.file.close(); }
}

export class Reader {
  // say(message): a line to the worker. end(code): this process has to go.
  constructor({ home, say, end, limits = {}, times = {} }) {
    Object.assign(this, { home, say, end, times, limits: { held: HELD, quiet: QUIET, memory: MEMORY, first: FIRST, ...limits } });
    this.chats = new Map();
    this.agents = new Map();
    this.pictures = new Map(); // number -> what chatopen.js gives of a picture, open until it's closed
    this.top = 0;       // the highest number of a conversation that was let go
    this.busy = 0;
    this.last = Date.now();
    this.clock = setInterval(() => this.look(), Math.min(1000, this.limits.quiet / 2));
  }
  // The first number of a conversation's changes. It begins with the time, so none of an earlier process, or of an
  // earlier reading, is ever taken for one of this. (Changes are only counted when somebody asks or is told, which is
  // slower than the clock.)
  number() { return Math.max(Date.now(), this.top + 1); }
  // Whose turn it is, said before anything is done for it. null: nobody's.
  turn(conv) { if (conv !== this.on) { this.on = conv; this.say({ on: conv }); } }

  look() {
    if (this.busy) this.last = Date.now();
    const used = process.memoryUsage.rss();
    if (used > this.limits.memory) {
      for (const [conv, c] of this.chats) if (!c.busy && !c.follows) this.drop(conv);
      globalThis.gc?.();
      const still = process.memoryUsage.rss();
      if (still > this.limits.memory) { this.say({ log: `reading conversations holds ${Math.round(still / 1048576)} MB: ended` }); return this.end(3); }
    }
    if (![...this.chats.values()].some((c) => c.follows) && !this.pictures.size && Date.now() - this.last >= this.limits.quiet) this.end(0);
  }
  drop(conv) {
    const c = this.chats.get(conv);
    if (!c) return;
    this.top = Math.max(this.top, c.rows.n);
    this.chats.delete(conv);
    c.close();
  }

  // The conversation, opened when it isn't yet. The one that wasn't asked for longest makes room, never a followed one.
  chat(conv, known) {
    let c = this.chats.get(conv);
    if (!c) {
      const [, kind, id] = /^([a-z]{1,20}):([^\0]{1,300})$/.exec(String(conv)) ?? [];
      if (!kind || !readable(kind)) throw no("not_there");
      if (this.chats.size >= this.limits.held) {
        const [old] = [...this.chats].filter(([, x]) => !x.busy && !x.follows).sort((a, b) => a[1].asked - b[1].asked)[0] ?? [];
        if (!old) throw no("busy");
        this.drop(old);
      }
      if (!this.agents.has(kind)) this.agents.set(kind, AGENTS[kind](this.home));
      c = new Chat(this.agents.get(kind), id, { first: this.number(), times: this.times, known, pictured: `${this.home}/.herdr/phone/pictures`, tell: (n) => this.say({ event: "changed", conv, n }), went: (folders) => this.say({ event: "went", conv, folders }), turn: () => this.turn(conv) });
      this.chats.set(conv, c);
    } else if (known) c.learn(known);
    c.asked = ++this.turns || (this.turns = 1);
    return c;
  }

  async ask(what, args) {
    const { conv } = args;
    if (what === "leave") { this.chats.get(conv)?.follow(false); return true; }
    if (Object.hasOwn(PIECES, what)) {
      this.last = Date.now();
      this.turn(null);
      return PIECES[what](this, args);
    }
    if (!Object.hasOwn(CALLS, what)) throw no("failed");
    this.turn(conv);
    const c = this.chat(conv, args.known);
    this.busy++;
    c.busy++;
    try {
      if (args.follow !== undefined) c.follow(args.follow === true);
      const first = !c.whole, till = Date.now() + (what === "chat" ? this.limits.first : LONGEST); // the others need all of it
      // Another reading may begin from the start again right when this one has ended: then there's nothing yet to answer from.
      let whole; do whole = await c.read(till - Date.now()); while (whole && !c.whole);
      c.turn();
      if (first && c.whole) this.say({ log: `read a conversation: ${c.file.seen} bytes, ${c.took} ms` });
      if (c.whole && (args.ended !== undefined || c.known.held)) {
        const was = c.rows.n;
        c.rows.settle({ ended: args.ended ?? c.rows.over });
        if (c.rows.n !== was && c.follows) c.tell(c.rows.n); // others may follow it, too
      }
      // Of a file that's still being read nobody knows yet where it went on, unless History read all of it.
      const { said, lies } = offered(c, await CALLS[what](c, args, whole || c.whole, this, args.read === undefined || c.file.asKnown(args.read)), what === "chat_step" ? args.step : null);
      if (args.read) await c.where(args.read);
      c.turn();
      return { ...(INSIDE_ONLY.has(what) || (args.show === true && SHOWS.has(what)) ? said : sealed(said)), speaks: [...c.rows.speaks], ...(lies.length && { lies }) };
    } catch (e) {
      if (e?.word && c.whole) e.speaks = [...c.rows.speaks];
      if (c.busy === 1 && !c.whole && (!c.follows || !c.again)) this.drop(conv); // nothing ever came of it
      throw e;
    } finally {
      c.busy--;
      this.busy--;
      this.last = Date.now();
      if (this.on === conv) this.turn(null);
    }
  }
  stop() { clearInterval(this.clock); for (const p of this.pictures.values()) p.close(); this.pictures.clear(); for (const conv of [...this.chats.keys()]) this.drop(conv); }
}

const number = (x, most) => (Number.isFinite(x) ? Math.max(1, Math.min(most, Math.floor(x))) : most);

const SHOWS = new Set(["chat_step", "chat_text"]); // where the person can tap Show
const INSIDE_ONLY = new Set(["folders", "picture", "tail"]); // they answer the worker with whole paths and open words, which no phone gets

// What the worker may ask. Each gets the conversation, its question, and whether it's read to its end. Whatever they answer
// leaves through sealed(), in ask() above. spots: the folders of the workspace, as in chatopen.js.
// Three things are for the worker alone, which takes them off. `lies`: where the pictures on the disk are (offered() in chatopen.js). `beside`: { row: { from, at } }, the address in Herdr of whoever
// put that row in, and when. Which conversation that was then, ties.js knows. `speaks`, beside every answer and on an error with
// a word: the conversations that any row of this one ever named, so it can say with `known.hold` which of them none may, and
// ask again. A `changed` may be only because of that.
const CALLS = {
  // The newest end, what changed since the number the phone has, or the part at a row. went: messages of phones, and `came` says
  // which of them it has (chatend.js), once it's read to its end.
  chat(c, a, whole, _reader, sure) {
    const { rows } = c, most = number(a.most, ROWS);
    const its = whole && Array.isArray(a.went) ? { came: came(rows, a.went) } : null; // first: a row may be another one by it
    const said = (x) => ({ conv: a.conv, n: rows.n, all: false, from: null, older: null, newer: null, rows: [], unread: rows.unread ?? [], odd: c.odd, state: null, ...x, rows: placed(c, x.rows ?? [], a.spots), beside: rows.beside(x.rows ?? []), ...its });
    // The file was replaced since the phone's number: a row of the same name is another one now.
    const dated = Number.isFinite(a.since), anew = c.anewAt !== undefined && dated && a.since >= c.began && a.since < c.anewAt;
    // `before`, `after` or `around` a row.
    const at = ["before", "after", "around"].find((k) => typeof a[k] === "string");
    const part = at && !anew && (whole || sure) && rows.part({ [at]: a[at], most, bytes: BYTES });
    if (part) return said({ ...part, state: whole ? null : "reading" });
    // While it's read for the first time its newest end isn't known, and a row from its middle would pass for it. The
    // number 0 is nobody's, so the next question brings everything.
    if (!whole) return said({ n: 0, all: true, state: "reading" });
    // That row isn't there any more, and only when the file was replaced the newest end takes the place of what the phone has.
    if (at && !anew && (dated || c.anewAt === undefined)) throw no("changed");
    const news = !at && Number.isFinite(a.since) ? rows.since(a.since) : null;
    if (news && !news.all) return said({ from: news.from ?? null, rows: news.rows });
    return said({ ...rows.part({ most, bytes: BYTES }), all: true, state: anew || at ? "anew" : null });
  },
  // What's inside a folded row, from the row `from` on.
  chat_in(c, a) {
    const all = c.flows.inside(a.row) ?? c.rows.inside(a.row), start = a.from == null ? 0 : (all?.findIndex((r) => r.id === a.from) ?? -1);
    if (!all || start < 0) throw no("changed");
    let end = start, size = 0;
    while (end < all.length && end - start < INSIDE) {
      size += Buffer.byteLength(JSON.stringify(all[end]));
      if (size > BYTES && end > start) break;
      end++;
    }
    const rows = all.slice(start, end);
    return { row: a.row, rows: placed(c, rows, a.spots), more: all[end]?.id ?? null, beside: c.rows.beside(rows) };
  },
  // The last words a turn ended with.
  chat_last(c, a) {
    const r = c.rows.rows.findLast((x) => x.k === "answer");
    return r ? { conv: a.conv, row: r.id, text: r.text, more: r.more ?? 0, masked: r.masked ?? [], at: r.at } : { none: "empty" };
  },
  // What a tap opens, and finding words. spots and who are the worker's: chatopen.js, chatfind.js. `opened` in an answer is
  // for the worker alone.
  chat_step: (c, { step, part, from, show, spots }) => open(c, { step, part, from, show, spots }),
  chat_text: (c, { row, from, show }) => restOf(c, { row, from, show }),
  chat_find: (c, { words, from, who }) => find(c, { words, from, who }),

  // For the worker alone: where the agent was when this row came, or is now without one, and where it began.
  folders(c, { row }) {
    const at = row == null ? c.rows : c.rows.placeOf(row);
    return { now: at?.folder ?? null, began: c.rows.began, branch: at?.branch ?? null };
  },
  // For the worker alone: its end, with the words open (chatend.js).
  tail: (c, { conv }) => tailOf(c, conv.slice(0, conv.indexOf(":"))),
  // A picture (chatopen.js). It's open from then on, whatever becomes of the conversation, until PIECES.close.
  async picture(c, { pic, show }, _whole, reader) {
    const { pictures } = reader;
    if (pictures.size >= PICTURES) throw no("busy");
    const n = (reader.opened = (reader.opened ?? 0) + 1);
    pictures.set(n, { close() {} }); // its place, while it's looked for
    try {
      const p = await picture(c, { pic, show });
      pictures.set(n, p);
      return { n, head: p.head, at: p.at, own: p.own, sent: p.sent, opened: p.opened };
    } catch (e) { pictures.delete(n); throw e; }
  },
};
// Of an open picture, by its number: these need no conversation.
const PIECES = {
  async read(reader, { n, at, most }) {
    const p = reader.pictures.get(n);
    if (!p?.read) throw no("failed");
    return Buffer.from(await p.read(at, most)).toString("base64");
  },
  check(reader, { n }) {
    const p = reader.pictures.get(n);
    if (!p?.check) throw no("failed");
    return p.check();
  },
  // The same picture as it goes to the phone (smaller.js): what's said of it. From then on the bytes are those.
  async fit(reader, { n, most }) {
    const p = reader.pictures.get(n);
    if (!p?.read) throw no("failed");
    const { head, read, close } = await fit({ size: p.head.size, read: p.read }, most, reader.home);
    if (!read) return head;
    if (reader.pictures.get(n) !== p) { close(); throw no("failed"); } // the phone stopped it meanwhile
    p.close();
    reader.pictures.set(n, { read, close, check: () => null });
    return head;
  },
  close(reader, { n }) { const p = reader.pictures.get(n); reader.pictures.delete(n); p?.close(); return true; },
};

// The process's own end of the line.
function run({ home, limits, times }) {
  try { os.setPriority(0, 5); } catch {}
  const say = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
  let going = false;
  const end = (code) => { if (going) return; going = true; process.stdout.write("", () => process.exit(code)); };
  // An error's own words may hold what was read, so only its kind and its place are said.
  const place = (e) => `${e?.name ?? "Error"} ${/chat\w+\.js:\d+/.exec(String(e?.stack))?.[0] ?? ""}`.trim();
  const bad = (e) => { try { say({ log: `reading conversations ended: ${place(e)}` }); } catch {} end(1); };
  process.on("uncaughtException", bad).on("unhandledRejection", bad);
  process.stdout.on("error", () => process.exit(0));
  tidy(home);
  const reader = new Reader({ home, say, end, limits, times });
  // Each question begins by itself, so what one does in one go is never mixed with another's.
  lines(process.stdin, (m) => setImmediate(answer, m));
  async function answer({ id, what, args }) {
    try { say({ id, ok: (await reader.ask(what, args ?? {})) ?? null }); } catch (e) {
      if (!e?.word) say({ log: `${String(what).slice(0, 20)} failed: ${place(e)}` });
      say({ id, error: e?.word ?? "failed", speaks: e?.speaks });
    }
  }
  process.stdin.on("end", () => process.exit(0)).on("error", () => process.exit(0)); // the worker is gone
}

// Each whole line of a stream, as what its JSON says.
function lines(stream, fn) {
  let half = [];
  stream.on("data", (b) => {
    let from = 0, end;
    while ((end = b.indexOf(10, from)) >= 0) {
      const text = Buffer.concat([...half, b.subarray(from, end)]).toString("utf8");
      half = [];
      from = end + 1;
      let m;
      try { m = JSON.parse(text); } catch { continue; }
      fn(m);
    }
    if (from < b.length) half.push(b.subarray(from));
  });
}

// --- the worker's side ---

export class Reading {
  // home: whose conversations. log(…): worker.log. limits: { longest, retry, bar } and those of Reader, times: of chatfile.js, for a test.
  // went(conv, folders): where a conversation ran, by its file, said before whatever came of it.
  constructor({ home, log = () => {}, went = () => {}, node = process.execPath, limits = {}, times = {} }) {
    Object.assign(this, { home, log, went, node, limits, times, longest: limits.longest ?? LONGEST, retry: limits.retry ?? RETRY, bar: limits.bar ?? BAR, fails: 0 });
    this.child = null;
    this.waiting = new Map(); // id -> { yes, not, timer }
    this.followers = new Map(); // conv -> Set of fn
    this.known = new Map();     // conv -> what was said of it last, for every later question
    this.barred = new Map();    // conv -> { until, times, timer }: the process had to be ended over it
    this.ids = 0;
  }

  // args.known: { by, folder, held, hold }, what the worker knows of the conversation (Chat). It's kept: whoever asks without
  // it means the same. The answer to a question, or an error with a word: not_there, unreadable, node, busy, or failed when the process ended
  // over it. The next question starts a fresh one, only the conversation it had to be ended over is `failed` at once for a while.
  ask(what, args) {
    if (this.over) return Promise.reject(no("failed"));
    if (this.waiting.size >= PLENTY) return Promise.reject(no("busy"));
    if (args.known) {
      args = { ...args, known: { ...this.known.get(args.conv), ...args.known } }; // a question may say only a part of it
      this.known.delete(args.conv);
      this.known.set(args.conv, args.known);
      if (this.known.size > KNOWN) this.known.delete(this.known.keys().next().value);
    } else if (this.known.has(args.conv)) args = { ...args, known: this.known.get(args.conv) };
    if (this.barred.get(args.conv)?.until > Date.now()) return Promise.reject(no("failed"));
    // Said each time: when somebody began to follow, the file may not have been there yet.
    if (what === "chat" && this.followers.has(args.conv)) args = { ...args, follow: true };
    return new Promise((yes, not) => this.send({ what, args, yes, not }));
  }
  send(q) {
    const child = this.start(), id = ++this.ids, { what, args } = q;
    if (!child) return q.not(no("failed"));
    const timer = setTimeout(() => { this.log(`reading conversations: ${what} took over ${Math.round(this.longest / 1000)} s`); child.stuckIn = this.stuck(args.conv); this.kill(child); }, this.longest);
    this.waiting.set(id, { ...q, timer });
    child.stdin.write(`${JSON.stringify({ id, what, args })}\n`);
  }

  // Where the agent was at this row (null: where it is now): { now, began, branch }, whole paths. Never for a phone.
  async folders(conv, row = null) { const { now, began, branch } = await this.ask("folders", { conv, row }); return { now, began, branch }; }

  // A picture of a conversation, as bytes.js takes it: { head, at, own, sent, fit(most), read(at, most), check(), close() }. fit(): made
  // for a screen with `most` pixels on its long side, or null for as it is; answers what's said of it then. at: where it lies on
  // the disk, or null, own: in the agent's own folder for it; that stays inside the Mac, too. Four at most are open, a fifth is `busy`; each until close().
  async picture({ conv, pic, show = false, known, read }) {
    const { n, head, at, own, sent, opened } = await this.ask("picture", { conv, pic, show, ...(known && { known }), ...(read && { read }) }), child = this.child;
    let open = true;
    const of = (what, args) => (open && child && this.child === child ? this.ask(what, { n, ...args }) : Promise.reject(no("failed"))); // it went with its process
    return {
      head, at, own, sent, opened,
      fit: (most) => of("fit", { most }),
      read: async (from, most) => Buffer.from(await of("read", { at: from, most }), "base64"),
      check: () => of("check"),
      close: () => { const p = of("close").then(() => {}, () => {}); open = false; return p; },
    };
  }

  // fn(n) after each change of conv, until what this answers is called; n: its number now, or null when that can't be said
  // (it's gone, or read by a fresh process). Whoever follows asks for what changed.
  follow(conv, fn) {
    const all = this.followers.get(conv) ?? new Set(), one = (n) => fn(n);
    this.followers.set(conv, all);
    all.add(one);
    if (all.size === 1) this.ask("chat", { conv, most: 1, follow: true }).catch(() => {});
    return () => {
      if (!all.delete(one) || all.size || this.followers.get(conv) !== all) return;
      this.followers.delete(conv);
      if (this.child) this.ask("leave", { conv }).catch(() => {});
    };
  }

  start() {
    if (this.child) return this.child;
    let child;
    try {
      // Nothing of the worker's own surroundings goes along, and what it might print of an error is thrown away.
      child = spawn(this.node, ["--expose-gc", fileURLToPath(import.meta.url), FLAG, JSON.stringify({ home: this.home, limits: this.limits, times: this.times })], { stdio: ["pipe", "pipe", "ignore"], env: { HOME: this.home }, cwd: "/" });
    } catch (e) { this.log("reading conversations can't start:", String(e?.code ?? "")); return null; }
    this.child = child;
    this.on = null;
    this.began = this.heard = Date.now();
    child.stdin.on("error", () => {});
    child.on("error", (e) => { this.log("reading conversations can't start:", String(e?.code ?? "")); this.gone(child); });
    child.on("exit", (code, signal) => { if (code) this.log(`reading conversations ended with ${code}`); else if (signal && !this.over) this.log(`reading conversations ended by ${signal}`); this.gone(child, code === 0); });
    lines(child.stdout, (m) => {
      if (this.child !== child) return;
      this.heard = Date.now();
      if (m.on !== undefined) { this.on = m.on; return; }
      if (m.log) return this.log(m.log);
      if (m.event === "went") { try { this.went(m.conv, m.folders); } catch (e) { this.log("where a conversation went on:", String(e?.stack ?? e)); } return; }
      if (m.event === "changed") { for (const fn of this.followers.get(m.conv) ?? []) this.call(fn, m.n); return; }
      const w = this.waiting.get(m.id);
      if (!w) return;
      this.waiting.delete(m.id);
      clearTimeout(w.timer);
      if (m.error) w.not(Object.assign(no(m.error), m.speaks && { speaks: m.speaks })); else w.yes(m.ok);
    });
    return child;
  }
  call(fn, n = null) { try { fn(n); } catch (e) { this.log("a changed conversation:", String(e?.stack ?? e)); } }
  kill(child) { child.kill("SIGKILL"); this.gone(child); }
  // A question about conv took too long: which conversation is it that never ends? When nothing at all
  // was heard for a while the process is stuck, in the one whose turn it was, and that may be another one. That one isn't read for a while, so the others needn't wait for it again.
  stuck(conv) {
    const over = (Date.now() - this.heard > this.longest / 10 ? this.on : null) ?? conv;
    if (over !== undefined) this.rest(over);
    return over;
  }
  rest(conv) {
    const had = this.barred.get(conv), times = had && Date.now() - had.until < 60 * this.bar ? had.times + 1 : 0, ms = this.bar * Math.min(60, 2 ** times);
    clearTimeout(had?.timer);
    this.barred.delete(conv);
    this.log(`one conversation isn't read for ${Math.round(ms / 1000)} s`);
    this.barred.set(conv, { until: Date.now() + ms, times, timer: setTimeout(() => this.again(conv), ms + 5) });
    if (this.barred.size > KNOWN) { const [first, { timer }] = this.barred.entries().next().value; clearTimeout(timer); this.barred.delete(first); }
  }
  // Whoever follows it asks for what changed.
  again(conv) {
    const all = this.followers.get(conv);
    if (!all) return;
    this.ask("chat", { conv, most: 1, follow: true }).catch(() => {});
    for (const fn of all) this.call(fn);
  }
  // rested: it ended because nobody asked. What was asked in that very moment is asked of a fresh one, once. So is what was asked
  // of the others when it was ended over one conversation, but nothing of an open picture: that went with the process.
  gone(child, rested = false) {
    if (this.child !== child) return;
    const over = child.stuckIn;
    this.child = null;
    const asked = [...this.waiting.values()];
    this.waiting.clear();
    for (const q of asked) {
      clearTimeout(q.timer);
      if ((rested || (over !== undefined && q.args.conv !== undefined && q.args.conv !== over)) && !q.again && !this.over) this.send({ ...q, again: true }); else q.not(no("failed"));
    }
    // What's followed goes on in a fresh one. Its numbers are new, so whoever follows gets the newest end. A file that ends
    // one after the other is tried more and more rarely; one that's barred for it doesn't keep the others waiting.
    this.fails = over !== undefined ? 1 : Date.now() - this.began > REST ? 0 : this.fails + 1;
    if (this.over || !this.followers.size) return;
    clearTimeout(this.later);
    this.later = setTimeout(() => {
      for (const conv of [...this.followers.keys()]) this.again(conv);
    }, Math.min(REST, this.retry * 2 ** (this.fails - 1)));
  }
  stop() {
    this.over = true;
    clearTimeout(this.later);
    for (const { timer } of this.barred.values()) clearTimeout(timer);
    this.followers.clear();
    if (this.child) this.kill(this.child);
  }
}

if (process.argv[2] === FLAG && process.argv[1]?.endsWith("chatread.js")) run(JSON.parse(process.argv[3]));
