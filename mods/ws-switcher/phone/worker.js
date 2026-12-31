// The Mac's part for phones: who may come in, the code that adds one, the open lines, what's on or off. main.js runs it
// in the desktop login; everything that reaches outside it (the clock, the asking, Tailscale, notifications, the paths)
// comes in through `d`, so a test can stand in for all of it.
//
// A phone is known by the key SSH let in: sshd starts `line` with the id from that key's line, and each id has a socket
// of its own here. Both are made on the Mac, so a phone never says who it is.
//
// look() runs each second and is what keeps everything true, whoever changed it: the switch, the experiment, the list
// (the command writes it too), and authorized_keys (a person may edit it). see() runs every 10 seconds, and
// asks what's around at each while somebody needs the answer, else each minute (needed()).
//
// A phone comes in over Tailscale, and from one home network while the person's switch for that is on and this Mac is in it
// (home.json, homenet.js). Then that network's range stands in the phones' entries in authorized_keys. weigh() decides it.

import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Book, write, onList, cleanName, freeName } from "./book.js";
import { change, lookBack, lineFor, ours, look as lookAt, entryOf, entriesIn, withRange, opened, textOf, FROM } from "./keysfile.js";
import { readNetworks, judge, inside } from "./homenet.js";
import { newId, oneTimeKey, codeText, p256 } from "./code.js";
import { qr } from "./qr.js";
import { Line, CALL, callOf } from "./line.js";
import { Left } from "./left.js";
import { Reads } from "./reads.js";
import { Lives } from "./live.js";
import { Closing } from "./close.js";
import { Renaming } from "./rename.js";
import { Fits } from "./fit.js";
import { Trial, isTrial } from "./trial.js";
import { Decides } from "./decide.js";
import { Hands } from "./hands.js";
import { AwayCalls } from "./away.js";
import { Did } from "./did.js";
import { Looked } from "./looked.js";
import { openNow } from "./opennow.js";
import { SetCalls } from "./setcalls.js";
import { Starts } from "./starts.js";
import { Start } from "./start.js";
import { GoesOn } from "./goeson.js";
import { PicPut } from "./picput.js";
import { CardPut } from "./cardput.js";
import { CardStarts } from "./cardstarts.js";
import { Steps } from "./steps.js";
import { Writing } from "./writing.js";
import { Backs } from "./back.js";
import { Owes } from "./owes.js";
import { CardRuns } from "./cardrun.js";
import { SpecStarts } from "./specstart.js";
import { Handing } from "./handing.js";
import { Making } from "./making.js";
import { Beside } from "./beside.js";
import { NewWs } from "./newws.js";
import { Does } from "./does.js";
import { Autos } from "./autos.js";
import { Buttons } from "./buttons.js";
import { ButtonRun } from "./buttonrun.js";
import { Listens } from "./listens.js";
import { FileSave } from "./filesave.js";
import { Longs } from "./longs.js";
import { CardOwed } from "./cardowed.js";
import { PrMerge } from "./prmerge.js";
import { GitDo } from "./gitdo.js";
import { PrOpen } from "./propen.js";
import { Remotes } from "./remotes.js";
import { Trees } from "./trees.js";
import { Pulls } from "./prs.js";
import { Trouble } from "./trouble.js";
import { Reads1 } from "./reads1.js";
import { Tasks } from "./tasks.js";
import { AlwaysChat } from "./alwayschat.js";
import { AgentNumbers } from "./numbers.js";
import { Compacts } from "./compact.js";
import { Plans } from "./plans.js";
import { SliceBack } from "./sliceback.js";
import { signedBy } from "./startsig.js";
import { Outages, EVERY } from "./around.js";
import { Alerts } from "./alerts.js";
import { oneLook } from "./onelook.js";
import { SameFile } from "./samefile.js";
import { parseSettings, experimentOn } from "../settingsfacts.js";

export const CODE_FOR = 300000; // a code ends after 5 minutes
const KEYS = 30000;             // from the scan until the phone's keys are here, whatever else it sends
const GONE = 1000;              // how long a phone's line has to be missing, in a file nobody is writing
const EMPTY = 10000;            // how long authorized_keys has to be empty or gone before the phones on the list are cut off
const CONFIRM = 90000;          // how long a phone that was added has to come in with its own key
const LINES = 8;                // open lines of one phone
const NETWORK = 3000;           // how often the networks are looked at while nothing seems to have changed
const WATCHED = 5000;           // the same while macOS itself says when they change (watchNetwork()): should it ever fall silent, another network is still noticed within 15 seconds
const IDLE = 30000;             // the same while the home network is switched off: only the page shows them then
const WHOLE = 5000;             // how long a network just joined may take to say which one it is
const DEAF = 10000;             // how long there may be no answer about the networks before home is closed
const TRIES = 4;                // how often a look waits 25 ms for another program that holds the lock: it has lines to end
const HELD = 10000;             // how long another program may hold it before the page says that authorized_keys can't be changed
const LISTED = 10000;           // how often it's looked which workspaces there are and which are on, while nobody needs it
const ASKED = 60000;            // how long after the page asked what's around is still looked at each time: it asks each 30 seconds
const BEAT = 10000;             // state.json is written at least this often: the page takes an older one for a stopped worker

const said = (e) => e?.code ?? String(e?.message ?? e);

