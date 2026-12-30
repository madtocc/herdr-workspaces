// ws-inbox: Needs you, everything waiting on you in seven sections, full size. The layout holds one copy
// (the block `screen-inbox`, props { screen: true }); the bell's Open full list (ws-switcher.show/inbox) and
// the command palette's Show Needs you (ws-tabs.inbox) show it in place of the tabs, through the switcher
// (shared "workspaces.screen" { screen: "inbox" }). It goes with Notifications in Settings > Features: off,
// neither opens it and the switcher sends it back to the terminals. herdr-ws-inbox prints the same sections.
//
// The sections (inboxfacts.js has the rules, a copy of ws-switcher's):
//   This Mac, first and only with something in it: a phone that was added (~/.herdr/phone/phones.json, read every 2 s
//     while the screen shows), with Dismiss (herdr-ws-phone seen); its row opens Settings > Phone. In both scopes
//   Blocked agents & failed runs, Checks & scripts to allow, Pull requests needing attention: the bell's own
//     Needs you rows (notif.js buildItems, from live state, a copy of the bell's), so the two never disagree;
//     a row dismissed in the bell is left out here too. Blocked also takes the red updates of a run that ended
//     badly (failed, no outcome, didn't start, didn't run) while they're unread, as the bell counts them
//   Specs & decisions waiting for you: herdr-ws-spec list and spec list --json, for each workspace where Specs is
//     on (a proposed decision or spec, a spec with open questions, one with checks by hand waiting); read when the
//     screen shows, every minute while it's seen and when Specs changes something (workspaces.specs.changed)
//   Cards in Review to try: each workspace's tasks/*.md in its board's finish column, with its ## To try steps;
//     read when the screen shows, when one of them is written (the workspaces' folder is watched while the screen shows:
//     a phone's tick is here within 2 s) and, whatever the watch said, every 20 seconds while it's seen
// Each has its count; with nothing anywhere, one quiet "Nothing waiting on you". This workspace | Everywhere
// chips pick the scope (Everywhere only, while no workspace is shown); Everywhere labels each row with its
// workspace's mark and name.
//
// Inline, as in the bell's list and through the same guards (notif.js allowPress and replyPress) and the same
// switcher (main.js bellAllow and bellReply, which check again before they act): a check or a script to allow has
// Show (its exact text, where it runs, Allow); an agent waiting on you has Reply (its whole screen, read again
// every 2 s, a box and Send; a menu on it is never typed into); a run that ended badly has Investigate (a
// reviewer told about the run); a run held for a sign-in has Open Accounts; a card's pull request that needs someone has
// Hand to agent (the switcher starts the board agent in its worktree or tells its open agent again, and the row's
// detail follows the hand in shared "workspaces.prs.hands", as the bell's does). A card in Review shows its ## To try
// steps with a box each: a click ticks it or takes the tick off in the card's file, only when the file is still the
// text the row was drawn from (and written with writeTextFile's compare-and-swap); changed on disk, nothing is
// written, the row says so and shows the card as it is now. Accept, Decline and Checked stay in Specs. While a
// Reply or a Show is open, Esc closes it (overlay.close, as in the bell's list).
//
// Putting away (putawayfacts.js has what's hidden and what comes back; nothing of it is decided here): the row under
// the pointer has Put away, whose menu (also a right-click) has Not now, Archive and the two for its whole workspace.
// What a Not now stopped hiding (changed, or left) is written down from the screen's own reads too (ends, over).
// A press counts at once and is taken back, with why, when ~/.herdr/needs-you.jsonl can't be written. An agent's or a
// run's Not now is the bell's own dismiss, through the switcher. This Mac and always-on agents' findings have neither.
// Under the list, Hidden (folded) lists what's put away, each with Bring back.
//
// A row's click goes to its thing: an agent's terminal (its workspace shown first), a run that waits on you
// to its tab, any other run and a check or script to allow to the automation in Automations, a spec or a
// decision to Specs on it (nothing is accepted, declined or checked here), a card to the board with it shown
// and lit, a pull request to its page in the browser. All but the last go through the switcher's sidebar copy
// (shared "workspaces.notifications.act", as the bell's rows do): while it's away (the sidebar hidden), the
// row says "Show the sidebar to do this" in place and nothing is asked.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input, Popup } from "gpui-base";
import { agents, terminals, spaces, shared, setShared, theme, checking, window, run, home, appHome, hc, readTextFile, writeTextFile, watchFolder } from "herdr";
import { exec } from "./posix.js";
import * as fs from "fs/promises";
import {
  ACT_KEY, STORE_KEY, RESTORES_KEY, buildItems, wsColorOf, ago, stamp, pushQueue,
  ANSWERS_KEY, askState, tooSoon, screenLines, sameScreen, hcWhy, codeBoxHeight, peekBoxHeight, CODE_LINE, PEEK_LINE, PEEK_EVERY,
  ALLOW_WAIT_MS, REPLY_WAIT_MS, isMenuScreen, MENU_NOTE, allowPress, replyPress, replyOff,
  quickReplies, quickTip, quickCuts, quickShrink, withQuick, QUICK_H, QUICK_GAP, QUICK_PAD, QUICK_TEXT, SIDEBAR_NOTE,
  HANDS_KEY, HAND_WAIT_MS, HAND_NOTE_MS, handPress, handDetail, QUIET_KEY,
} from "./notif.js";
import { SECTIONS, EMPTY_WORDS, bellSections, specItems, reviewItem, cardNow, cardKey, cardFiles, CARDS_SH, finishOf, withToTry, scoped, totalOf, emptySections, alwaysSection, macSection, headed, picsOf, picsLeft } from "./inboxfacts.js";
import { tryStep, tryCount } from "./trylook.js";
// Always-on agents' active findings: the switcher's store publishes each agent's (alwaysfacts.js projectAgent items).
import { STORE_KEY as ALWAYS_KEY } from "./alwaysfacts.js";
// Workspace windows (ws-switcher's windows.js): windowask.js is a copy of ws-switcher's (scripts/copies.txt).
import { heldElsewhere, sendElsewhere } from "./windowask.js";
// Long lists stay drawn: each section draws its first rows within the screen's ceiling, "N more · Show 20 more" under it.
import { moreLine, earlierLine, pressMore, pressEarlier, drawnOf } from "./longlistfacts.js";
import { inboxDraw } from "./inboxlistfacts.js";
// What's put away: the rules and the log, a byte copy of ws-switcher's.
import {
  LOG_FILE, CHANGED_KEY, BROKEN_WHY, emptyState, readState, write as writeLog, withLines, view as putView,
  howFor, putLines, workspaceLines, backLines, workspaceBackLines, laterMarks, lookAtCards, lookAtSpecs, listTimes,
} from "./putawayfacts.js";