export class Worker {
  // d: { dir, keysFile, settingsFile, user, port, hostKey(), ask({ signal }), around(all), every, notify(title, body, group), awake,
  //      now, log, build, from, confirm, silence, crash, network: { key(), look() } (around.js; without it there's no home network),
  //      ranges (what a home network has to be in, for a test) } what reads.js takes: { home, appHome, socket(), bin, node, linger },
  //      and what alerts.js takes: { own, google }
  constructor(d) {
    this.d = { now: Date.now, log() {}, notify() {}, port: 22, from: FROM, confirm: CONFIRM, every: EVERY, ...d };
    this.book = new Book(d.dir, d.ranges);
    this.net = null;          // the home network's range while phones may come in from it
    this.home = { open: false, hand: [], free: new Set(), turn: 0, looking: false, lost: false }; // open, hand: what the entries say. free: phones that are let in as sshd does. looking, lost: weigh()
    this.lines = new Map();   // phone id -> Set of Line
    this.last = new Map();    // phone id -> when it last connected, not written down yet
    this.homes = new Map();    // phone id -> the home network's range that its last hello named, or null, not written down yet
    this.socks = new Map();   // id -> { server, ready }
    this.codes = new Map();   // code id -> the codes whose line is in authorized_keys
    this.pending = new Map(); // phone id -> { until, code }: added, but not in with its own key yet
    this.code = null;         // what the page shows of the newest code
    this.missed = new Map();  // phones whose line is missing: id -> { at, stamp }, since when and in which file
    this.emptySince = null;   // since when authorized_keys has been empty or gone, with a phone on the list
    this.emptied = false;     // it has been so for long enough: no phone is let in
    this.trouble = { list: null, keys: null, update: null, switches: null };
    this.held = null;         // since when another program has held the lock, at each look that needed it
    this.begun = false;       // start() has looked at the networks and the entries: only then weigh() may close anything
    this.ready = new Promise((r) => { this.begin = r; });
    this.experiment = false;
    this.unread = 0;
    this.things = { tailscale: { state: "off", ends: null, address: null }, remoteLogin: { on: false, allowed: true }, plugged: false };
    this.same = new SameFile();
    this.listedAt = -Infinity; // when it was last looked which workspaces are on
    this.wantsAwake = false;   // Keep awake, as of then
    this.wholeAt = this.askedAt = -Infinity; // when all of what's around was last asked, and when the page last wanted it
    this.again = false;       // the last such look has no answer, or none from Tailscale
    this.reads = new Reads({ home: path.resolve(d.dir, "../.."), appHome: path.resolve(d.dir, "../../.config/herdr-app"), socket: () => null, node: process.execPath, bin: fileURLToPath(new URL("../bin/herdr-ws-spec", import.meta.url)), ...d, options: () => this.book.options(), log: this.d.log });
    this.reads.homes.keep = (found) => { try { this.book.keep(found); } catch {} }; // what one that's off was seen to have, tried again
    this.gate = this.reads.gate.add("hello", "none", (phone) => this.hello(phone)); // the only way to an answer
    const socket = () => this.reads.engine.socket(), typing = () => this.trial.typing();
    this.trial = new Trial({ socket, file: this.book.file("engine.json"), left: () => [...this.reads.engine.terminals.values()].filter(isTrial).map((t) => t.id), log: this.d.log });
    const fits = new Fits({ socket, typing, file: this.book.file("fitted.json"), log: this.d.log, ...(d.desk ? { desk: d.desk } : {}) });
    this.lives = new Lives({ gate: this.gate, socket, typing, fits, trial: this.trial, reports: (id) => this.reads.engine.reports(id), questions: (id) => this.reads.engine.questions(id), chat: this.reads.chatlive, did: (x) => { if (!x.run) this.did.session(x); /* a run that was stopped has its line in looked.json */ this.alerts.did(x); this.d.did?.(x); }, refuses: (id) => this.refuse(id), colorsFile: this.book.file("colors.json"), now: this.d.now, log: this.d.log });
    this.reads.chatlive.lives = this.lives;
    this.closing = new Closing({ reads: this.reads, lives: this.lives, refuses: (id) => this.refuse(id), socket, did: (x) => this.lives.did(x), now: this.d.now, log: this.d.log });
    new Renaming({ reads: this.reads, lives: this.lives, refuses: (id) => this.refuse(id), socket, log: this.d.log });
    this.did = new Did({ file: this.book.file("did.json"), homes: this.reads.homes, sessionOf: (id) => this.reads.sessions.named(id), cardOf: (ws, name) => { const now = this.reads.gate.look(), def = now.on.find((d) => d.id === ws); return def ? this.reads.cards.named(def, now, name)?.card ?? null : null; }, now: this.d.now, log: this.d.log, later: d.didLater });
    this.gate.looked = this.looked = new Looked({ file: this.book.file("looked.json"), homes: this.reads.homes, now: this.d.now, log: this.d.log });
    this.decides = new Decides({ reads: this.reads, home: this.reads.papers.home, bin: this.reads.papers.bin, node: this.reads.papers.node, pathFile: this.book.file("path"), refuses: (id) => this.refuse(id), did: (x) => this.did.counted(x), log: this.d.log, ...(d.decideWait ? { wait: d.decideWait } : {}) });
    new Hands({ reads: this.reads });
    new AwayCalls({ reads: this.reads, did: (x) => this.did.away(x) });
    this.settings = new SetCalls({ reads: this.reads, dir: d.dir, node: this.reads.papers.node, book: this.book, phones: () => this.book.phones(), refuses: (id) => this.refuse(id), now: this.d.now, log: this.d.log, ...d.settings });
    this.starts = new Starts({ reads: this.reads, home: this.reads.home, appHome: path.resolve(d.dir, "../../.config/herdr-app"), log: this.d.log, last: (phone, ws) => this.starting.last(phone, ws) });
    this.starting = new Start({ reads: this.reads, starts: this.starts, presses: this.settings.sets.presses, used: (n) => Boolean(this.settings.accounts.pressed(n)), socket, book: this.book, dir: d.dir, refuses: (id) => this.refuse(id), chat: this.reads.chatlive, now: this.d.now, log: this.d.log, ...d.starting });
    this.starting.verify = signedBy(this.book);
    this.reads.engine.signed = (phone, act, ws) => { const x = this.settings.sets.presses.of({ phone, act }); return x?.what === "start" && x.ws === ws && !["no", "void"].includes(x.state) && this.starting.parts(x)?.asks === "never"; };
    this.starting.shut = (id, made) => this.closing.shut(id, made);
    this.goesOn = new GoesOn({ reads: this.reads, starts: this.starts, start: this.starting, home: this.reads.home, log: this.d.log });
    this.cardStarts = new CardStarts({ reads: this.reads, starts: this.starts, goesOn: this.goesOn, home: this.reads.home, appHome: this.starts.appHome, log: this.d.log });
    this.pictures = new PicPut({ gate: this.gate, dir: this.book.file("pictures"), now: this.d.now, log: this.d.log, ...d.pictures });
    this.lives.pictures = this.starting.pictures = this.reads.chats.pictures = this.pictures; // who hands them to an agent, and who shows them again
    const cardPut = new CardPut({ reads: this.reads, refuses: (id) => this.refuse(id) }), did = (x) => this.did.card(x);
    new Steps({ reads: this.reads, put: cardPut, pictures: this.pictures, did, now: this.d.now });
    this.writing = new Writing({ reads: this.reads, put: cardPut, starts: this.starts, did: this.did, refuses: (id) => this.refuse(id), phones: () => this.book.phones(), file: this.book.file("makes.jsonl"), now: this.d.now, log: this.d.log });
    this.backs = new Backs({ reads: this.reads, lives: this.lives, pictures: this.pictures, put: cardPut, folders: (def) => this.starts.folders(def), socket, refuses: (id) => this.refuse(id), file: this.book.file("backs.json"), did, now: this.d.now, log: this.d.log, ...d.backs });
    this.closing.backs = this.backs;
    this.starting.adds = (ws, sum) => this.backs.adds(ws, sum);
    this.starting.locks = { whose: (ws, sum) => this.backs.whose(ws, sum), take: (ws, card, token) => this.cardStarts.lock(ws, card, token) };
    // What the Mac owes a card is written also after its phone was removed or its workspace switched off: its agent runs.
    this.owes = this.starting.owes = new Owes({
      file: this.book.file("owes.json"), put: new CardPut({ reads: this.reads, refuses: () => null }), once: (args) => this.cardStarts.once(args), terminal: (o) => this.starting.terminal(o), none: (o) => ["no", "void"].includes(this.settings.sets.presses.of(o)?.state), running: () => this.reads.engine.state === "running",
      live: (id) => Boolean(this.reads.engine.terminals.get(id)?.live), borrow: (fn) => this.reads.borrow(fn), now: this.d.now, log: this.d.log, ...d.owes,
    });
    this.cardRuns = new CardRuns({ reads: this.reads, start: this.starting, cards: this.cardStarts, owes: this.owes, shell: d.starting?.shell ?? os.userInfo().shell, home: this.reads.home, log: this.d.log, ...d.cardRuns });
    const its = { reads: this.reads, starts: this.starts, start: this.starting, home: this.reads.home, appHome: this.starts.appHome, log: this.d.log };
    new SpecStarts({ ...its, goesOn: this.goesOn, cards: this.cardStarts, shell: d.starting?.shell ?? os.userInfo().shell, ...d.specStarts });
    new Handing(its);
    new Making(its);
    this.beside = new Beside(its);
    this.newWs = new NewWs({ ...its, beside: this.beside, presses: this.settings.sets.presses, book: this.book, dir: d.dir, refuses: (id) => this.refuse(id), used: (n) => Boolean(this.settings.accounts.pressed(n)), now: this.d.now });
    this.does = new Does({ gate: this.gate, presses: this.settings.sets.presses, book: this.book, dir: d.dir, refuses: (id) => this.refuse(id), used: (n) => Boolean(this.settings.accounts.pressed(n)), now: this.d.now, log: this.d.log });
    this.autos = new Autos({ reads: this.reads, does: this.does, home: this.reads.home, starts: this.starts, now: this.d.now, log: this.d.log, ...d.autos });
    this.buttons = new Buttons({ reads: this.reads, starts: this.starts, home: this.reads.home, now: this.d.now, log: this.d.log });
    this.buttonRun = new ButtonRun({ reads: this.reads, does: this.does, buttons: this.buttons, texts: this.autos.texts, lock: (ws, name) => this.cardStarts.lock(ws, name), script: fileURLToPath(new URL("../runbutton.sh", import.meta.url)), home: this.reads.home, now: this.d.now, log: this.d.log, ...d.buttons });
    this.looked.after = (things) => this.autos.texts.tidy(things);
    this.listens = new Listens({ reads: this.reads, does: this.does, dir: d.dir, home: this.reads.home, now: this.d.now, log: this.d.log, ...d.listen });
    this.fileSave = new FileSave({ reads: this.reads, does: this.does, before: this.settings.changes.before, dir: d.dir, now: this.d.now, log: this.d.log, ...d.fileSave });
    this.remotes = new Remotes({ files: this.reads.files, home: this.reads.home, dir: d.dir });
    this.longs = new Longs({ gate: this.gate, does: this.does, remotes: this.remotes, dir: d.dir, home: this.reads.home, log: this.d.log, ...d.longs });
    this.longs.after = (ws, keys) => { this.trees.again(ws); this.reads.changes.done(ws, keys.filter((k) => k.startsWith("git:")).map((k) => k.slice(4))); };
    this.trees = new Trees({ hand: (...a) => this.troubles?.hand(...a) ?? null, reads: this.reads, remotes: this.remotes, longs: this.longs, does: this.does, socket, dir: d.dir, home: this.reads.home, now: this.d.now, log: this.d.log, ...d.trees });
    this.starting.leaves = this.buttonRun.goes = (at) => this.trees.leaves(at);
    this.cardOwed = new CardOwed({ reads: this.reads, put: this.owes.put, log: this.d.log }); // what a merge or a new pull request leaves to be written on a card
    this.pulls = new Pulls({ reads: this.reads, remotes: this.remotes, longs: this.longs, home: this.reads.home, dir: d.dir, agents: (top) => this.gitDo?.agents(top) ?? { agents: [], unsure: true }, hand: async (ws, phone, what) => this.troubles?.hand(ws, phone, what) ?? null, now: this.d.now, log: this.d.log, ...d.pulls });
    this.merges = new PrMerge({ reads: this.reads, does: this.does, longs: this.longs, remotes: this.remotes, pulls: this.pulls, cardOwed: this.cardOwed, home: this.reads.home, dir: d.dir, log: this.d.log });
    this.gitDo = new GitDo({ reads: this.reads, does: this.does, longs: this.longs, dir: d.dir, home: this.reads.home, hand: async (...a) => (await this.troubles?.hand(...a)) ?? null, now: this.d.now, log: this.d.log });
    this.prOpen = new PrOpen({ reads: this.reads, does: this.does, longs: this.longs, git: this.gitDo, owed: this.cardOwed, pulls: this.pulls, runs: this.autos.runs, dir: d.dir, home: this.reads.home, now: this.d.now, log: this.d.log });
    this.troubles = this.starting.troubles = new Trouble({ reads: this.reads, home: this.reads.home, pulls: this.pulls, remotes: this.remotes, starts: this.starts, picks: (who, name) => this.cardStarts.picks(who, name), does: this.does, lives: this.lives, start: this.starting, longs: this.longs, trees: this.trees, now: this.d.now, log: this.d.log }); // who has a pull request's or a checkout's trouble in hand: troubles.hand()
    new Reads1({ gate: this.gate, reads: this.reads, does: this.does, rows: (ws) => this.settings.accounts.rows(ws), now: this.d.now, log: this.d.log });
    this.tasks = new Tasks({ reads: this.reads, does: this.does, starts: this.starts, home: this.reads.home, log: this.d.log, ...d.tasks });
    this.chats = new AlwaysChat({ reads: this.reads, does: this.does, tasks: this.tasks, home: this.reads.home });
    this.agentNumbers = new AgentNumbers({ reads: this.reads, home: this.reads.home, node: this.reads.papers.node, now: this.d.now, log: this.d.log, ...d.numbers });
    this.plans = new Plans({ reads: this.reads, home: this.reads.home, dir: d.dir, now: this.d.now, log: this.d.log, ...d.plans });
    this.compacts = new Compacts({ reads: this.reads, lives: this.lives, now: this.d.now, log: this.d.log });
    new SliceBack({ reads: this.reads, cards: this.cardStarts, refuses: (id) => this.refuse(id), did: (x) => this.did.board(x), log: this.d.log });
    this.reads.board.startingOf = (ws, name) => this.cardStarts.starting(ws, name);
    this.reads.board.owed = (ws, name) => this.owes.on(ws, name);
    this.alerts = new Alerts({ file: this.book.file("alerts.json"), home: this.reads.papers.home, own: d.own, google: d.google, reads: this.reads, lives: this.lives, phones: () => this.book.phones(), refuses: (id) => this.bars(id), linesOf: (id) => this.lines.get(id), always: this.tasks.from, now: this.d.now, log: this.d.log, ...(d.desk ? { desk: d.desk } : {}), ...d.alerts });
    this.left = new Left({ dir: d.dir, log: this.d.log, ...d.left });
    this.quit = null;         // set once it has to end: the exit code
  }

  // --- its start and its end ---

  async start() {
    fs.mkdirSync(this.book.file("run"), { recursive: true, mode: 0o700 });
    fs.chmodSync(this.book.file("run"), 0o700);
    for (const n of fs.readdirSync(this.book.file("run"))) fs.rmSync(this.book.file(`run/${n}`), { force: true });
    this.lookBack();
    let told = {};
    try { told = JSON.parse(fs.readFileSync(this.book.file("state.json"), "utf8")).told ?? {}; } catch {}
    this.outages = new Outages(this.d.now(), told);
    // A phone that was being added when the last worker ended never came in with its own key: it isn't one.
    try { if (this.book.phones().some((p) => !p.confirmed && !p.removed)) this.book.change((l) => l.filter((p) => p.confirmed || p.removed)); } catch {}
    this.did.start();
    this.writing.start();
    this.looked.start();
    this.alerts.start();
    this.decides.look();
    this.nameMac();
    await this.newWs.start(); // before the presses that were begun are judged
    await this.settings.start();
    this.autos.start();
    this.longs.start();
    this.fileSave.start(); // it waits for disks, so nobody waits for it
    this.starting.look();
    this.backs.start();
    await this.listen("control", (s) => this.command(s));
    if (this.d.network) { // before see(), which may wait for Tailscale: a phone at home would hear meanwhile that it's shut
      await this.seeNetwork();
      const h = this.book.home(); // in no network it stays as the entries say: nobody can reach this Mac there
      try { if (h && !this.deaf && !judge(this.found, h).now && this.entries().some((x) => x.nets.includes(h.net))) this.net = h.net; } catch {}
    }
    this.begun = true;
    this.begin();
    await this.see(); // before look(), so the page doesn't read for a moment that everything is off
    this.look();
  }