const settings = () => shared("workspaces.settings") ?? null;
const featureOn = (key) => settings()?.features?.[key] !== false;
// Specs answers to its experiment (Settings > Experimental, off unless true) and to each workspace's block.
const specsOn = () => settings()?.experimental?.specs === true;
const defsNow = () => (shared("workspaces.defs") ?? []).filter((d) => d && !d.error);
const defOf = (id) => defsNow().find((d) => d.id === id) ?? null;
// The switcher writes "workspaces.switcher.alive" { at } every 5 s; missing or older than 15 s, it's away.
const switcherHere = () => Date.now() - Number(shared("workspaces.switcher.alive")?.at ?? 0) <= 15000;
const specBin = () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-spec`;
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const CARDS_EVERY = 20000;
const MISSED_GAP = 5000; // a card is gone when two reads this far apart don't find it: a written file is read again at once
const PHONES_EVERY = 2000;
// Phone's page is there while its experiment is on (macOS): without it nothing gets in, and a row would lead nowhere.
const phonesOn = () => settings()?.experimental?.phone === true && window()?.platform === "macos";
const SPECS_EVERY = 60000;
const AWAY_WORDS = SIDEBAR_NOTE;
const logFile = () => `${home()}/${LOG_FILE}`;
const PUT_EVERY = 1000;    // what's hidden is read this often while the screen is seen, and at once when something says it wrote
const DISMISS_WAIT = 3000; // a dismissed row stays gone this long for the switcher to say so, else it's back
const OVER_EVERY = 5000;   // a Not now that's used up is written again no sooner than this
const MENU_W = 318;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// The day something was put away: "today", "yesterday", "12 Dec" (another year's with its year).
const dayWord = (at, now) => {
  const d = new Date(at), n = new Date(now), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ago = Math.round((day(n) - day(d)) / 86400e3);
  return ago <= 0 ? "today" : ago === 1 ? "yesterday" : `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === n.getFullYear() ? "" : ` ${d.getFullYear()}`}`;
};
const tilde = (p) => { const h = home(); return p === h ? "~" : String(p).startsWith(`${h}/`) ? `~${String(p).slice(h.length)}` : String(p); };
// What's typed in a Reply, per agent (its terminal), while Herdr runs (as the bell keeps its own): gone once
// sent, after an hour, or past 20 agents.
const DRAFTS = new Map();
const draftOf = (address) => { const d = DRAFTS.get(address); return d && Date.now() - d.at < 3600e3 ? d.text : ""; };
const setDraft = (address, text) => {
  if (!address) return;
  DRAFTS.delete(address);
  if (String(text ?? "").trim()) DRAFTS.set(address, { text: String(text), at: Date.now() });
  while (DRAFTS.size > 20) DRAFTS.delete(DRAFTS.keys().next().value);
};
// A pull request's page, in the browser: GitHub's own pages only (ws-board's rule).
const openLink = (url) => {
  if (/^https:\/\/github\.com\//.test(String(url ?? ""))) exec("sh", ["-c", 'command -v open >/dev/null 2>&1 && exec open "$1"; command -v explorer.exe >/dev/null 2>&1 && exec explorer.exe "$1"; exec xdg-open "$1"', "sh", url]).catch(() => {});
};

let asked = 0;
// An ask for the switcher's sidebar copy (the bell's: it opens a row's thing). `from` says whose it is: the
// switcher toasts a failed Allow or Reply unless the place it came from shows the answer (main.js bellAct).
const ask = (action, fields = {}) => {
  const now = Date.now();
  const id = `${now}-${++asked}-${Math.random().toString(36).slice(2, 7)}`;
  setShared(ACT_KEY, pushQueue(shared(ACT_KEY), { action, ...fields, from: "inbox" }, now, id));
  return id;
};
// The scope, kept while Herdr runs (module code outlives a reload of the view): "here" or "all".
let SCOPE = "here";

export default class Inbox extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.gonePics = new Set(); // pictures a step that didn't work names and that aren't there any more
    this.specs = {};      // workspace -> spec items (inboxfacts.js specItems)
    this.cards = {};      // workspace -> Review items (reviewItem)
    this.readAt = { specs: {}, cards: {} }; // workspace -> when last read
    this.busy = { specs: new Set(), cards: new Set() };
    this.watch = null;    // the pending watch on the workspaces' folder, while the screen shows
    this.watchAt = 0;     // when it was begun last
    this.phones = { rows: [], text: null, at: 0, busy: false, gone: new Set() }; // This Mac's rows; gone: dismissed here
    this.hover = null;    // the row under the pointer (its key)
    this.paged = null;    // the section "Show 20 more" / "Show 20 earlier" was last pressed on: { key, end } (longlistfacts.js)
    this.stepPaged = null; // the card whose To try steps "Show N more" / "Show N earlier" was last pressed on: { key, end }
    this.away = null;     // the row whose press found the switcher away (its key)
    this.showing = false;
    this.slidAt = 0;      // when rows last came, went or moved (a button may have slid under the pointer)
    this.open = null;     // the row opened in place: { key, kind: "allow" | "reply" }
    this.toggledAt = 0;
    this.drawn = {};      // row key -> { text, part, at }: the text its Allow panel shows, since when
    this.asks = {};       // row key -> { id, at, kind, address?, seen }: an Allow or a Send asked of the switcher
    this.notes = {};      // row key -> { text, tone }: the row's own word under its panel or in its detail's place
    this.peek = null;     // the open Reply's screen: { address, lines, ok, err, busy, readAt, at (changed) }
    this.replyIn = null;  // its box (one at a time)
    this.peekScroll = ScrollHandle.new();
    this.replyFocused = false;
    this.tryNotes = {};   // card key -> { text, tone }: a To try tick that wasn't written, and why
    this.trying = new Set(); // cards whose tick is being written
    this.cardGen = {};    // workspace -> a count bumped by each tick written, so an older read doesn't undo it
    this.disk = emptyState(); // what's hidden, as last read (putawayfacts.js)
    this.putRead = false;     // read once: until then no row is drawn that would then go
    this.pending = [];        // presses being written: their lines count already
    this.putGen = 0;          // bumped by each write, so a read begun before it is dropped
    this.putSig = null;
    this.putAt = 0;
    this.putSaid = null;
    this.putReading = false;
    this.putNotes = {};       // row key -> why its press wasn't saved
    this.dismissed = new Map(); // an agent's or a run's row just dismissed -> when
    this.dataAt = { specs: {}, cards: {} }; // workspace -> when the rows it has were read
    this.over = [];           // lines for Not nows that are used up, as the last render found them
    this.ends = [];           // and as the last reads of cards and specs did (what left, seen by no render)
    this.missed = { cards: {}, specs: {} }; // workspace -> what its last good read didn't find (putawayfacts.js lookAway); cards: { at, ids }, by MISSED_GAP
    this.overAt = 0;
    this.writingOver = false;
    this.menu = null;         // Put away's menu: { key, section, item, rows, listAt }, as they were when it opened
    this.menuShut = null;     // a press beside the menu just closed it: { key, at }
    this.awaySkip = false;
    this.rowSkip = false;
    this.hiddenOpen = false;
    this.openWs = new Set();  // archived workspaces under Hidden that are opened
    if (checking()) return;
    // On a timer, not in render: a task started while rendering never gets to run.
    cx.timer.every(500, (cx) => this.tick(cx));
    // Answers, rows that went and the open Reply's screen, a few times a second while a row is open.
    cx.timer.every(250, (cx) => this.housekeep(cx));
  }

  // The workspaces in scope: the shown one, or every one (Everywhere, or no workspace shown).
  scopeIds() {
    const active = shared("workspaces.active") ?? null;
    return SCOPE === "here" && defOf(active) ? [active] : defsNow().map((d) => d.id);
  }
  everywhere() { return !(SCOPE === "here" && defOf(shared("workspaces.active") ?? null)); }

  tick(cx) {
    const showing = shared("workspaces.screen")?.screen === "inbox" && featureOn("notifications");
    const back = showing && !this.showing;
    const left = !showing && this.showing;
    this.showing = showing;
    if (left) { this.collapse(cx); this.watch?.cancel?.(); this.watch = null; this.menu = null; this.hiddenOpen = false; this.openWs.clear(); this.putNotes = {}; }
    if (!showing) return;
    if (back) { this.handle.focus(); this.away = null; }
    const now = Date.now();
    const seen = window()?.visible !== false;
    const ids = this.scopeIds();
    if (!this.watch && (back || now - this.watchAt >= CARDS_EVERY)) this.watchCards(cx); // before the cards are read
    if (back || now - this.phones.at >= PHONES_EVERY) this.readPhones(cx);
    if (back || !this.putRead || (shared(CHANGED_KEY)?.at ?? null) !== this.putSaid || (seen && now - this.putAt >= PUT_EVERY)) this.readPut(cx);
    this.writeOver(cx);
    // What's read by itself: when the screen comes back, for a workspace not read yet, and while it's seen.
    const changed = shared("workspaces.specs.changed")?.at ?? null;
    const specsAgain = changed !== this.specsChanged;
    this.specsChanged = changed;
    for (const id of ids) {
      if (back || this.readAt.cards[id] == null || (seen && now - this.readAt.cards[id] >= CARDS_EVERY)) this.readCards(id, cx);
      if (back || specsAgain || this.readAt.specs[id] == null || (seen && now - this.readAt.specs[id] >= SPECS_EVERY)) this.readSpecs(id, cx);
    }
    // The bell's rows come from live state: drawn again when what they say changed, and "5m" stays true.
    const sig = this.bellSig();
    if (sig !== this.lastSig || now - (this.drawnAt ?? 0) > 30000) { this.lastSig = sig; this.drawnAt = now; cx.notify(); }
  }

  // Whoever writes a card's file: that workspace's cards are due, and the next beat reads them (once for a burst, and again
  // when they were just being read). Where the folder can't be watched, CARDS_EVERY does.
  watchCards(cx) {
    const root = `${home()}/.herdr/workspaces`;
    this.watchAt = Date.now();
    let current;
    try { current = this.watch = watchFolder(root); } catch { return; }
    cx.spawn(async () => {
      try {
        for (;;) {
          const paths = await current;
          if (this.watch !== current) return;
          current = this.watch = watchFolder(root);
          for (const p of paths ?? []) {
            const [id, folder] = String(p).startsWith(`${root}/`) ? String(p).slice(root.length + 1).split("/") : [];
            if (!folder) for (const k in this.readAt.cards) this.readAt.cards[k] = 0; // the root or a workspace's folder itself: any card may have changed
            else if (folder === "tasks") this.readAt.cards[id] = 0;
          }
        }
      } catch { if (this.watch === current) this.watch = null; }
    });
  }

  // What's hidden, read again. A read that a write overtook is dropped.
  readPut(cx) {
    if (this.putReading) return;
    this.putReading = true;
    this.putAt = Date.now();
    this.putSaid = shared(CHANGED_KEY)?.at ?? null;
    const gen = this.putGen;
    cx.spawn(async (cx) => {
      const state = await readState({ readTextFile, exec, file: logFile() });
      this.putReading = false;
      if (gen !== this.putGen) { this.putAt = 0; return; }
      const sig = JSON.stringify(state);
      const changed = !this.putRead || sig !== this.putSig;
      this.disk = state;
      this.putSig = sig;
      this.putRead = true;
      if (changed) cx.notify();
    });
  }
  // What's hidden, the presses still being written included.
  putState() { return this.pending.length ? withLines(this.disk, this.pending.flat()) : this.disk; }
  // Writes a press's lines: they count at once, and are taken back with why (on the row noteKey) if it fails.
  save(lines, noteKey, cx) {
    if (!lines.length) return;
    if (this.disk.broken) { this.putNotes[noteKey] = BROKEN_WHY; cx.notify(); return; }
    delete this.putNotes[noteKey];
    this.pending.push(lines);
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await writeLog({ exec, setShared, file: logFile() }, lines, this.disk);
      this.pending = this.pending.filter((x) => x !== lines);
      this.putGen++;
      if (r.ok) this.disk = withLines(this.disk, lines);
      else this.putNotes[noteKey] = r.why;
      this.putSig = null;
      this.putAt = 0;
      cx.notify();
    });
  }
  // The Not nows a read may end: this workspace's, made before the read began (a later one may be about
  // something the read couldn't see).
  async readSince(section, ws, began) {
    const state = this.putRead ? this.putState() : await readState({ readTextFile, exec, file: logFile() });
    return state.broken ? [] : laterMarks(state, section).filter((m) => m.ws === ws && m.at < began);
  }
  // Writes down the Not nows that the reads and the last render found used up, so what came back stays. A spec's or a card's only
  // from rows read after it was put away (another window's press may be newer than them): else they're read again.
  writeOver(cx) {
    const now = Date.now();
    if (!(this.over.length || this.ends.length) || this.writingOver || now - this.overAt < OVER_EVERY) return;
    const lines = [...this.ends.splice(0), ...this.over].filter((line) => {
      const { ws, key, of } = JSON.parse(line);
      const kind = key.startsWith("card:") ? "cards" : key.startsWith("spec:") || key.startsWith("decision:") ? "specs" : null;
      if (!kind || this.dataAt[kind][ws] > of) return true;
      this.readAt[kind][ws] = 0;
      return false;
    });
    this.over = [];
    if (!lines.length) return;
    this.writingOver = true;
    this.overAt = now;
    cx.spawn(async (cx) => {
      const r = await writeLog({ exec, setShared, file: logFile() }, lines, this.disk);
      this.writingOver = false;
      if (!r.ok) return;
      this.putGen++;
      this.disk = withLines(this.disk, lines);
      cx.notify();
    });
  }

  // Put away's menu on a row: the row as it is now, and its workspace's specs, decisions and cards that wait now
  // (shown), so what changes while it's open shows again. listAt: how old the lists were that the row was drawn from.
  openMenu(it, sec, shown, listAt, cx) {
    if (tooSoon(this.slidAt, Date.now())) return;
    this.collapse(null);
    const of = (list) => (list ?? []).filter((x) => it.workspace && x.workspace === it.workspace);
    this.menu = { key: it.key, section: sec, item: it, rows: { specs: of(shown.specs), review: of(shown.review) }, listAt };
    this.handle.focus(); // Esc closes it
    cx.notify();
  }
  closeMenu(cx) {
    this.menu = null;
    cx.notify();
  }
  // Not now or Archive on the menu's row. An agent's or a run's is the bell's own dismiss.
  putAway(how, cx) {
    const m = this.menu;
    if (!m || tooSoon(this.slidAt, Date.now())) return;
    this.closeMenu(cx);
    if (m.section === "blocked") {
      if (!switcherHere()) { this.away = m.key; return; }
      this.dismissed.set(m.key, Date.now());
      cx.timer.after(DISMISS_WAIT + 100, (cx) => cx.notify());
      ask("dismiss", { item: m.key });
      return;
    }
    this.save(putLines(m.section, m.item, how, Date.now(), m.listAt), m.key, cx);
  }
  // The menu's two for its row's whole workspace.
  putWorkspace(how, cx) {
    const m = this.menu;
    if (!m || tooSoon(this.slidAt, Date.now())) return;
    this.closeMenu(cx);
    this.save(workspaceLines(this.putState(), m.rows, m.item.workspace, how), m.key, cx);
  }
  // Bring back under Hidden.
  bringBack(lines, noteKey, cx) {
    if (tooSoon(this.slidAt, Date.now())) return;
    this.save(lines, noteKey, cx);
  }

  // The bell's list now (notif.js buildItems, as the bell builds it), with the runs and pull requests it read.
  bell() {
    const runs = shared("workspaces.automation.runs") ?? [];
    const prs = shared("workspaces.prs") ?? null;
    const items = buildItems({
      agents: agents(), terminals: terminals(), spaces: spaces(),
      defs: shared("workspaces.defs") ?? [], assigned: shared("workspaces.assigned") ?? {},
      runs, automations: shared("workspaces.automations") ?? {}, prs, hands: shared(HANDS_KEY) ?? null, store: shared(STORE_KEY) ?? null,
      restores: shared(RESTORES_KEY) ?? null, features: { ...(settings()?.features ?? {}), notifications: true, specs: specsOn() }, always: shared("workspaces.always") ?? null, quiet: shared(QUIET_KEY) ?? [], now: Date.now(),
    });
    return bellSections(items, { runs, prs: prs ?? {} });
  }
  bellSig() {
    const b = this.bell();
    // A pull request row's hand (its line, its button) counts too.
    return [JSON.stringify(listTimes(shared)), ...[...b.blocked, ...b.allow, ...b.prs].map((x) => `${x.key}|${x.text}|${x.detail ?? ""}|${x.bell?.handNote?.text ?? ""}|${x.bell?.hand ? 1 : 0}`)].join("\n");
  }

  // The phones that were added and nobody dismissed yet.
  readPhones(cx) {
    const p = this.phones;
    if (p.busy) return;
    p.at = Date.now();
    if (!phonesOn()) { p.rows = []; p.text = null; return; }
    p.busy = true;
    cx.spawn(async (cx) => {
      const text = await readTextFile(`${home()}/.herdr/phone/phones.json`).catch(() => null);
      p.busy = false;
      if (text === p.text) return;
      p.text = text;
      p.rows = macSection(text);
      cx.notify();
    });
  }
  // Dismiss: the row goes at once, and comes back with why when it couldn't be written down.
  dismissPhone(it, cx) {
    if (tooSoon(this.slidAt, Date.now()) || this.phones.gone.has(it.key)) return;
    this.phones.gone.add(it.key);
    delete this.notes[it.key];
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec("env", [`HOME=${home()}`, `${appHome()}/mods/ws-switcher/bin/herdr-ws-phone`, "seen", it.id, "--json"], { timeout: 15000 }).catch(() => null);
      if (r?.code !== 0) { this.phones.gone.delete(it.key); this.notes[it.key] = { text: "It couldn't be dismissed. Try again.", tone: "blocked" }; }
      cx.notify();
    });
  }

  // A workspace's waiting specs and decisions (Specs off, for it or everywhere: none, and nothing is run).
  readSpecs(id, cx) {
    if (this.busy.specs.has(id)) return;
    this.readAt.specs[id] = Date.now();
    const def = defOf(id);
    if (!def || !specsOn() || def.specs !== true) { if (this.specs[id]?.length) { this.specs[id] = []; cx.notify(); } else this.specs[id] = []; return; }
    this.busy.specs.add(id);
    const began = Date.now();
    cx.spawn(async (cx) => {
      const one = async (args) => {
        const r = await exec(specBin(), [...args, "--workspace", id, "--json"], { timeout: 60000 }).catch(() => null);
        if (!r || r.code !== 0) return null;
        try { return JSON.parse(r.stdout); } catch { return null; }
      };
      const [dec, sp] = await Promise.all([one(["list"]), one(["spec", "list"])]);
      this.busy.specs.delete(id);
      // A read that failed keeps what the last one said.
      const items = specItems(id, dec, sp, { wsName: def.name, wsColor: wsColorOf(def, shared("workspaces.defs") ?? []) });
      if (dec || sp) {
        this.specs[id] = items;
        this.dataAt.specs[id] = began;
      }
      cx.notify();
      // What was put away for now and has changed or left.
      const left = await lookAtSpecs({ exec, marks: await this.readSince("specs", id, began), dec, sp, items, own: `${home()}/.herdr/workspaces/${id}`, missed: this.missed.specs[id] });
      this.missed.specs[id] = left?.missed;
      if (left) this.ends.push(...left.lines);
    });
  }

  // A workspace's cards in its board's finish column, each with its To try steps.
  readCards(id, cx) {
    if (this.busy.cards.has(id)) return;
    this.readAt.cards[id] = Date.now();
    const def = defOf(id);
    if (!def || !featureOn("board")) { this.cards[id] = []; return; }
    this.busy.cards.add(id);
    const dir = `${home()}/.herdr/workspaces/${id}/tasks`;
    const gen = this.cardGen[id] ?? 0, began = Date.now();
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", CARDS_SH, "sh", dir], { timeout: 15000 }).catch(() => null);
      if (!r || r.code !== 0) { this.busy.cards.delete(id); cx.notify(); return; }
      const texts = cardFiles(dir, r.stdout);
      const finish = finishOf(def.board);
      const wsColor = wsColorOf(def, shared("workspaces.defs") ?? []);
      const list = [];
      for (const [file, text] of texts) {
        const name = file.slice(dir.length + 1);
        try {
          if (!reviewItem(id, name, file, text, finish)) continue;
          // A card in review: its text as Herdr reads the file (what a tick compares and swaps against).
          const raw = await readTextFile(`${dir}/${name}`).catch(() => null);
          for (const p of picsOf(raw)) {
            if (await fs.exists(p.replace(/^~(?=\/)/, home())).catch(() => false)) this.gonePics.delete(p); else this.gonePics.add(p);
          }
          const it = this.cardItem(id, name, raw, def);
          if (it) list.push(it);
        } catch {}
      }
      this.busy.cards.delete(id);
      // A tick written meanwhile: this read may be from before it; the next one counts.
      if ((this.cardGen[id] ?? 0) !== gen) { this.readAt.cards[id] = 0; return; }
      list.sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
      this.cards[id] = list;
      this.dataAt.cards[id] = began;
      cx.notify();
      // What was put away for now and left Review.
      const before = this.missed.cards[id], soon = Boolean(before) && began - before.at < MISSED_GAP;
      const left = await lookAtCards({
        exec, missed: soon ? null : before?.ids,
        marks: (await this.readSince("review", id, began)).filter((m) => m.file?.startsWith(`${dir}/`)),
        textOf: (m) => texts.get(m.file) ?? null,
        findCard: (m) => [...texts].find(([file, text]) => cardKey(id, file, text) === m.key)?.[1] ?? null,
        cardOf: (m, text) => cardNow(m.key, id, m.file, text, finish),
      });
      this.missed.cards[id] = soon ? { at: before.at, ids: new Set([...before.ids].filter((x) => left.missed.has(x))) } : { at: began, ids: left.missed };
      this.ends.push(...left.lines);
    });
  }

  // A card file's Review item with the text it was read from (raw), or null when it isn't in review.
  cardItem(id, name, raw, def = defOf(id)) {
    if (typeof raw !== "string" || !def) return null;
    const it = reviewItem(id, name, `${home()}/.herdr/workspaces/${id}/tasks/${name}`, raw, finishOf(def.board), { wsName: def.name, wsColor: wsColorOf(def, shared("workspaces.defs") ?? []) });
    return it ? { ...it, toTryItems: it.toTryItems.map((x) => picsLeft(x, this.gonePics)), name, raw } : null;
  }
  // A card as it is now in the list (text: its file's text now; null or not in review: it leaves the list).
  putCard(it, text) {
    const list = this.cards[it.workspace] ?? [];
    const next = typeof text === "string" ? this.cardItem(it.workspace, it.name, text) : null;
    this.cards[it.workspace] = list.flatMap((x) => (x.key === it.key ? (next ? [next] : []) : [x]));
  }

  // A To try box clicked: tick it, or take the tick off, in the card's file. Only when the file is still the
  // text the row was drawn from, and written with compare-and-swap (writeTextFile replaces it only while it is
  // that text). Changed on disk (or gone): nothing is written, the row says so and shows the card as it is now.
  toggleTry(it, n, cx) {
    const step = it?.toTryItems?.[n];
    if (!step || this.trying.has(it.key)) return;
    this.trying.add(it.key);
    this.cardGen[it.workspace] = (this.cardGen[it.workspace] ?? 0) + 1;
    cx.spawn(async (cx) => {
      try {
        const cur = await readTextFile(it.file).catch(() => null);
        const refuse = (text, why) => { this.tryNotes[it.key] = { text: why, tone: "blocked" }; this.putCard(it, text); };
        if (cur == null) return refuse(null, "Its file isn't there any more.");
        if (cur !== it.raw) return refuse(cur, "It changed on disk: this is how it is now. Nothing was ticked.");
        const next = withToTry(cur, n, !step.checked);
        if (next == null) return refuse(cur, "Its To try changed: this is how it is now. Nothing was ticked.");
        try { await writeTextFile(it.file, next, cur); }
        catch {
          const now = await readTextFile(it.file).catch(() => null);
          return refuse(now, "It changed on disk as it was written: this is how it is now. Nothing was ticked.");
        }
        delete this.tryNotes[it.key];
        this.putCard(it, next);
      } finally {
        this.trying.delete(it.key);
        cx.notify();
      }
    });
  }

  // Opens a row in place (kind "allow" or "reply"), or closes it when it's the open one; a second press within
  // 400 ms (the rest of a double-click) doesn't count. The bell's toggle.
  toggle(it, kind, cx) {
    const now = Date.now();
    if (!it || tooSoon(this.toggledAt, now, 400)) return;
    this.toggledAt = now;
    const was = this.open;
    this.menu = null; // one menu, or one row opened in place
    this.collapse(null);
    if (was?.key === it.key && was.kind === kind) { cx.notify(); return; }
    this.open = { key: it.key, kind };
    if (kind === "reply") this.openReply(it, cx);
    cx.notify();
  }
  // Closes the open row; a Reply's text stays in DRAFTS, and the screen takes the keyboard back from its box.
  collapse(cx) {
    if (!this.open) return;
    if (this.open.kind === "reply" && this.replyIn) {
      const box = this.replyIn;
      setDraft(this.peek?.address, box.value());
      if (this.replyFocused) { box.blur(); this.replyFocused = false; this.handle.focus(); }
      this.replyIn = null;
      box.release();
    }
    this.open = null;
    this.peek = null;
    this.slidAt = Date.now();
    cx?.notify();
  }
  // A Reply opens: a box of its own (with what was typed for that agent before), its screen read at once.
  openReply(it, cx) {
    const r = it.bell?.reply;
    if (!r) return;
    if (this.replyIn) { setDraft(this.peek?.address, this.replyIn.value()); this.replyIn.release(); this.replyIn = null; }
    const box = InputState.new({ placeholder: `Reply to ${r.name}`, value: draftOf(r.address) });
    this.replyIn = box;
    box.on("change", (_e, cx) => {
      if (this.replyIn !== box) return;
      setDraft(r.address, box.value());
      if (this.open) delete this.notes[this.open.key];
      cx.notify();
    });
    box.on("submit", (_e, cx) => {
      if (this.replyIn !== box) return;
      const cur = this.bell().blocked.find((x) => x.key === this.open?.key);
      if (cur?.bell?.reply) this.sendReply(cur, cx);
    });
    box.on("focus", (_e, cx) => { if (this.replyIn === box) { this.replyFocused = true; cx.notify(); } });
    box.on("blur", (_e, cx) => { if (this.replyIn === box) { this.replyFocused = false; cx.notify(); } });
    this.peek = { address: r.address, lines: [], ok: false, err: null, busy: false, readAt: 0, at: 0 };
    box.focus();
    cx.timer.after(150, () => { if (this.replyIn === box && this.open?.kind === "reply") box.focus(); });
    this.readPeek(cx);
  }
  // The open Reply's screen, read again (hc read --lines 0): the lines change only when the screen did.
  readPeek(cx) {
    const p = this.peek;
    if (!p || p.busy || checking()) return;
    p.busy = true;
    const address = p.address;
    cx.spawn(async (cx) => {
      const r = await hc(["read", "--lines", "0", "--", address]).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
      const q = this.peek;
      if (!q || q.address !== address) return;
      q.busy = false;
      q.readAt = Date.now();
      let changed = false;
      if (r.code !== 0) { changed = q.ok || q.err !== hcWhy(r); q.ok = false; q.err = hcWhy(r); }
      else {
        const lines = screenLines(r.stdout);
        if (!q.ok || !sameScreen(lines, q.lines)) { q.lines = lines; q.at = Date.now(); changed = true; if (lines.length) this.peekScroll.scroll_to_item(lines.length - 1); }
        q.ok = true;
        q.err = null;
      }
      if (changed) cx.notify();
    });
  }
  // A few times a second while shown: the open row gone closes; an answer that came in is taken (a Reply sent
  // forgets its text and closes; one refused because the screen changed shows the new screen); the open Reply's
  // screen is read again every PEEK_EVERY.
  housekeep(cx) {
    if (!this.showing || (!this.open && !Object.keys(this.asks).length)) return;
    const now = Date.now();
    let changed = false;
    if (this.open) {
      const { shown } = this.view();
      if (![...shown.blocked, ...shown.allow].some((x) => x.key === this.open.key)) { this.collapse(null); changed = true; }
    }
    const answers = shared(ANSWERS_KEY) ?? {};
    for (const [key, p] of Object.entries(this.asks)) {
      const a = answers[p.id];
      if (!a || p.seen) continue;
      p.seen = true;
      changed = true;
      // A hand the switcher refused (already handed, it doesn't need anyone now): its why, for a while.
      if (p.kind === "hand") {
        if (a.state === "failed") { this.notes[key] = { text: a.why, tone: "blocked", at: now }; cx.timer.after(HAND_NOTE_MS + 100, (cx) => cx.notify()); }
        continue;
      }
      if (p.kind !== "reply") continue;
      if (a.state === "done") {
        // A quick answer sent only its own line: what's typed stays, in the box and for the next Reply.
        if (!p.quick) setDraft(p.address, "");
        if (this.open?.key === key) { if (!p.quick) this.replyIn?.set_value(""); this.collapse(null); }
        delete this.asks[key];
      } else if (Array.isArray(a.screen) && this.open?.key === key && this.peek?.address === p.address && !sameScreen(a.screen, this.peek.lines)) {
        this.peek.lines = a.screen; this.peek.ok = true; this.peek.err = null; this.peek.at = now;
        if (a.screen.length) this.peekScroll.scroll_to_item(a.screen.length - 1);
      }
    }
    if (this.open?.kind === "reply" && this.peek && !this.peek.busy && now - this.peek.readAt >= PEEK_EVERY) this.readPeek(cx);
    if (changed) cx.notify();
  }
  // Allow on an open row: notif.js allowPress decides (the bell's guards), then the switcher reads the file
  // again and allows only that exact text.
  pressAllow(it, cx) {
    const now = Date.now();
    const pend = this.asks[it.key];
    const d = this.drawn[it.key];
    const fresh = this.bell().allow.find((x) => x.key === it.key)?.bell?.allow ?? null;
    const v = allowPress({ pending: pend ? askState((shared(ANSWERS_KEY) ?? {})[pend.id], pend.at, now, ALLOW_WAIT_MS) : null, drawn: d, fresh, slidAt: this.slidAt, here: switcherHere(), now });
    if (!v.go) { if (v.note) { this.notes[it.key] = v.note; cx.notify(); } return; }
    delete this.notes[it.key];
    const id = ask("allow", { item: it.key, workspace: fresh.ws, name: fresh.name, part: fresh.part, text: d.text });
    this.asks[it.key] = { id, at: now, kind: "allow", seen: false };
    cx.timer.after(ALLOW_WAIT_MS + 100, (cx) => cx.notify());
    cx.notify();
  }
  // Send (or Enter) on an open Reply: notif.js replyPress decides, then the switcher reads the screen again and
  // types it in only while it's unchanged.
  // quick: a quick answer's line, sent in place of what's typed (which stays where it is).
  sendReply(it, cx, quick = null) {
    const now = Date.now();
    const p = this.peek, text = quick ?? String(this.replyIn?.value() ?? "").trim();
    const pend = this.asks[it.key];
    const v = replyPress({ pending: pend ? askState((shared(ANSWERS_KEY) ?? {})[pend.id], pend.at, now, REPLY_WAIT_MS) : null, text, peek: p, address: it.bell?.reply?.address, slidAt: this.slidAt, here: switcherHere(), now });
    if (!v.go) { if (v.note) { this.notes[it.key] = v.note; cx.notify(); } return; }
    delete this.notes[it.key];
    const id = ask("reply", { item: it.key, address: p.address, text, screen: p.lines });
    this.asks[it.key] = { id, at: now, kind: "reply", address: p.address, seen: false, quick: quick != null };
    cx.timer.after(REPLY_WAIT_MS + 100, (cx) => cx.notify());
    cx.notify();
  }
  // ⌥-click on a quick answer: its line at the end of what's typed, and the box has the keyboard, its cursor at
  // the end. Nothing is sent.
  addQuick(line, cx) {
    const box = this.replyIn;
    if (!box || !this.open) return;
    const text = withQuick(box.value(), line);
    box.set_value(text);
    setDraft(this.peek?.address, text);
    delete this.notes[this.open.key];
    box.focus();
    box.set_selected_range({ start: text.length, end: text.length });
    cx.notify();
  }
  // A failed run's Investigate: the switcher starts the reviewer preset in the run's workspace, told about the run
  // (the bell's). Not within 500 ms of rows moving; with the switcher away, the row says so.
  pressInvestigate(it, cx) {
    const inv = it.bell?.investigate;
    if (!inv || tooSoon(this.slidAt, Date.now())) return;
    if (!switcherHere()) { this.notes[it.key] = { text: AWAY_WORDS, tone: "muted" }; cx.notify(); return; }
    setShared("workspaces.launch", { workspace: inv.ws, name: "reviewer", run: { id: inv.runId }, at: Date.now() });
    this.notes[it.key] = { text: "A reviewer is starting: it says why, changing nothing.", tone: "muted" };
    cx.notify();
  }
  // Hand to agent on a pull request row (the bell's): the switcher puts an agent on it, and the row's detail says how
  // it goes. The same guards as the bell's (notif.js handPress); a refusal shows for a while.
  pressHand(it, cx) {
    const h = it.bell?.hand;
    if (!h) return;
    const now = Date.now();
    const pend = this.asks[it.key]?.kind === "hand" ? this.asks[it.key] : null;
    const v = handPress({ pending: pend ? askState((shared(ANSWERS_KEY) ?? {})[pend.id], pend.at, now, HAND_WAIT_MS) : null, slidAt: this.slidAt, here: switcherHere(), now });
    if (!v.go) { if (v.note) { this.notes[it.key] = v.note; cx.notify(); } return; }
    delete this.notes[it.key];
    const id = ask("hand", { item: it.key, key: h.key, number: h.number });
    this.asks[it.key] = { id, at: now, kind: "hand", seen: false };
    cx.timer.after(HAND_WAIT_MS + 100, (cx) => cx.notify());
    cx.notify();
  }
  // A row's own button (Open Accounts on a run held for a sign-in): its target, through the switcher.
  pressButton(it, cx) {
    const b = it.bell?.button;
    if (!b?.target || tooSoon(this.slidAt, Date.now())) return;
    if (!switcherHere()) { this.notes[it.key] = { text: AWAY_WORDS, tone: "muted" }; cx.notify(); return; }
    ask("open", { target: b.target });
  }

  // What the screen shows now: the scope's workspaces, the seven sections without what's hidden, what's under
  // Hidden (null until it was read) and the lines for Not nows that are used up.
  view() {
    const all = this.everywhere();
    const ids = this.scopeIds();
    const sections = { ...emptySections(), ...this.bell() };
    sections.mac = phonesOn() ? this.phones.rows.filter((r) => !this.phones.gone.has(r.key)) : [];
    // Specs turned off (everywhere, or for a workspace) counts at once, before the next read.
    sections.specs = specsOn() ? ids.filter((id) => defOf(id)?.specs === true).flatMap((id) => this.specs[id] ?? []) : [];
    sections.review = ids.flatMap((id) => this.cards[id] ?? []);
    const defs = shared("workspaces.defs") ?? [];
    const store = shared(ALWAYS_KEY)?.ws ?? {};
    sections.agents = alwaysSection(Object.values(store).flatMap((w) => (w?.agents ?? []).flatMap((a) => a.items ?? [])),
      { names: Object.fromEntries(defsNow().map((d) => [d.id, d.name])), colorOf: (id) => { const d = defOf(id); return d ? wsColorOf(d, defs) : null; } });
    const kept = scoped(sections, ids, all);
    const now = Date.now(), done = shared(STORE_KEY)?.dismissed ?? {};
    for (const [key, at] of this.dismissed) if (done[key] != null || now - at >= DISMISS_WAIT) this.dismissed.delete(key);
    kept.blocked = kept.blocked.filter((x) => !this.dismissed.has(x.key));
    if (!this.putRead) return { all, ids, shown: emptySections(), hidden: null, over: [] };
    const listAt = listTimes(shared), v = putView(kept, this.putState(), { ids, all, listAt });
    return { all, ids, shown: v.shown, hidden: v.hidden, over: v.over, listAt };
  }

  setScope(scope, cx) {
    if (SCOPE === scope) return;
    SCOPE = scope;
    this.away = null;
    this.paged = null; this.stepPaged = null; // the other scope's rows start at their first ones
    this.menu = null;
    this.hiddenOpen = false;
    this.tick(cx);
    cx.notify();
  }

  // A row's click: to its thing (the header comment says where). Not with the switcher away (but a pull
  // request's page, which the browser opens).
  jump(it, sec, cx) {
    if (sec === "prs") { openLink(it.url); return; }
    if (!switcherHere()) { this.away = it.key; cx.notify(); return; }
    this.away = null;
    const active = shared("workspaces.active") ?? null;
    // Another workspace's agent or tab: that workspace first, so an empty one's block gives way. One another
    // window shows: the switcher opens it there (the bell's target is sent as it is).
    const toWorkspace = () => { if (it.workspace && it.workspace !== active && defOf(it.workspace)) setShared("workspaces.active", it.workspace); };
    if (sec === "blocked" && it.kind === "agent" && it.terminal) {
      if (sendElsewhere(it.workspace, { kind: "agent", terminal: String(it.terminal) })) return;
      setShared("workspaces.screen", null);
      toWorkspace();
      run("agent.focus", { terminal: String(it.terminal) });
      return;
    }
    // A run's red update (failed, no outcome, didn't start) is read by the click, as the bell's click reads it,
    // so it leaves this list once it's been looked at; the rest stay while they wait.
    const group = it.bell?.group === "updates" ? "updates" : "needs";
    if (sec === "blocked" && it.status === "needs_you" && it.bell?.target) {
      if (!heldElsewhere(it.workspace)) toWorkspace();
      ask("open", { item: it.key, target: it.bell.target, pinned: true, group });
      return;
    }
    if (sec === "blocked" || sec === "allow") {
      if (!it.name) return;
      ask("open", { item: it.key, target: { kind: "automation", ws: it.global || !it.workspace ? "*" : it.workspace, name: it.name }, pinned: true, group });
      return;
    }
    if (sec === "mac") { ask("open", { target: { kind: "action", name: "ws-switcher.settings/phone" } }); return; }
    // An always-on agent's finding: its agent's screen, with its saved report (the check that found it may be long over).
    // The assistant's task: that one, open, on the assistant's page (kept in its own workspace, whatever the task's is).
    const home = it.home ?? it.workspace;
    if (sec === "agents" && PLAIN.test(String(home ?? "")) && PLAIN.test(String(it.agent ?? ""))) {
      ask("open", { target: { kind: "action", name: `ws-switcher.show/agent/${home}/${it.agent}${it.task && PLAIN.test(it.task) ? `/${it.task}` : ""}` } });
      return;
    }
    if (sec === "specs" && PLAIN.test(String(it.workspace ?? ""))) {
      const specs = it.kind === "spec" ? { workspace: it.workspace, spec: it.id } : { workspace: it.workspace, id: it.id };
      ask("open", { target: { kind: "action", name: `ws-switcher.show/specs/${it.workspace}`, specs } });
      return;
    }
    if (sec === "review" && PLAIN.test(String(it.workspace ?? ""))) {
      const card = PLAIN.test(String(it.id ?? "")) ? `/${it.id}/reveal` : "";
      ask("open", { target: { kind: "action", name: `ws-switcher.show/board/${it.workspace}${card}` } });
    }
  }

  // Above a section's drawn rows once its first ones gave way: "Show 20 earlier" (longlistfacts.js).
  earlierRow(id, w, t, page = (p, cx) => this.page(p, cx), px = 16) {
    const text = earlierLine(w);
    if (!text) return null;
    return h_flex().flex_none().px(px).py(4).items_center().text_size(12)
      .child(div().id(id).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8))
        .on_click((_e, cx) => { page(pressEarlier(w), cx); }).child(text));
  }
  // Under a section's drawn rows when some aren't drawn: "180 more · Show 20 more", the link in accent.
  moreRow(id, w, t, page = (p, cx) => this.page(p, cx), px = 16) {
    const m = moreLine(w);
    if (!m) return null;
    return h_flex().flex_none().px(px).py(4).gap(4).items_center().text_size(12).text_color(t.dim)
      .child(`${m.count} ·`)
      .child(div().id(id).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8))
        .on_click((_e, cx) => { page(pressMore(w), cx); }).child(m.action));
  }
  // A card's steps window moved (the same 500 ms hold as a section's).
  pageSteps(p, cx) {
    this.stepPaged = p;
    this.slidAt = Date.now();
    cx.notify();
  }
  // A section's window moved: the rows under the pointer moved with it (no button press for 500 ms).
  page(p, cx) {
    this.paged = p;
    this.slidAt = Date.now();
    cx.notify();
  }

  render() {
    const t = theme();
    // While a row is open in place, Esc closes that row (as in the bell's list), not the screen. Only Esc
    // (overlay.close): Cmd/Ctrl+W (tab.close, pane.close) keeps closing the tab, since this is a screen.
    // Put away's menu closes before anything else.
    const shell = v_flex().id("inbox").track_focus(this.handle).size_full().min_h(0).bg(t.canvas).text_size(13).text_color(t.foreground)
      .when(Boolean(this.open) || Boolean(this.menu), (el) => el.on_action("overlay.close", (_e, cx) => { cx.stop_propagation(); if (this.menu) this.closeMenu(cx); else this.collapse(cx); }));
    if (!featureOn("notifications")) {
      return shell.items_center().justify_center().text_size(12.5).text_color(t.dim).child("Needs you is off with Notifications, in Settings > Features.");
    }
    const now = Date.now();
    const active = shared("workspaces.active") ?? null;
    const def = defOf(active);
    const { all, ids, shown, hidden, over, listAt } = this.view();
    this.over = over; // written from the timer: a task started while rendering never gets to run
    const total = totalOf(shown);
    const reading = !this.putRead || ids.some((id) => this.readAt.cards[id] == null || this.busy.cards.has(id) && !this.cards[id] || this.busy.specs.has(id) && !this.specs[id]);
    const state = this.putState();
    const hasHidden = Boolean(hidden && (hidden.things.length || hidden.workspaces.length));
    if (this.menu && !(shown[this.menu.section] ?? []).some((x) => x.key === this.menu.key)) this.menu = null;
    if (hidden && !hasHidden) this.hiddenOpen = false; // it's folded again the next time something is in it
    // Hidden's rows, in their order: archived workspaces, each with its things when opened, then single things.
    const hiddenRows = !hasHidden || !this.hiddenOpen ? [] : [
      ...hidden.workspaces.flatMap((w) => [{ key: `hidden-ws:${w.ws}`, w },
        ...(this.openWs.has(w.ws) ? w.things.map((x) => ({ key: `hidden-in:${x.section}:${x.key}`, x, inner: true })) : [])]),
      ...hidden.things.map((x) => ({ key: `hidden:${x.section}:${x.key}`, x })),
    ];

    const markOf = (name, color, size = 14) => h_flex().size(size).flex_none().rounded(4).bg(color ? (String(color).startsWith("#") ? color : t[color] ?? t.accent) : t.dim)
      .items_center().justify_center().text_size(Math.round(size * 0.62)).font_bold().text_color("#ffffff").child([...String(name || "?")][0].toUpperCase());
    // The scope chips (the package's chip: 26 px, 13 px corners; on: an accent border on `selected`).
    const chip = (id, on, label, go, { off = false, tip = null } = {}) => h_flex().id(id).h(26).px(10).flex_none().items_center().rounded(13).border_1()
      .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(12).text_color(on ? t.foreground : t.muted)
      .when(off, (el) => el.opacity(0.5))
      .when(!off, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => { if (!off) go(cx); })
      .child(label);
    const header = h_flex().id("inbox-head").h(48).flex_none().px(16).gap(10).items_center().border_b(1).border_color(t.border)
      .when(!all && Boolean(def), (el) => el.child(markOf(def.name, wsColorOf(def, shared("workspaces.defs") ?? []), 20)))
      .child(div().flex_none().font_semibold().child("Needs you"))
      .child(div().text_size(12).text_color(t.dim).child(total ? `${total} waiting${all ? ` across ${ids.length === 1 ? "1 workspace" : `${ids.length} workspaces`}` : def ? ` in ${def.name}` : ""}` : reading ? "Reading…" : ""))
      .child(div().flex_1())
      .child(h_flex().flex_none().gap(6).items_center()
        .child(chip("inbox-scope-here", !all, "This workspace", (cx) => this.setScope("here", cx),
          def ? { tip: def.name } : { off: true, tip: "Choose a workspace in the switcher first" }))
        .child(chip("inbox-scope-all", all, "Everywhere", (cx) => this.setScope("all", cx))));

    // Rows that came, went or moved: a button may have slid under the pointer (no press for 500 ms).
    const ids2 = [state.broken ? "broken" : "", ...SECTIONS.flatMap((x) => (shown[x.key] ?? []).map((it) => it.key)), hasHidden ? "hidden" : "", ...hiddenRows.map((r) => r.key)].join("\n");
    if (this.lastIds !== undefined && this.lastIds !== ids2) this.slidAt = now;
    this.lastIds = ids2;
    // What's hidden can't be read: everything shows, said on one quiet line at the top.
    const brokenLine = state.broken ? div().id("inbox-broken").w_full().flex_none().px(16).py(8).border_b(1).border_color(t.border).text_size(12).text_color(t.muted)
      .child(`Everything shows. ${BROKEN_WHY}`) : null;
    if (!total && !hasHidden) {
      return shell.child(header)
        .when(Boolean(brokenLine), (el) => el.child(brokenLine))
        .child(v_flex().id("inbox-empty").flex_1().min_h(0).items_center().justify_center().gap(6).px(20)
          .child(h_flex().size(34).rounded(9).bg(t.raised).items_center().justify_center().text_color(t.dim).child(svg("mods/ws-inbox/bell.svg").size(15)))
          .child(div().pt(4).text_size(13).font_medium().text_color(t.foreground).child(reading ? "Reading…" : EMPTY_WORDS))
          .child(div().max_w(360).text_size(12).text_color(t.dim).text_center()
            .child("Agents waiting on you, what your always-on agents found, failed runs, checks to allow, specs waiting for you, cards in Review and pull requests needing attention show here.")));
    }

    const tones = { mac: t.working, blocked: t.blocked, agents: t.blocked, allow: t.blocked, specs: t.working, review: t.done, prs: t.blocked };
    // A section's label (the bell's: small capitals, its count at the right).
    const label = (s, n) => h_flex().id(`inbox-sec-${s.key}`).h(28).flex_none().px(16).pt(10).pb(4).items_center().justify_between()
      .text_size(10.5).font_semibold().text_color(t.dim).child(s.title.toUpperCase()).child(String(n));
    const where = (it, sec) => {
      if (sec === "mac") return it.place;
      const own = sec === "agents" ? it.agentName : sec === "specs" ? (it.kind === "decision" ? "Specs · Decisions" : "Specs") : sec === "review" ? "Board · Review"
        : sec === "prs" ? `Board · ${it.card ?? ""}` : it.bell?.place ?? "";
      return [all ? it.wsName || (it.global ? "Every workspace" : "") : "", own].filter(Boolean).join(" · ");
    };
    const titleOf = (it, sec) => (sec === "agents" || sec === "mac" ? it.title : sec === "specs" ? it.title || it.id : sec === "review" ? `${it.id} ${it.title}` : sec === "prs" ? `PR #${it.number ?? "?"}${it.title ? ` ${it.title}` : ""}` : it.bell?.title ?? it.text);
    const detailOf = (it, sec) => (sec === "mac" ? this.notes[it.key]?.text ?? it.reason : sec === "agents" ? [it.reason, it.by ? `From ${it.by}` : "", it.next ? `Next: ${it.next}` : ""].filter(Boolean).join(" · ") : sec === "specs" ? it.text.replace(/^.*? — /, "") + (it.title ? ` · ${it.id}` : "")
      : sec === "review" ? (it.toTryTotal ? `${it.toTryUnchecked} of ${it.toTryTotal} To try unchecked${it.toTryFailed ? `, ${it.toTryFailed} didn't work` : ""}` : "No To try steps")
      : sec === "prs" ? it.reason : it.bell?.detail ?? "");
    const answers = shared(ANSWERS_KEY) ?? {};
    const stop = (_e, cx) => cx.stop_propagation();
    // A quiet button on a row's place line (the bell's: Show, Reply, Investigate, Open Accounts); "Hide" while it's open.
    const smallBtn = (id, label, on, go) => h_flex().id(id).h(20).min_w(52).px(8).flex_none().rounded(4).items_center().justify_center()
      .text_size(11.5).border(1).border_color(on ? t.accent : t.input).bg(on ? t.selected : t.canvas).text_color(on ? t.foreground : t.muted)
      .cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); go(cx); })
      .child(on ? "Hide" : label);
    // Put away, in the small buttons' look, on the row under the pointer or whose menu is open. A press while the menu
    // is open closes it (the press beside the menu did already).
    const awayBtn = (it, sec, id, open) => {
      const button = h_flex().id(`${id}-away`).h(20).px(8).gap(4).flex_none().rounded(4).items_center().justify_center()
        .text_size(11.5).border(1).border_color(t.input).bg(open ? t.hover : t.canvas).text_color(open ? t.foreground : t.muted)
        .cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.awaySkip = this.menuShut?.key === it.key && Date.now() - this.menuShut.at < 100; })
        .on_click((_e, cx) => {
          cx.stop_propagation();
          if (this.awaySkip) { this.awaySkip = false; return; }
          if (this.menu?.key === it.key) this.closeMenu(cx); else this.openMenu(it, sec, shown, listAt, cx);
        })
        .child("Put away").child(svg("mods/workspace-chrome/chevron-down.svg").size(10));
      return Popup.new(`${id}-away-popup`, button).anchor("top_right").flex_none().when(open, (el) => el.content(awayMenu()));
    };
    // The menu, about its row as it was when it opened. For a row of a workspace that isn't archived, the two for all
    // of it too.
    const awayMenu = () => {
      const m = this.menu, it = m.item, sec = m.section, def = it.workspace ? defOf(it.workspace) : null;
      // (Near the window's foot the menu opens over its own button: a double-click's second half picks nothing.)
      const option = (oid, words, sub, go) => v_flex().id(oid).px(9).py(6).flex_none().rounded(6).cursor_pointer().hover((st) => st.bg(t.hover))
        .on_click((e, cx) => { cx.stop_propagation(); if (!(e?.click_count > 1)) go(cx); })
        .child(div().text_size(13).child(words)).child(div().text_size(11.5).text_color(t.muted).child(sub));
      const later = sec !== "blocked" ? "Shows again when something about it changes" : it.kind === "run" ? "Shows again when another run fails" : it.status === "quiet" ? "Shows again when it goes quiet another time" : "Shows again when it asks something new";
      const box = v_flex().id("inbox-away-menu").w(MENU_W).mt(4).p(5).rounded(9).shadow_md().border_1().border_color(t.input).bg(t.popover).text_color(t.foreground).cursor_default()
        .on_mouse_down_out((_e, cx) => { this.menuShut = { key: m.key, at: Date.now() }; this.closeMenu(cx); })
        .on_mouse_down("left", stop).on_mouse_down("right", stop).on_click(stop)
        .child(option("inbox-away-later", "Not now", later, (cx) => this.putAway("later", cx)))
        .when(howFor(sec).includes("archive"), (el) => el.child(option("inbox-away-archive", "Archive", "Stays away until you bring it back", (cx) => this.putAway("archive", cx))));
      if (!def || Object.hasOwn(state.archived, it.workspace)) return box;
      const n = m.rows.specs.length + m.rows.review.length;
      return box
        .child(div().h(1).flex_none().mx(4).my(5).bg(t.border))
        .child(h_flex().px(9).pt(5).pb(2).flex_none().gap(6).items_center().text_size(11).text_color(t.dim)
          .child(markOf(def.name, wsColorOf(def, shared("workspaces.defs") ?? []), 12))
          .child(div().flex_1().min_w(0).truncate().child(`Specs, decisions and cards of ${def.name}`)))
        .when(n > 0, (el) => el.child(option("inbox-away-ws-later", `Not now, all ${n}`, "What's new there still shows", (cx) => this.putWorkspace("later", cx))))
        .child(option("inbox-away-ws-archive", `Archive ${def.name}`, "Hides what comes later too", (cx) => this.putWorkspace("archive", cx)));
    };
    // A panel's buttons, as a dialog's footer draws them: the quiet one, then the main one (solid) at the right.
    const panelBtn = (id, label, main, enabled, go, why = null) => h_flex().id(id).h(26).px(12).flex_none().rounded(6).items_center().justify_center()
      .text_size(12).font_medium().border(1).border_color(main ? t.solid : t.input).bg(main ? t.solid : t.raised).text_color(main ? t.solid_foreground : t.foreground)
      .when(!enabled, (el) => el.opacity(0.45))
      .when(enabled, (el) => el.cursor_pointer().hover((st) => st.opacity(0.88)))
      .when(!enabled && Boolean(why), (el) => el.tooltip(why))
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); if (enabled) go(cx); })
      .child(label);
    const noteLine = (id, note, hint) => div().id(id).flex_1().min_w(0).truncate().text_size(11.5)
      .text_color(note ? (note.tone === "blocked" ? t.blocked : t.muted) : t.dim)
      .when(Boolean(note?.text ?? hint), (el) => el.tooltip(note?.text ?? hint)).child(note?.text ?? hint ?? "");
    // An Allow row opened: the exact text (every line, the box scrolls when it's long), where it runs, Allow.
    const allowPanel = (it, id) => {
      const a = it.bell.allow;
      if (this.drawn[it.key]?.text !== a.text || this.drawn[it.key]?.part !== a.part) {
        const was = this.drawn[it.key];
        this.drawn[it.key] = { text: a.text, part: a.part, at: now };
        delete this.asks[it.key];
        delete this.notes[it.key];
        if (was && was.part === a.part) this.notes[it.key] = { text: "It changed on disk: read it again.", tone: "blocked" };
      }
      const pend = this.asks[it.key];
      const st = pend ? askState(answers[pend.id], pend.at, now, ALLOW_WAIT_MS) : null;
      const note = this.notes[it.key] ?? (st?.state === "busy" ? { text: "Allowing…", tone: "muted" } : st?.state === "done" ? { text: "Allowed. It runs from its next start.", tone: "muted" }
        : st?.state === "failed" ? { text: st.why, tone: "blocked" } : null);
      const folder = /^[/~]/.test(a.folder) ? tilde(a.folder) : a.folder.charAt(0).toLowerCase() + a.folder.slice(1);
      const runsIn = folder ? `Runs in ${folder}${a.part === "script" ? `, with ${a.shell}` : ""}` : a.part === "script" ? `Runs with ${a.shell}` : "";
      return v_flex().id(`${id}-panel`).mt(8).flex_none().min_w(0).on_mouse_down("left", stop).on_click(stop)
        .child(v_flex().id(`${id}-code`).h(codeBoxHeight(a.text)).flex_none().overflow_y_scrollbar().px(10).py(8).rounded(6).bg(t.raised)
          .font_family("JetBrains Mono").text_size(11.5).line_height(`${CODE_LINE}px`).text_color(t.foreground)
          .children(a.text.split("\n").map((line) => div().w_full().child(line || " "))))
        .child(div().id(`${id}-folder`).h(18).mt(6).flex_none().min_w(0).truncate().text_size(11.5).text_color(t.muted)
          .when(Boolean(runsIn), (el) => el.tooltip(runsIn)).child(runsIn))
        .child(h_flex().h(26).mt(8).flex_none().gap(6).items_center()
          .child(noteLine(`${id}-note`, note, null))
          .child(panelBtn(`${id}-open`, "Open", false, true, (cx) => this.jump(it, "allow", cx)))
          .child(panelBtn(`${id}-allow`, "Allow", true, !st || st.state === "failed", (cx) => this.pressAllow(it, cx), st?.state === "done" ? "Allowed" : "Allowing…")));
    };
    // The open Reply's lines as drawn (one line while it reads or can't).
    const peekShown = () => {
      const p = this.peek;
      if (!p?.ok) return { lines: [p?.err ? `Couldn't read its screen: ${p.err}` : "Reading its screen…"], dim: true };
      return p.lines.length ? { lines: p.lines, dim: false } : { lines: ["(Its screen is empty.)"], dim: true };
    };
    // A Reply's quick answers, a pill each on one line that never wraps: a click sends its line, ⌥ with it puts the
    // line in the box. Off (dimmed, Send's why as the tooltip) exactly while nothing could be sent.
    const quickRow = (id, lines, off, press) => {
      const cuts = quickCuts(lines), mac = window()?.platform === "macos";
      return h_flex().h(QUICK_H).mt(8).flex_none().min_w(0).gap(QUICK_GAP).items_center()
        .children(lines.map((line, n) => h_flex().id(`${id}-quick-${n}`).h(QUICK_H).px(QUICK_PAD).min_w(0).flex_shrink(quickShrink(cuts[n])).items_center().rounded(QUICK_H / 2)
          .border(1).border_color(t.input).bg(t.canvas).text_size(QUICK_TEXT).text_color(t.foreground)
          .when(Boolean(off), (el) => el.opacity(0.45))
          .when(!off, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)))
          .tooltip(quickTip(line, off, mac))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((e, cx) => { cx.stop_propagation(); if (!off) press(line, Boolean(e?.modifiers?.alt), cx); })
          .child(div().min_w(0).truncate().child(line))));
    };
    // A Reply opened: the agent's whole screen, the quick answers, a box and Send.
    const replyPanel = (it, id) => {
      const shownPeek = peekShown();
      const pend = this.asks[it.key];
      const st = pend ? askState(answers[pend.id], pend.at, now, REPLY_WAIT_MS) : null;
      const busy = st?.state === "busy";
      const typed = String(this.replyIn?.value() ?? "").trim();
      const menu = Boolean(this.peek?.ok) && isMenuScreen(this.peek.lines);
      const off = replyOff({ busy, peek: this.peek });
      const canSend = !off && Boolean(typed);
      const why = off ?? (!typed ? "Type a reply first" : null);
      const quick = quickReplies(settings());
      const note = (menu ? { text: MENU_NOTE, tone: "muted" } : null) ?? this.notes[it.key]
        ?? (busy ? { text: "Sending…", tone: "muted" } : st?.state === "failed" ? { text: st.why, tone: "blocked" } : null);
      return v_flex().id(`${id}-panel`).mt(8).flex_none().min_w(0).on_mouse_down("left", stop).on_click(stop)
        .child(v_flex().id(`${id}-screen`).h(peekBoxHeight(shownPeek)).flex_none().overflow_y_scrollbar().track_scroll(this.peekScroll)
          .px(10).py(6).rounded(6).bg(t.raised)
          .font_family("JetBrains Mono").text_size(11).line_height(`${PEEK_LINE}px`).text_color(shownPeek.dim ? t.dim : t.muted)
          .children(shownPeek.lines.map((line) => div().w_full().child(line || " "))))
        .when(quick.length > 0, (el) => el.child(quickRow(id, quick, off, (line, alt, cx) => (alt ? this.addQuick(line, cx) : this.sendReply(it, cx, line)))))
        .child(h_flex().h(28).mt(8).flex_none().gap(6).items_center()
          .child(h_flex().id(`${id}-box`).flex_1().min_w(0).h(28).px(8).items_center().rounded(6).border_1()
            .border_color(this.replyFocused ? t.accent : t.input).bg(t.background).cursor_text()
            .child(this.replyIn ? Input.new(this.replyIn).w_full().text_size(12).text_color(t.foreground) : null))
          .child(panelBtn(`${id}-send`, "Send", true, canSend, (cx) => this.sendReply(it, cx), why)))
        .child(h_flex().h(16).mt(6).flex_none().min_w(0)
          .child(noteLine(`${id}-note`, note, "Enter sends it · it answers what its screen shows")));
    };
    // A card's To try steps, a box each (Worktrees' checkbox look); a click ticks it in the card's file.
    // At most the steps' share of the ceiling are drawn (inboxlistfacts.js TRY_ROWS, all cards together), each card's rest
    // under its own "N more · Show N more"; a step keeps its place in the card (a tick writes that line).
    const tryList = (it, id) => {
      const w = drawn.steps.get(it.key);
      const steps = it.toTryItems.map((x, n) => ({ ...x, n }));
      const shownSteps = w ? drawnOf(steps, w) : steps.slice(0, 0);
      const earlier = w ? this.earlierRow(`${id}-try-earlier`, w, t, (p, cx) => this.pageSteps(p, cx), 4) : null;
      const more = w ? this.moreRow(`${id}-try-more`, w, t, (p, cx) => this.pageSteps(p, cx), 4) : null;
      return v_flex().id(`${id}-try`).mt(6).flex_none().min_w(0).gap(2)
      .when(Boolean(earlier), (el) => el.child(earlier))
      .children(shownSteps.map(({ n, ...x }) => tryStep(t, `${id}-try-${n}`, x, { now, press: { busy: this.trying.has(it.key), go: (cx) => this.toggleTry(it, n, cx),
        tip: x.checked ? "Take the tick off, in the card's file" : `Tick it, in the card's file${x.failed ? ". This takes away what didn't work." : ""}` } })))
      .when(Boolean(more), (el) => el.child(more))
      .when(Boolean(this.tryNotes[it.key]), (el) => el.child(div().id(`${id}-try-note`).mt(2).min_w(0).text_size(11.5).text_color(t.blocked).child(this.tryNotes[it.key].text)));
    };
    const row = (it, sec) => {
      const id = `inbox-${sec}-${it.key}`;
      const hovered = this.hover === it.key;
      const awayNote = this.away === it.key && !switcherHere() ? AWAY_WORDS : null;
      const open = this.open?.key === it.key ? this.open.kind : null;
      // A note of the row's own (Investigate's, a refusal) stands in the detail's place while no panel is open.
      // ("Show the sidebar to do this" only while the switcher is still away.)
      const own = this.notes[it.key];
      const ownNote = !open && own && (it.bell?.investigate || it.bell?.button) && !(own.text === AWAY_WORDS && switcherHere()) ? own : null;
      // A pull request row's hand (notif.js handDetail): a failure alone, in the blocked colour; the rest after what's
      // wrong ("conflicts with its base · Handed to claude · t3x9").
      const hpend = sec === "prs" && this.asks[it.key]?.kind === "hand" ? this.asks[it.key] : null;
      const hn = sec === "prs" && (it.bell?.hand || it.bell?.handNote)
        ? handDetail({ note: own && !(own.text === AWAY_WORDS && switcherHere()) ? own : null, st: hpend ? askState(answers[hpend.id], hpend.at, now, HAND_WAIT_MS) : null, handNote: it.bell?.handNote ?? null, now }) : null;
      const handText = hn ? (hn.tone === "blocked" ? hn.text : [it.reason, hn.text].filter(Boolean).join(" · ")) : null;
      const putNote = this.putNotes[it.key] ?? null; // a press that wasn't saved
      const detail = putNote ?? awayNote ?? ownNote?.text ?? handText ?? (open === "allow" && it.bell?.allow?.part === "check" ? "Waiting for approval" : detailOf(it, sec));
      const canPut = howFor(sec).length > 0;
      const menuOpen = this.menu?.key === it.key;
      const place = where(it, sec);
      const at = it.at ?? it.bell?.at ?? null;
      const b = it.bell ?? {};
      const opener = sec === "mac" ? smallBtn(`${id}-dismiss`, "Dismiss", false, (cx) => this.dismissPhone(it, cx))
        : sec === "agents" && it.findingId && !it.task ? smallBtn(`${id}-discuss`, "Discuss", false, (cx) => { if (!switcherHere()) { this.away = it.key; cx.notify(); return; } ask("open", { target: { kind: "action", name: `ws-switcher.show/agent/${it.workspace}/${it.agent}/${it.findingId}` } }); })
        : b.allow ? smallBtn(`${id}-show`, "Show", open === "allow", (cx) => this.toggle(it, "allow", cx))
        : b.reply ? smallBtn(`${id}-reply`, "Reply", open === "reply", (cx) => this.toggle(it, "reply", cx))
        : b.investigate ? smallBtn(`${id}-investigate`, "Investigate", false, (cx) => this.pressInvestigate(it, cx)).tooltip("Start a reviewer that says why it failed, changing nothing")
        : b.button ? smallBtn(`${id}-button`, b.button.label, false, (cx) => this.pressButton(it, cx)).when(Boolean(b.button.tip), (el) => el.tooltip(b.button.tip))
        : sec === "prs" && b.hand ? smallBtn(`${id}-hand`, "Hand to agent", false, (cx) => this.pressHand(it, cx)).tooltip(b.hand.tip) : null;
      return h_flex().id(id).flex_none().px(16).pt(9).pb(8).gap(10).items_start().border_b(1).border_color(t.border)
        .bg(hovered || menuOpen ? t.hover : t.canvas).cursor_pointer()
        .on_hover((h, cx) => { if (h && this.hover !== it.key) { this.hover = it.key; cx.notify(); } else if (!h && this.hover === it.key) { this.hover = null; cx.notify(); } })
        // A click beside an open menu only closes it: it doesn't also go to the row's thing.
        .on_mouse_down("left", () => { this.rowSkip = Boolean(this.menuShut) && Date.now() - this.menuShut.at < 100; })
        .when(canPut, (el) => el.on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.openMenu(it, sec, shown, listAt, cx); }))
        .on_click((_e, cx) => { if (this.rowSkip) { this.rowSkip = false; return; } this.jump(it, sec, cx); })
        .child(h_flex().w(10).pt(5).flex_none().justify_center().child(div().size(7).rounded(4).bg(tones[sec])))
        .child(v_flex().flex_1().min_w(0)
          .child(h_flex().h(18).flex_none().gap(8).items_center()
            .child(div().id(`${id}-title`).flex_1().min_w(0).truncate().tooltip(titleOf(it, sec)).text_size(12.8).font_medium().text_color(t.foreground).child(titleOf(it, sec)))
            .when(Boolean(at), (el) => el.child(div().id(`${id}-time`).flex_none().text_size(11).text_color(t.dim).tooltip(stamp(at, now)).child(ago(at, now)))))
          .when(Boolean(detail), (el) => el.child(div().id(`${id}-detail`).h(17).mt(2).flex_none().min_w(0).truncate().tooltip(detail).text_size(11.8)
            .text_color(putNote ? t.blocked : awayNote || ownNote ? t.foreground : hn?.tone === "blocked" && detail === handText ? t.blocked : t.muted).child(sec === "review" && it.toTryFailed && detail === detailOf(it, sec) ? tryCount(t, `${it.toTryUnchecked} of ${it.toTryTotal} To try unchecked`, it.toTryFailed) : detail)))
          .child(h_flex().h(opener || canPut ? 20 : 16).mt(3).flex_none().min_w(0).gap(5).items_center().text_size(11).text_color(t.dim)
            .when(all && Boolean(it.wsName), (el) => el.child(markOf(it.wsName, it.wsColor, 12)))
            .child(div().id(`${id}-where`).flex_1().min_w(0).truncate().when(Boolean(place), (el) => el.tooltip(place)).child(place))
            .when(canPut && (hovered || menuOpen), (el) => el.child(awayBtn(it, sec, id, menuOpen)))
            .when(Boolean(opener), (el) => el.child(opener)))
          .when(sec === "review" && it.toTryItems?.length > 0, (el) => el.child(tryList(it, id)))
          .when(sec === "review" && !it.toTryItems?.length && Boolean(this.tryNotes[it.key]), (el) => el.child(div().id(`${id}-try-note`).mt(4).text_size(11.5).text_color(t.blocked).child(this.tryNotes[it.key].text)))
          .when(open === "allow" && Boolean(b.allow), (el) => el.child(allowPanel(it, id)))
          .when(open === "reply" && Boolean(b.reply), (el) => el.child(replyPanel(it, id))));
    };
    // Under Hidden: a thing that was put away (or one of an archived workspace's), and an archived workspace's own row.
    const hiddenThing = (r) => {
      const { section: sec, item: it, how, at } = r.x, id = `inbox-${r.key}`;
      const note = this.putNotes[r.key] ?? (this.away === it.key && !switcherHere() ? AWAY_WORDS : null);
      const ws = it.wsName || (it.workspace ? defOf(it.workspace)?.name ?? it.workspace : "Every workspace");
      const own = where({ ...it, wsName: "", global: false }, sec);
      const meta = note ?? [ws, own, ...(r.inner ? [] : [how === "archive" ? "Archived" : "Not now", dayWord(at, now)])].filter(Boolean).join(" · ");
      return v_flex().id(id).flex_none().pl(r.inner ? 42 : 16).pr(16).pt(9).pb(8).border_b(1).border_color(t.border).cursor_pointer().hover((st) => st.bg(t.hover))
        .on_click((_e, cx) => this.jump(it, sec, cx))
        .child(div().id(`${id}-title`).h(18).flex_none().min_w(0).truncate().tooltip(titleOf(it, sec)).text_size(12.8).font_medium().text_color(t.muted).child(titleOf(it, sec)))
        .child(h_flex().h(r.inner ? 16 : 20).mt(3).flex_none().min_w(0).gap(5).items_center().text_size(11).text_color(this.putNotes[r.key] ? t.blocked : note ? t.foreground : t.dim)
          .when(Boolean(it.wsName), (el) => el.child(markOf(it.wsName, it.wsColor, 12)))
          .child(div().id(`${id}-where`).flex_1().min_w(0).truncate().tooltip(meta).child(meta))
          .when(!r.inner, (el) => el.child(smallBtn(`${id}-back`, "Bring back", false, (cx) => this.bringBack(backLines(r.x), r.key, cx)))));
    };
    const hiddenWorkspace = (r) => {
      const { ws, at, count } = r.w, id = `inbox-${r.key}`, def = defOf(ws), name = def?.name ?? ws;
      const color = def ? wsColorOf(def, shared("workspaces.defs") ?? []) : null;
      const opened = this.openWs.has(ws) && count > 0;
      const note = this.putNotes[r.key] ?? null;
      const meta = note ?? `${count ? `${count} waiting` : "Nothing waiting"} · Archived · ${dayWord(at, now)}`;
      return v_flex().id(id).flex_none().px(16).pt(9).pb(8).border_b(1).border_color(t.border)
        .when(count > 0, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)))
        .on_click((_e, cx) => { if (!count) return; if (this.openWs.has(ws)) this.openWs.delete(ws); else this.openWs.add(ws); cx.notify(); })
        .child(h_flex().h(18).flex_none().min_w(0).gap(8).items_center()
          .child(h_flex().size(20).flex_none().items_center().justify_center().text_color(t.dim)
            .when(count > 0, (el) => el.child(svg(`mods/workspace-chrome/chevron-${opened ? "down" : "right"}.svg`).size(12))))
          .child(markOf(name, color, 12))
          .child(div().id(`${id}-title`).flex_1().min_w(0).truncate().tooltip(`All of ${name}`).text_size(12.8).font_medium().text_color(t.muted).child(`All of ${name}`)))
        .child(h_flex().h(20).mt(3).pl(28).flex_none().min_w(0).gap(5).items_center().text_size(11).text_color(note ? t.blocked : t.dim)
          .child(div().id(`${id}-where`).flex_1().min_w(0).truncate().tooltip(meta).child(meta))
          .child(smallBtn(`${id}-back`, "Bring back", false, (cx) => this.bringBack(workspaceBackLines(ws), r.key, cx))));
    };
    // The "Hidden" line under the list, folded.
    const hiddenHead = () => h_flex().id("inbox-hidden").h(38).mt(6).flex_none().px(16).gap(8).items_center().text_size(12.5).text_color(t.muted)
      .cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { this.hiddenOpen = !this.hiddenOpen; cx.notify(); })
      .child(svg(`mods/workspace-chrome/chevron-${this.hiddenOpen ? "down" : "right"}.svg`).size(12))
      .child("Hidden").child(div().text_color(t.dim).child(String(hidden.count)));
    // What's drawn: at most INBOX_CEILING rows across the seven sections (inboxlistfacts.js), the row opened in place always
    // among them. Each section's count stays the full number. Hidden's rows, when it's open, count too.
    const drawn = inboxDraw(SECTIONS.map((s) => ({ key: s.key, items: shown[s.key] ?? [] })).concat({ key: "hidden", items: hiddenRows }), { paged: this.paged, pin: this.open?.key ?? null,
      stepsOf: (x) => x?.toTryItems?.length ?? 0, stepPaged: this.stepPaged });
    const list = brokenLine ? [brokenLine] : [];
    if (!total) {
      list.push(v_flex().id("inbox-none").flex_none().pt(54).pb(46).px(20).gap(3).items_center()
        .child(div().text_size(13).font_medium().text_color(t.foreground).child(reading ? "Reading…" : EMPTY_WORDS))
        .child(div().text_size(13).text_color(t.dim).child("What you put away is under Hidden.")));
    }
    for (const [n, s] of total ? SECTIONS.entries() : []) {
      const d = drawn.sections[n];
      if (!headed(s, d.items.length)) continue;
      list.push(label(s, d.items.length));
      const earlier = this.earlierRow(`inbox-earlier-${s.key}`, d.w, t);
      if (earlier) list.push(earlier);
      d.rows.forEach((it) => list.push(row(it, s.key)));
      const more = this.moreRow(`inbox-more-${s.key}`, d.w, t);
      if (more) list.push(more);
    }
    if (hasHidden) {
      list.push(hiddenHead());
      const d = drawn.sections[SECTIONS.length];
      const earlier = this.earlierRow("inbox-earlier-hidden", d.w, t);
      if (earlier) list.push(earlier);
      d.rows.forEach((r) => list.push(r.w ? hiddenWorkspace(r) : hiddenThing(r)));
      const more = this.moreRow("inbox-more-hidden", d.w, t);
      if (more) list.push(more);
    }
    return shell.child(header)
      .child(v_flex().id("inbox-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .child(v_flex().w_full().max_w(880).mx_auto().pb(16).children(list)));
  }
}