  // Which Mac this is, by the key its Remote Login shows: a phone names it in what it signs, and herdr-ws-spec looks here.
  // From the same source as the code, and tried again at each see() until there is one.
  nameMac() {
    if (this.named) return;
    this.named = true;
    Promise.resolve(this.d.hostKey?.()).then((k) => {
      const key = String(k ?? "").trim();
      if (!key) { this.named = false; return; }
      const file = this.book.file("hostkey"), was = (() => { try { return fs.readFileSync(file, "utf8"); } catch { return null; } })();
      if (was !== `${key}\n`) write(file, `${key}\n`);
    }).catch((e) => { this.named = false; this.d.log("this Mac's key:", said(e)); });
  }

  // why: "off" is what a phone hears from now on; null: that nothing runs. Done once every size is given back.
  async stop(why = null) {
    this.stopped = true;
    const back = this.lives.stop();
    this.closeAll(why ?? "not-running", why);
    this.noteLast(); // what a phone was told a moment ago would go with this process
    this.closeSocket("control");
    this.did.stop();
    this.looked.stop();
    const alerts = this.alerts.stop(why === "off");
    this.plans.stop();
    this.settings.stop();
    this.starting.stop();
    this.newWs.stop();
    this.owes.stop();
    this.backs.stop();
    this.agentNumbers.stop();
    this.compacts.stop();
    this.listens.stop();
    this.longs.stop();
    this.trees.stop();
    this.pulls.stop();
    this.reads.stop();
    this.left.stop();
    this.netWatch?.end();
    this.netWatch = null;
    this.d.awake?.set(false);
    await back;
    await alerts;
  }

  // --- looking ---

  // Whether anyone may come in now, checked at each new line and each call.
  open() { return !this.stopped && this.book.on() && this.experiment && !this.trouble.list; }

  look() { oneLook(!this.reads.on, () => this.lookNow()); }
  lookNow() {
    if (this.stopped) return;
    const now = this.d.now();
    this.lookBack();
    if (!this.book.on()) { this.d.log("turned off"); this.quit = 0; this.stop("off"); return; }
    this.readExperiment();
    const held = this.held;
    this.held = null; // set again below when it's still so
    let list = [];
    try { list = this.book.phones(); this.trouble.list = null; } catch (e) { if (!this.trouble.list) this.d.log("the list of phones can't be read:", said(e)); this.trouble.list = said(e); }
    if (!this.experiment || this.trouble.list) this.closeAll(this.experiment ? "not-running" : "off", this.experiment ? null : "off");
    else {
      this.say(null);
      this.takenOut(list, held);
      list = this.book.phones();
      for (const [id, set] of this.lines) {
        const p = list.find((x) => x.id === id);
        for (const line of set) { if (!p || p.removed) line.cut("removed"); else if (this.emptied) line.end("not-running"); else if (line.quiet()) line.close(); }
      }
      for (const id of [...this.socks.keys()]) if (id[0] === "p" && !list.some((p) => p.id === id && !p.removed)) this.closeSocket(id);
      for (const p of list) if (!p.removed && !this.socks.has(p.id) && (p.confirmed || this.pending.has(p.id))) this.listenFor(p.id);
      for (const c of this.codes.values()) if (now >= c.end) this.endCode(c, "ended");
      for (const [id, w] of this.pending) if (now >= w.until) this.dropPending(id, w);
      this.tidy(list, held);
    }
    if (this.d.network) {
      const on = Boolean(this.book.home());
      this.watchNetwork(on, now);
      if (((this.deaf || this.unsure) && (on || Math.abs(now - this.movedAt) < DEAF || (this.deaf && Math.abs(now - this.deaf) < DEAF))) || Math.abs(now - this.netAt) >= (!on ? IDLE : this.netWatch?.on ? WATCHED : NETWORK) || this.d.network.key() !== this.netKey) this.seeNetwork().then(() => this.weigh());
      this.weigh();
    }
    this.noteLast();
    // Whoever presses something on the page or runs the command asks for a look, which is a whole one (watched()).
    const rest = !this.reads.on && !this.watched(now) && Math.abs(now - this.listedAt) < LISTED;
    if (!rest) {
      const { off, awake } = this.book.options();
      this.listedAt = now;
      this.trouble.switches = off ? null : "unread"; // then no workspace is on, and the page says so
      this.wantsAwake = awake;
    }
    this.reads.look(rest);
    if (!rest) this.beside.look();
    this.looked.look(() => openNow({ lines: this.lines, gate: this.gate, ties: this.reads.ties, phone: (id) => this.phone(id) }));
    this.lives.look();
    this.owes.look();
    this.troubles.tick();
    this.pictures.look(list); // a removed phone's go, and what's too old
    this.backs.look(rest);
    this.agentNumbers.look();
    this.tasks.look();
    this.plans.look();
    this.alerts.look();
    this.d.awake?.set(this.open() && this.things.plugged === true && this.wantsAwake);
    this.writeState();
  }

  // What another program still writes into an authorized_keys that was replaced a while ago (keysfile.js), at each look:
  // after a longer gap nothing of it is put in any more, only said. It waits for no lock: the next look does it.
  lookBack() {
    let why = null;
    try { lookBack(this.d.keysFile, this.book.lock, { now: this.d.now }); } catch (e) { if (e.held) return; why = said(e); }
    if (why && why !== this.backWhy) this.d.log("what was added to the authorized_keys from before can't be seen to:", why);
    this.backWhy = why;
  }

  // --- the home network ---

  // While the home network is on, macOS says when something of the networks changed, and the next look asks what. Without that
  // they're asked every NETWORK ms, and it's begun again after a while.
  watchNetwork(on, now) {
    if (!on) { this.netWatch?.end(); this.netWatch = null; return; }
    if (!this.d.network.watch || (this.netWatch && !(this.netWatch.over && Math.abs(now - this.watchedAt) >= IDLE))) return;
    this.watchedAt = now;
    try { this.netWatch = this.d.network.watch(() => { this.netAt = -Infinity; }); } catch (e) { this.netWatch = { over: true, end() {} }; this.d.log("watching the networks:", said(e)); }
  }
  // Asks which networks this Mac is in: at once when an address changed, and by itself, never behind Tailscale's command.
  // One that doesn't come back is no answer either, since it was asked, and the next look asks anew.
  seeNetwork() {
    return this.seeing ??= (async () => {
      const at = this.netAt = this.d.now();
      let found = null, name = null, late;
      try { const key = this.d.network.key(); if (key !== this.netKey) this.movedAt = at; this.netKey = key; const r = await Promise.race([this.d.network.look(), new Promise((done) => { late = setTimeout(done, DEAF, null); })]); if (r) { found = readNetworks(r.text, this.d.ranges); name = r.name ?? null; } } catch {}
      clearTimeout(late);
      if (found) { this.found = { ...found, name }; this.deaf = null; } else { this.found ??= null; this.deaf ??= at; }
    })().finally(() => { this.seeing = null; });
  }

  // Whether phones may come in from the home network now, and all that follows. Open lines go first: they wait for no file.
  // most: how often to wait 25 ms for another program that holds authorized_keys; the next look tries again.
  weigh(most = 0) {
    if (this.stopped || !this.begun || this.found === undefined) return;
    let h = this.book.home(), net = null;
    const now = this.d.now(), v = judge(this.found, h), was = this.net, stay = h && was === h.net ? was : null;
    const lost = Boolean(this.deaf) && Math.abs(now - this.deaf) >= DEAF; // abs: a clock that's set back makes no wait longer
    if (v.here || v.sure) this.unsure = null;
    else if (v.now) this.unsure ??= now;
    const young = Boolean(this.unsure) && Math.abs(now - this.unsure) < WHOLE;
    if (h && !lost) {
      if (v.here) net = v.here.net;
      else if (!v.now || (!v.sure && young)) net = stay;
    }
    // For the page: not known yet which network this is, and no answer for so long that nothing counts any more.
    Object.assign(this.home, { lost, looking: !lost && Boolean(this.deaf || (v.now && young)) });
    if (h) {
      const at = v.here ? { net: v.here.net, at: v.here.at } : {}, is = { ...h, ...at, name: this.found ? this.found.name : h.name };
      if (JSON.stringify(is) !== JSON.stringify(h)) try { this.book.changeHome((x) => (x && x.router === h.router && x.hw === h.hw ? is : undefined), 0); h = is; } catch {}
    }
    this.net = net;
    if (was !== net) this.d.log(net ? "phones may come in from the home network" : "phones may come in over Tailscale only");
    for (const [id, set] of this.lines) for (const line of set) if (this.shut(id, line) || (line.from === null && was && was !== net && !this.home.free.has(id))) line.end("home");
    const said = JSON.stringify(this.homeFor(h));
    if (this.homeSaid !== undefined && this.homeSaid !== said) this.reads.gate.nudge("home");
    this.homeSaid = said;
    this.setEntries(most);
  }

  how() { return { dir: this.d.dir, from: this.d.from, ranges: this.d.ranges }; }
  // The phones whose entries follow: those that came in with their own key, and removed ones, so they hear so at home too.
  homePhones() { return new Map(this.book.phones().filter((p) => p.confirmed || p.removed).map((p) => [p.id, p])); }
  entries() { return [...entriesIn(textOf(this.d.keysFile), this.homePhones(), this.how()).values()]; }
  setEntries(most) {
    const net = this.net;
    let why = null;
    try {
      const phones = this.homePhones(), look = () => entriesIn(textOf(this.d.keysFile), phones, this.how());
      let all = look();
      const wrong = () => [...all.values()].some((x) => x.nets.some((n) => n !== net));
      if (wrong()) try { change(this.d.keysFile, (text) => withRange(text, phones, net, this.how()), this.book.lock, { most, now: this.d.now }); all = look(); } catch (e) { why = said(e); }
      const rows = [...all];
      this.home.open = net ? !wrong() : rows.some(([, x]) => x.nets.some(Boolean));
      this.home.hand = rows.filter(([id, x]) => x.hand && onList(phones.get(id))).map(([id]) => id);
      this.home.free = new Set(rows.filter(([, x]) => !x.nets.length && !x.mark).map(([id]) => id));
    } catch (e) { why = said(e); if (net) this.home.open = false; }
    if (why && why !== this.home.why) this.d.log("the home network in authorized_keys:", why);
    this.home.why = why;
  }

  // Whether a line may not go on: it came neither over Tailscale nor from the home network while that's open. An SSH
  // connection from before keeps what it signed in with, so sshd's own look at the address isn't enough. A phone whose
  // entries were all changed by hand, with no mark of ours, is let in as sshd does. One that was added and hasn't come in
  // yet comes over Tailscale only, or it would be confirmed over home.
  shut(id, line) {
    if (!this.d.network || !line.from || inside(this.d.from, line.from)) return false;
    if (this.pending.has(id)) return true;
    if (this.home.free.has(id)) return false;
    return !(this.net && inside(this.net, line.from));
  }

  // What a phone is told in hello.
  homeFor(h) { return h ? { net: h.net, at: h.at, name: h.name, port: this.d.port } : null; }
  homeState() {
    const h = this.d.network ? this.book.home() : null, v = judge(this.found, h), { open, hand, looking, lost } = this.home;
    return { on: Boolean(h), router: h?.router ?? null, here: !lost && Boolean(v.here), open, now: lost ? { router: null, why: "unknown" } : v.now, hand, far: this.far(h), looking };
  }
  // Phones on the list that don't know this home network: their last hello named another one, or none. They only hear of it
  // over Tailscale, and until then never try to come in from it. The range is what they go by; a new address they find by the
  // name, where this Mac has one. Of a phone that wasn't there since a part from before this nobody knows it (undefined), so
  // nothing is said.
  far(h) {
    const knows = (p) => (this.homes.has(p.id) ? this.homes.get(p.id) : p.home);
    try { return h ? this.book.phones().filter((p) => onList(p) && knows(p) !== undefined && knows(p) !== h.net).map((p) => p.id) : []; } catch { return []; }
  }
  // Whether phones on the list get in from the home network without Tailscale, by the page's conditions (ws-settings/phonefacts.js).
  atHome(phones) {
    const h = this.homeState(), rl = this.things.remoteLogin;
    return h.on && rl.on && rl.allowed !== false && !this.emptied && h.now?.why !== "unknown" && (h.open || !h.here || h.looking) && phones.some((p) => !h.hand.includes(p.id) && !h.far.includes(p.id));
  }

  // The switch: "on" takes the network this Mac is in, "here" another one instead of the one it has, "off". "on" while
  // it's on changes nothing, and neither does "here" while it's off.
  async setHome(to) {
    const no = (why) => ({ ok: false, why }), turn = ++this.home.turn;
    if (!this.d.network) return no("none");
    const put = (fn) => { try { this.book.changeHome(fn, 40); return true; } catch (e) { this.d.log("the home network's switch:", said(e)); return false; } };
    if (to === "off") { if (!put(() => null)) return no("keys"); }
    else if (Boolean(this.book.home()) === (to === "here")) {
      await this.seeing; // one that began before the press may not know this network yet
      await this.seeNetwork();
      if (this.stopped) return no("not-running");
      const { pick, now } = this.deaf ? {} : judge(this.found, null);
      if (!pick) return no(this.deaf ? "unanswered" : now?.why ?? "none");
      // Not when the switch was pressed again meanwhile: the last press counts.
      if (turn === this.home.turn && !put((h) => (Boolean(h) === (to === "here") ? { v: 1, on: true, router: pick.router, hw: pick.hw, net: pick.net, at: pick.at, name: this.found.name } : undefined))) return no("keys");
    }
    if (!this.begun) { await this.ready; if (this.stopped) return no("not-running"); }
    this.found ??= null;
    this.weigh(40);
    this.writeState();
    return this.home.why ? no("keys") : { ok: true, home: this.homeState() };
  }

  // The experiment in the settings file. Off there counts at once; a file that's gone or can't be read, after two looks
  // (an editor may be writing it).
  readExperiment() {
    let s = null;
    try { s = this.same.of(this.d.settingsFile, () => parseSettings(fs.readFileSync(this.d.settingsFile, "utf8"))); } catch {}
    if (s && !s.error) { this.unread = 0; this.experiment = experimentOn(s, "phone"); }
    else if (++this.unread >= 2) this.experiment = false;
  }

  // A phone whose line was taken out of authorized_keys by hand counts as removed: still missing a second later, in a
  // file that didn't change meanwhile, because an editor may empty the file and write it again bit by bit. A command makes
  // the worker look too, so the number of looks says nothing. An empty file, one that isn't there and one that can't be
  // read remove nobody. But one that stays empty or gone lets no phone in, also none that's connected: someone who empties
  // it may mean just that.
  takenOut(list, held) {
    let there;
    try { there = lookAt(this.d.keysFile); this.trouble.keys = null; }
    catch (e) { if (!this.trouble.keys) this.d.log("authorized_keys can't be read:", said(e)); this.trouble.keys = said(e); this.missed.clear(); this.notEmptied(); return; }
    const now = this.d.now(), was = this.missed, gone = [];
    this.missed = new Map();
    if (there.empty && list.some(onList)) {
      this.emptySince ??= now;
      if (!this.emptied && now - this.emptySince >= EMPTY) { this.emptied = true; this.d.log("authorized_keys is empty or gone: no phone is let in"); }
    } else this.notEmptied();
    if (there.empty) return;
    for (const p of list) {
      if (!onList(p) || there.lines.has(p.id)) continue;
      const m = was.get(p.id), since = m?.stamp === there.stamp ? m : { at: now, stamp: there.stamp };
      this.missed.set(p.id, since);
      if (now - since.at >= GONE) gone.push(p.id);
    }
    if (!gone.length) return;
    try {
      this.book.change((l) => { for (const x of l) if (gone.includes(x.id) && !x.removed) Object.assign(x, { removed: this.d.now(), how: "line" }); }, TRIES);
      for (const id of gone) this.d.log(`${id}: its line was taken out of authorized_keys, so it's removed`);
    } catch (e) { this.notNow(e, held); }
  }

  // Something of the looks above couldn't be written; the next look tries again. Another program holds the lock for a moment
  // now and then, so that's said only once it has done so for long. held: since when, as the look before this one had it.
  notNow(e, held) {
    const now = this.d.now();
    if (e.held) this.held ??= held ?? now;
    if (!e.held || Math.abs(now - this.held) >= HELD) this.trouble.keys = said(e);
  }

  notEmptied() { this.emptySince = null; this.emptied = false; }

  // Our lines that shouldn't be as they are: what a code or a half-added phone left goes, a removed phone's says so. No
  // line is added here, and the line of a phone that may come in isn't touched.
  tidy(list, held) {
    if (this.trouble.keys) return;
    const want = new Map();
    try {
      for (const [id, line] of ours(this.d.keysFile)) {
        if (id[0] === "c") {
          const c = this.codes.get(id);
          if (!c) want.set(id, null);
          else if (c.taken && line !== this.codeLine(c)) want.set(id, this.codeLine(c));
          continue;
        }
        const p = list.find((x) => x.id === id);
        if (p && !p.removed) continue;
        // The same phone may be here again under a new id, and sshd takes the first line with a key: then the old one goes.
        const again = p && list.some((x) => !x.removed && x.lineKey === p.lineKey);
        if (p && !again && entryOf(line, p, this.how())?.kind === "removed") continue; // weigh() sees to the range in it
        const line2 = p && !again ? lineFor({ id, key: p.lineKey, kind: "removed", dir: this.d.dir, from: opened(this.d.from, this.net) }) : null;
        if (line !== line2) want.set(id, line2);
      }
      if (want.size) this.keys(want, false, TRIES);
    } catch (e) { this.notNow(e, held); }
  }

  keys(want, add = false, most = undefined) { return change(this.d.keysFile, want instanceof Map ? want : new Map(want), this.book.lock, { add, most, now: this.d.now }); }

  // asked: somebody waits for the answer.
  async see(asked = false) {
    if (this.stopped) return;
    this.nameMac();
    this.decides.look();
    this.settings.look();
    this.starting.look();
    this.alerts.see();
    await this.seeAround(asked);
  }

  // Whether the timer's look asks for all of what's around: while a phone is there or a code is out, in the minute after the
  // page asked, while something is off and nothing was said of it yet, after no answer from Tailscale, and else each minute.
  // Math.abs: a clock that's set back makes no wait longer.
  needed(now) {
    return this.watched(now) || this.again || Math.abs(now - this.wholeAt) >= 5.5 * this.d.every
      || (this.outages.open(this.onNow()) && this.listedNow().length > 0);
  }
  // Whether a phone is there or being added, or the page was looked at in the last minute.
  watched(now) { return !this.idle() || Math.abs(now - this.askedAt) < ASKED; }
  onNow() { return { tailscale: this.things.tailscale.state === "on", login: this.things.remoteLogin.on }; }
  listedNow() { try { return this.open() ? this.book.phones().filter(onList) : []; } catch { return []; } }

  // Each program costs, so Tailscale and Remote Login are asked only when needed, and power alone only for Keep awake.
  async seeAround(asked = false) {
    const now = this.d.now(), slept = !asked && this.outages.tick(now), all = asked || slept || this.needed(now);
    if (all) { this.wholeAt = now; this.again = true; }
    const r = all || this.book.options().awake ? await this.d.around(all) : {};
    if (this.stopped) return;
    if (all) this.again = r.tailscale === null;
    for (const k of all ? ["tailscale", "remoteLogin", "plugged"] : ["plugged"]) if (r[k] !== null && r[k] !== undefined) this.things[k] = r[k];
    if (this.code && this.codes.has(this.code.id) && !this.code.got && this.cannot()) this.dropCode();
    const phones = all && !asked ? this.listedNow() : []; // three of the timer's looks in a row: one in between counts for none
    for (const k of all && !asked ? this.outages.look(this.d.now(), this.onNow(), phones.length > 0) : []) {
      const home = k === "tailscale" && this.atHome(phones);
      this.d.notify(k === "tailscale" ? "Tailscale is off on this Mac" : "Remote Login is off on this Mac", home ? "Your phones get in only at home now, and you can't switch it on from away." : "Your phones can't reach it, and you can't switch it on from away.", `phone-${k}`);
    }
    this.writeState();
  }

  // What the page reads. No key and no code is ever in it.
  state() {
    const { tailscale, remoteLogin, plugged } = this.things, c = this.code;
    return {
      v: 1, pid: process.pid, build: this.d.build ?? null, on: this.book.on(), experiment: this.experiment,
      tailscale: { state: tailscale.state, ends: tailscale.ends }, remoteLogin, plugged,
      code: c ? { id: c.id, by: c.by, state: c.state, end: c.end ?? null, kind: c.kind ?? null, why: c.why ?? null, phone: c.phone ?? null } : null,
      online: [...this.lines].filter(([, set]) => [...set].some((l) => l.hello && !l.over)).map(([id]) => id),
      emptied: this.emptied, typing: this.trial.typing(), trouble: Object.values(this.trouble).some(Boolean) ? this.trouble : null, told: this.outages?.told ?? {}, home: this.homeState(),
      history: this.reads.history.state(undefined, this.watched(this.d.now())), alerts: this.alerts.state(),
    };
  }
  writeState() {
    const now = this.d.now(), text = JSON.stringify(this.state());
    if (text === this.wrote && Math.abs(now - this.wroteAt) < BEAT) return;
    try { write(this.book.file("state.json"), `${JSON.stringify({ at: now, ...JSON.parse(text) })}\n`); this.wrote = text; this.wroteAt = now; } catch (e) { this.d.log("state.json:", said(e)); }
  }

  // --- sockets ---

  listen(name, on) {
    const file = this.book.file(`run/${name}.sock`);
    const s = net.createServer((c) => on(c)), one = { server: s };
    this.socks.set(name, one);
    fs.rmSync(file, { force: true });
    one.ready = new Promise((done, no) => { s.once("listening", () => { try { fs.chmodSync(file, 0o600); } catch {} done(); }); s.once("error", no); });
    s.on("error", (e) => { this.d.log(`${name}.sock:`, said(e)); if (this.socks.get(name) === one) this.socks.delete(name); });
    s.listen(file);
    return one.ready;
  }
  listenFor(id) { return this.listen(id, (s) => this.phoneLine(id, s)).catch(() => {}); }
  closeSocket(name) {
    this.socks.get(name)?.server.close();
    this.socks.delete(name);
    fs.rmSync(this.book.file(`run/${name}.sock`), { force: true });
  }
  // The word for a phone whose key has no socket now.
  say(why) {
    if (this.why === why) return;
    try { if (why) write(this.book.file("run/why"), why); else fs.rmSync(this.book.file("run/why"), { force: true }); this.why = why; } catch {}
  }
  closeAll(word, why) {
    this.notEmptied();
    this.say(why);
    for (const set of this.lines.values()) for (const l of set) l.end(word);
    for (const c of [...this.codes.values()]) { c.line?.end(word); this.forget(c); }
    for (const [id, w] of [...this.pending]) this.dropPending(id, w);
    if (this.code && this.code.state !== "added") this.setCode(null);
    for (const n of [...this.socks.keys()]) if (n !== "control") this.closeSocket(n);
  }

  // --- a phone's line ---

  phoneLine(id, socket) {
    const line = new Line(socket, { now: this.d.now, silence: this.d.silence });
    const set = this.lines.get(id) ?? new Set();
    const no = this.refuse(id) ?? ([...set].filter((l) => !l.over).length >= LINES ? "busy" : null);
    if (no) return line.end(no);
    this.lines.set(id, set);
    set.add(line);
    if (Math.abs(this.d.now() - this.wholeAt) >= this.d.every) this.seeAround(true).catch((e) => this.d.log("what's around:", said(e)));
    line.onEnd(() => { set.delete(line); if (line.hello) this.last.set(id, this.d.now()); });
    let first = true;
    line.onFrame = (f) => this.lives.frame(line, f);
    line.start((f) => {
      const begins = first;
      first = false;
      if (begins) {
        // Where it came from, in the script's own first frame, which nothing of a phone's can come before. null: the script
        // from before, which says its number alone. Anything else than a number and one address is "?", which is nowhere.
        const [, n, a] = (f.kind === 0 && /^(\d{8})(?: (\S+))?$/.exec(f.payload.toString("latin1"))) || [];
        line.from = n && a === undefined ? null : net.isIP(a ?? "") ? a : "?";
        if (this.shut(id, line)) return line.end(this.refuse(id) ?? "home");
      }
      if (f.kind === 0) { if (begins) this.left.heard(line, id, f.payload).catch(() => {}); return; }
      if (f.kind !== CALL) return line.onFrame?.(f);
      const o = callOf(f.payload);
      if (!o) return line.close();
      const word = this.refuse(id); // an SSH connection from before keeps the command it signed in with, so it's asked here too
      if (word) return word === "removed" ? line.cut(word) : line.end(word);
      if (this.shut(id, line)) return line.end("home");
      if (o.call === "hello") line.hello = true;
      // Until its hello confirms it, a phone gets nothing else: it isn't on the list, and nobody was told of it.
      else if (!this.phone(id)?.confirmed) return line.say({ re: o.id, error: "unconfirmed" });
      return this.gate.run(this.phone(id), o, line);
    });
    this.reads.come(line);
  }
  phone(id) { return this.book.phones().find((p) => p.id === id) ?? null; }
  refuse(id) {
    try {
      if (!this.open()) return this.book.on() && this.experiment ? "not-running" : "off";
      const p = this.phone(id);
      if (!p || p.removed) return "removed";
      return this.emptied ? "not-running" : null; // an SSH connection from before could start another line
    } catch { return "not-running"; }
  }
  // The same for alerts, which go to a phone that isn't here: with authorized_keys empty none goes, from the first look that
  // finds it so. A phone never hears this word.
  bars(id) { const word = this.refuse(id); return this.emptySince !== null && !this.stopped && (word === null || word === "not-running") ? "emptied" : word; }

  async hello(phone) {
    const now = this.d.now(), was = Math.max(phone.last ?? 0, this.last.get(phone.id) ?? 0);
    if (!phone.confirmed) {
      const w = this.pending.get(phone.id);
      if (!w) throw Object.assign(new Error("too late"), { word: "removed" });
      phone = this.book.edit(phone.id, (p) => { p.confirmed = now; p.last = now; });
      this.pending.delete(phone.id);
      if (w.code) { this.setState(w.code, "added", { phone: phone.id }); w.code.done = true; }
      this.d.log(`${phone.id}: a phone was added`);
      this.d.notify("A phone was added", `“${phone.name}” can now use Herdr on this Mac. Not yours? Remove it in Settings, Phone.`, `phone-added-${phone.id}`);
    } else this.last.set(phone.id, now);
    this.did.connected(phone, was, [...this.lines.get(phone.id) ?? []].filter((l) => l.hello && !l.over).length > 1);
    setImmediate(() => this.writeState());
    const herdr = await this.reads.engine.known(), home = this.homeFor(this.d.network ? this.book.home() : null);
    this.homes.set(phone.id, home?.net ?? null);
    return { v: 1, now: this.d.now(), phone: phone.id, name: phone.name, can: this.gate.names(), herdr, home };
  }
  // When it last connected, and what it was told of home: kept in memory until the next look, one write for all.
  noteLast() {
    if (!(this.last.size || this.homes.size) || this.trouble.list) return;
    const now = [...this.last], homes = [...this.homes];
    try {
      this.book.change((l) => {
        const one = (id) => { const p = l.find((x) => x.id === id); return p && !p.removed ? p : null; };
        let any = false;
        for (const [id, at] of now) { const p = one(id); if (p && at > (p.last ?? 0)) { p.last = at; any = true; } }
        for (const [id, net] of homes) { const p = one(id); if (p && p.home !== net) { p.home = net; any = true; } }
        return any ? l : false;
      }, 0);
      this.last.clear(); this.homes.clear();
    } catch {} // another program holds the list: at the next look
  }

  // --- adding a phone ---

  // Why there can't be a code now, or null.
  cannot() {
    if (!this.open()) return this.trouble.list ? "list" : "off";
    if (this.trouble.keys) return "keys";
    if (this.things.tailscale.state !== "on") return "tailscale";
    if (!this.things.remoteLogin.on) return "login";
    return this.things.remoteLogin.allowed ? null : "account";
  }

  // Asks for Touch ID or the password, then makes a code. by: a word of the page's own, so it knows its code again.
  async newCode(by = null) {
    this.look();
    await this.see(true);
    const no = this.cannot();
    if (no) return { ok: false, why: no };
    if (this.code?.state === "asking") return { ok: false, why: "busy" }; // one window of macOS's at a time
    this.dropCode();
    const c = { id: newId("c"), by, state: "asking", stop: new AbortController() };
    this.setCode(c);
    const yes = await this.d.ask({ signal: c.stop.signal });
    if (this.code !== c || this.stopped) return { ok: false, why: "stopped" };
    if (yes?.ok !== true) {
      this.setState(c, yes?.why === "refused" ? "refused" : "cant", { why: yes?.why ?? "cant" });
      return { ok: false, id: c.id, why: c.state === "refused" ? "refused" : c.why };
    }
    try {
      const late = this.cannot(); // it may have taken two minutes
      if (late) throw Object.assign(new Error(late), { why: late });
      const { seed, key } = oneTimeKey();
      c.key = key;
      c.end = Math.floor((this.d.now() + CODE_FOR) / 1000) * 1000;
      const text = codeText({ end: c.end, port: this.d.port, address: this.things.tailscale.address, seed, hostKey: await this.d.hostKey(), user: this.d.user });
      const rows = qr(text).map((r) => r.map((x) => (x ? "1" : "0")).join(""));
      if (this.code !== c || this.stopped) return { ok: false, why: "stopped" };
      this.codes.set(c.id, c);
      await this.listen(c.id, (s) => this.pair(c, s));
      if (this.code !== c || this.stopped) { this.forget(c); return { ok: false, why: "stopped" }; }
      this.keys([[c.id, this.codeLine(c)]], true);
      this.setState(c, "show");
      return { ok: true, id: c.id, end: c.end, rows, ...(this.d.tellText ? { text } : {}) };
    } catch (e) {
      this.d.log("no code:", said(e));
      this.forget(c);
      if (this.code === c) this.setCode(null);
      return { ok: false, why: e.why ?? "failed", said: e.why ? null : String(e.message ?? e) };
    }
  }
  codeLine(c) { return lineFor({ id: c.id, key: c.key, kind: c.taken ? "used" : "live", dir: this.d.dir, from: this.d.from, end: c.end }); }

  setCode(c) { this.code = c; this.writeState(); }
  setState(c, state, more = {}) { Object.assign(c, { state }, more); if (this.code === c) this.writeState(); }

  // Its socket and its line go. What the page shows is another matter.
  forget(c) {
    this.codes.delete(c.id);
    this.closeSocket(c.id);
    try { this.keys([[c.id, null]]); } catch (e) { this.trouble.keys = said(e); } // tidy() tries again
  }
  // After 5 minutes, also for a phone that scanned it and hasn't sent its keys. One whose keys came in time goes on.
  endCode(c, state) {
    this.forget(c);
    if (!c.got) c.line?.end("ended");
    if (c.state === "show") this.setState(c, state);
  }
  // The page was left, Cancel, a new code, or something it needs went off: the code goes at once, and with it the line of
  // a phone that scanned it but hasn't sent its keys. Once they came, the phone is still added.
  dropCode() {
    const c = this.code;
    if (!c) return;
    c.stop?.abort();
    if (this.codes.has(c.id) && !c.got) { this.forget(c); c.line?.end("ended"); }
    this.setCode(null);
  }

  pair(c, socket) {
    const line = new Line(socket, { now: this.d.now, silence: this.d.silence, longest: 65536 });
    if (!this.open()) return line.end("off");
    if (c.taken || !this.codes.has(c.id)) return line.end("used");
    if (this.d.now() >= c.end) return line.end("ended");
    c.taken = true; // the first line takes it, whatever comes of it
    c.line = line;
    this.setState(c, "used");
    try { this.keys([[c.id, this.codeLine(c)]]); } catch (e) { this.trouble.keys = said(e); }
    const until = this.d.now() + KEYS;
    const watch = setInterval(() => { if (line.quiet()) line.close(); else if (!c.got && this.d.now() >= until) line.end("ended"); }, 1000);
    line.onEnd(() => { clearInterval(watch); if (!c.got) this.setState(c, "fail", { why: "line" }); });
    let first = true;
    line.start((f) => {
      const begins = first;
      first = false;
      if (f.kind === 0) { if (begins) this.left.heard(line, c.id, f.payload).catch(() => {}); return; }
      const o = f.kind === CALL ? callOf(f.payload) : null;
      if (c.got || o?.call !== "pair") return line.close();
      c.got = true;
      this.take(c, o, line).catch((e) => { this.d.log("adding a phone failed:", said(e)); this.setState(c, "fail", { why: "failed" }); line.close(); });
    });
  }

  // The keys came: checked, then written down in an order that a stop in between can't leave half open.
  async take(c, o, line) {
    const no = (why) => { this.setState(c, "fail", { why }); line.say({ re: o.id, error: why }); line.end("used"); };
    if (!this.open()) return no("off");
    if (!this.codes.has(c.id) || this.d.now() >= c.end) return no("ended");
    const lineKey = p256(o.lineKey), signKey = p256(o.signKey);
    if (!lineKey || !signKey || lineKey === signKey) return no("keys");
    const p = { id: newId("p"), name: "", kind: o.kind === "android" ? "android" : "iphone", lineKey, signKey, added: this.d.now(), confirmed: null, last: null, removed: null, how: null, told: null, seen: null };
    this.setState(c, "used", { kind: p.kind });
    const w = { until: this.d.now() + this.d.confirm, code: c };
    this.pending.set(p.id, w);
    let known = false;
    try {
      // 1. The list. One that was removed on the page doesn't come back with the keys it had: it was told to forget this
      // Mac. One whose line was taken out by hand, or with everything of ours (--uninstall), never heard that, so it may.
      this.book.change((l) => {
        const mine = [lineKey, signKey];
        known = l.some((x) => x.how !== "line" && x.how !== "uninstall" && (mine.includes(x.lineKey) || mine.includes(x.signKey)));
        if (known) return false;
        p.name = freeName(cleanName(o.name) || (p.kind === "android" ? "Android phone" : "iPhone"), l);
        l.push(p);
      });
      if (known) { this.pending.delete(p.id); return no("known"); }
      this.d.crash?.("list");
      await this.listenFor(p.id);                                                                  // 2. its socket
      if (!this.open() || !this.pending.has(p.id)) throw new Error("turned off meanwhile");
      this.keys([[p.id, lineFor({ id: p.id, key: lineKey, kind: "live", dir: this.d.dir, from: this.d.from })]], true); // 3. its line: only now it can come in
      this.d.crash?.("keys");
    } catch (e) { if (this.pending.has(p.id)) this.dropPending(p.id, w); throw e; }
    line.say({ re: o.id, ok: { phone: p.id } });                                                   // 4. it hears so
    line.end("used");
  }
  // Added, but it never came in with its own key: taken out again.
  dropPending(id, w) {
    this.pending.delete(id);
    this.closeSocket(id);
    try { this.book.change((l) => l.filter((p) => p.id !== id)); } catch {}
    try { this.keys([[id, null]]); } catch (e) { this.trouble.keys = said(e); }
    if (w.code) this.setState(w.code, "fail", { why: "confirm" });
  }

  // --- the command (bin/herdr-ws-phone), over run/control.sock: one line of JSON each way ---

  command(s) {
    let text = "";
    s.on("error", () => {});
    s.on("data", async (b) => {
      text += b;
      if (text.length > 4096) return s.destroy();
      if (!text.includes("\n") || s.asked) return;
      s.asked = true;
      let o = null, r;
      try { o = JSON.parse(text); } catch {}
      try { r = await this.obey(o ?? {}); } catch (e) { r = { ok: false, why: "failed", said: String(e?.message ?? e) }; }
      s.end(`${JSON.stringify(r)}\n`);
    });
  }
  async obey(o) {
    const word = (x) => (typeof x === "string" && /^[a-z0-9-]{1,40}$/.test(x) ? x : null);
    if (o.op === "code") return this.newCode(word(o.by));
    if (o.op === "stop") {
      const c = this.code, id = word(o.id);
      const mine = Boolean(c && id && (c.id === id || c.by === id));
      if (mine) this.dropCode();
      return { ok: true, stopped: mine };
    }
    if (o.op === "home" && ["on", "off", "here"].includes(o.to)) return this.setHome(o.to);
    if (o.op === "alerts") {
      const r = await this.alerts.setup.ask(o.to, word(o.phone));
      this.writeState();
      return r;
    }
    if (o.op === "look") { this.askedAt = this.d.now(); this.look(); if (!this.stopped) await this.see(true); return { ok: true, state: this.state() }; }
    return { ok: false, why: "unknown" };
  }

  // An update waits for this: nobody is connected, and no code is out.
  idle() { return ![...this.lines.values()].some((s) => [...s].some((l) => !l.over)) && !this.pending.size && !["asking", "show", "used"].includes(this.code?.state); }
}
