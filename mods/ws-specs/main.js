// Specs: a workspace's architectural decisions, its specs, the documents they quote and its maps.
// Four tabs: Decisions (which are in force, which wait for you, did any change go
// against one), Specs (where a shaped feature stands: what the agent asks while it shapes it, what
// waits for you, its slices and criteria once accepted, a quote gone), Docs (the documents
// folder and who quotes what) and Maps (spec herdr/maps: the workspace's Archify architecture maps, each
// part with the decisions that cover it and the specs that change it, opened in the browser with the
// decisions stamped on; Install Archify while it isn't there; mapviewfacts.js). The list is on the left, grouped by what needs you (viewfacts.js GROUPS); the
// selected decision is on the right: its strip when something is wrong or left to do (one filled
// button, there), its head with the plain buttons, its text, what it covers, Checked in reviews,
// Not reviewed yet, Built on it. A status line under both says the workspace, its repos, how many
// are in force and who accepts.
//
// It reads and writes only through herdr-ws-spec (`<args> --workspace <id> --json`): status, list,
// show, scan, check, on, accept, decline, reopen, seen (Keep it), covers and send-back; Maps through map list,
// map open and map engine status|install|uninstall (the gear's Archify engine row too). It opens
// files floating in a window (Files' one-file editor, floatfile.js; ADR "Files opened from outside
// Files float in Files' one-file editor"), its own dialogs (dialogs.js: Record, Replace,
// Ask for changes, the agent picker), the Open a pull request dialog (ws-changes) for a decision
// accepted on its own branch, and the board's card. The starting steps start the decision preset
// through launch.js. After each write it sets shared "workspaces.specs.changed", so the switcher's
// tick looks at told.jsonl at once and delivers an answer to the waiting agent.
//
// Copies, as Notes: the layout's screen (props { screen: true }) follows the shown workspace; a tab
// or pane keeps its own (props { workspace }); a pane beside a terminal (props { beside: true, tab,
// workspace }) lists the decisions that cover what that terminal's agent is changing (check --diff
// in its folder, as that agent) and the ones its card names (state 5). The same mod drawn with
// props { dialog } is one of its dialogs (dialogs.js, the dialogs' own file).
//
// The gear (beside + New on every tab) shows "Specs in <name>" in the detail pane, where a picked row
// shows (narrow: in the list's place, with Back to the list): how Specs is set up for this workspace,
// as herdr-ws-spec status reads it, each choice written at once with herdr-ws-spec set (spec
// herdr/specs-gear). Esc, the gear again or a press on a row puts back what was there.
//
// Listen (the "listen" experiment, macOS): a line under a proposed or accepted spec's head that makes a two-voice
// episode of it and plays it there. herdr-ws-listen does the work (listenfacts.js): asked when a spec is shown, after a
// press, and every 2 s while the episode is being made. While a ready one is shown, what plays is read from its files
// every half second (playfacts.js; no program), and a press draws what will be before the command answers. The script
// stays in memory, never in shared state.
//
// Off: the "specs" experiment (Settings > Experimental) is the master (the view isn't offered at all); a workspace
// without a "decisions" block shows the screen that turns it on (state 18, 28), which counts the
// decision files already in the repos once when it opens (status --count), and reads nothing
// more until it's shown again or the block appears.
//
// Who reads by itself: only the layout's screen, while it's the one shown and its window visible:
// the list every 30 s, the worktree scan ("Not reviewed yet") once a minute. A tab, pane or beside
// copy can't tell whether it's in front, so it reads when it opens, after its own presses, when
// the workspace's decisions folder changes (and its window is visible), and on Refresh. Every
// copy reads again on a change in ~/.herdr/workspaces/<id>/decisions/ or workspace.jsonc, and on a save
// in a floating editor, open or closing, that this copy opened or of a file it shows (shared
// "workspaces.files.stamps": a decision in a repo's docs/adr is outside that watch). Buttons that need the switcher (the
// board, Specs full size) say "Show the sidebar to do this" when it isn't running, and ask nothing;
// the file buttons open the editor themselves and need no switcher.
//
// Close (viewclose.js): the tab bar's × on Specs shown full size asks this copy (on its 400ms timer) to close: back to
// the terminals, and the filter, the gear's panel, a quiet word and a press asked once go. The row selected and the tab
// stay, and so do answers picked and not sent yet (they're typing).

import { View, div, svg } from "gpui-kit";
import { closeAskFor, takeClose, leaveView } from "./viewclose.js";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, settings, shared, setShared, props, home, appHome, watchFolder, readTextFile, notify, checking, window, openOverlay, closeOverlay, panes, terminals, agents, run } from "herdr";
import * as fsp from "fs/promises";
// Build slices… counts as the board's own button does: boardplan.js and what it imports (buildfacts.js,
// parentfacts.js, idfacts.js) are byte copies of ws-board's, checked by the sync script.
import { cardFromText, specBuildFor, specInfoFrom, boardOf, putBackWords } from "./boardplan.js";
import { openFloating } from "./floatfile.js";
import { FLOAT_STAMPS, stampsSeen, stampsStart } from "./floatfacts.js";
import { exec } from "./posix.js";
import { settleStrip, settleSig } from "./checkfacts.js";
import { renderDialog, initDialog, openRecord, openReplace, openAsk, AgentPicker, BuildPicker } from "./dialogs.js";
import { startFind, startCovers } from "./launch.js";
// The Specs and Docs tabs' dialogs and launches (Start a spec, Ask for changes on a spec, Add
// documents…, Recheck, Carry on), by name: a copy without one says so instead of failing to load.
import * as dialogs from "./dialogs.js";
import * as launch from "./launch.js";
import {
  groupsOf, decisionsOf, keyOf, rowOf, firstPick, startScreen, subLine, coversTitle, textParts, plain, latestReviews, reviewCount, against,
  toldNow, toldState, who, whoName, when, clock, ago, statusLine, whereRows, alreadyLine, keepLine, onArgs, startLine, countWords, total, listWords,
  ownBranch, byLatest, filePlace, prProps, switcherAway, AWAY, detailSig, branchStrip, prWords, sendBackError, dropWords, branchPr, prNumber, besideRows, besideMeta, tooSoon, actionArgs, cliError, againstStrip, shortDir,
  TABS, SPEC_GROUPS, DOC_GROUPS, specKey, specsOf, specRow, specGroupsOf, firstOf, specSub, specActions, specAgent, specToldNow, toldWords, fromPhone, goneQuotes, docBoxes, decisionBoxes, sliceBoxes,
  criterionRows, criteriaRight, settledRows, shapedRight, openRows, roundLabel, specSection, madeWords, broughtRows, backWords, specActionArgs, specError, specSig, specPrProps, specWorktree, noCard,
  docKey, docGroup, docRow, docGroupsOf, docSub, quotedRight, docQuotes, quotedQuotes, buildSig, refusalFor, pruneRefusals,
} from "./viewfacts.js";
import { trailLine, trailRows, handArgs, handSig, jsoncStep, sentWords } from "./viewfacts.js";
import { boardColumnWords, revealCommand, openCardLabel, madeToast, specCardId, isBuilt, cardsSettled } from "./viewfacts.js";
import { gearTitle, gearLine, acceptLine, styleRow, stylePress, styleError, styleReadTaken, STYLE_FIELDS, keepAfterLine, setArgs, setError, gearBroken, folderRows, writeArgs, reviewRow, runningAgents, offWords, offChoices } from "./viewfacts.js";
import { agentRowLines } from "./pickfacts.js";
import { roundView, takeRecommendations, withPick, keptPicks, answerArgs, questionKey, openRows as roundRows, agentEnded, agentThereFrom, changePicks, unchangedPicks, saveArgs, answeredNumbers } from "./viewfacts.js";
import { buildRowLines } from "./buildfacts.js";
import { LISTEN_EVERY, OLD, listenShows, listenArgs, listenBusy, listenRead, listenLine, turnsOf, length, soundIsOf, soundOf, hasPlayer } from "./listenfacts.js";
import { PLAYER_FILE, SPEED_FILE, listenOn, placeFile, parsed, stateFrom, rateOf, placeAt, movedTo, jumpTo, nextRate, stamp } from "./playfacts.js";
import { specsDraw, detailDraw, SPECS_CEILING } from "./speclistfacts.js";
import { moreLine, earlierLine, pressMore, pressEarlier, drawnOf } from "./longlistfacts.js";
import { mapsOf, mapKey, mapRow, mapGroupsOf, firstMap, mapSub, componentRows, componentsRight, drillRows, engineState, engineNote, engineError, openAnswer, makeMapPlan, updateMapPlan, mapBranch, mapStem, visualState, visualBranch } from "./mapviewfacts.js";

const bin = () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-spec`;
const listenBin = () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-listen`;
const workspacesDir = () => `${home()}/.herdr/workspaces`;
const defOf = (id) => (shared("workspaces.defs") ?? []).find((d) => d.id === id) ?? null;
// Specs answers to its experiment (Settings > Experimental, off unless true); nothing known yet is on.
const featureOn = (key) => { const s = shared("workspaces.settings"); return key === "specs" ? !s || s.experimental?.specs === true : s?.features?.[key] !== false; };
const message = (e) => String(e?.message ?? e);
const tilde = (p) => (p && String(p).startsWith(home() + "/") ? `~${String(p).slice(home().length)}` : p);
const alpha = (c, a) => (typeof c === "string" && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c) ? c.slice(0, 7) + a : c);
const mono = () => "JetBrains Mono";
// In force and Follows are green (the theme's "done" is its own color, blue in some themes).
const green = (t) => t.ansi2 ?? "#3fae6a";
const SCAN_EVERY = 60000; // the worktree scan while the layout's screen is shown
const LIST_EVERY = 30000; // the list read again while the layout's screen is shown (agents write files from their terminals)
// show without its own worktree scan: the view has scan's answer already.
const SHOW = (d) => ["show", d.id, ...(d.file ? ["--at", d.file] : []), "--no-scan"];
// How wide a row of buttons is, roughly (button() notes each one's; 100 for another kind).
const estWidth = (buttons) => buttons.reduce((a, b) => a + (b?.estW ?? 100), 0) + 8 * Math.max(0, buttons.length - 1);
// The switcher isn't running (views.js has the same test): a button that needs it says so.
const away = () => switcherAway(shared("workspaces.switcher.alive"));
const NARROW = 640;

// herdr-ws-spec <args> --workspace <ws> --json: { code, json, error }.
async function cli(ws, args, opts = {}) {
  const r = await exec(bin(), [...args, ...(ws ? ["--workspace", ws] : []), "--json"], { timeout: 60000, ...opts }).catch((e) => ({ code: 1, stdout: "", stderr: message(e) }));
  let json = null;
  try { json = JSON.parse(String(r.stdout ?? "").trim() || "null"); } catch {}
  return { code: r.code, json, error: cliError(r, writeArgs(args)), r };
}


// A card's title and agent from its file's front matter (Waiting on it, Built on it, Send back to …).
// file: the card's file as the CLI found it by its id: line; else <id>.md in the workspace's tasks.
async function cardInfo(ws, id, file = null) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(String(id ?? ""))) return null;
  const tasks = `${workspacesDir()}/${ws}/tasks/`;
  const path = typeof file === "string" && file.startsWith(tasks) && !file.includes("/..") ? file : `${tasks}${id}.md`;
  const text = await readTextFile(path).catch(() => null);
  const field = (k) => { const m = text ? new RegExp(`^${k}:\\s*(.*)$`, "m").exec(text) : null; return m ? m[1].trim().replace(/^["']|["']$/g, "") || null : null; };
  return text === null ? null : { title: field("title"), agent: field("agent"), terminal: field("terminal"), file: path };
}

export default class Specs extends View {
  init(_props, cx) {
    this.dialog = props()?.dialog ?? null;
    if (this.dialog) { initDialog(this, props(), cx); return; }
    this.handle = cx.focus_handle();
    this.gearHandle = cx.focus_handle(); // the gear's panel holds the keyboard while it shows (Esc)
    this.follow = Boolean(props()?.screen);
    this.beside = !this.follow && Boolean(props()?.beside);
    this.workspace = (this.follow ? null : props()?.workspace) ?? shared("workspaces.active") ?? null;
    this.showing = !this.follow;
    this.query = InputState.new({ value: "", placeholder: "Filter…" });
    this.query.on("change", (_e, cx) => cx.notify());
    // Whether the Filter box holds the keyboard: the gear's panel gives it back there when it closes.
    this.query.on("focus", () => { this.queryHad = true; });
    this.query.on("blur", () => { this.queryHad = false; });
    // The floating editors it opens (openFile()): this copy's own id for their close stamp, and the last one seen.
    this.floatOwner = `specs-${Math.random().toString(36).slice(2, 10)}`;
    this.floatSeen = stampsStart(shared(FLOAT_STAMPS));
    this.listening = null;   // { verb: "show" | "start", key }: the herdr-ws-listen command running
    this.reset();
    if (checking()) return;
    if (this.showing && !this.beside) this.load(cx, { scan: true });
    cx.spawn(async (cx) => {
      for (;;) {
        // Only what Specs reads in the workspace's folder: decisions/ (reviews.jsonl, told.jsonl,
        // .seen.json and, by default, its decisions) and workspace.jsonc (the block). Cards, notes,
        // runs and the brief change all day and are only Specs' business for Build slices… and the spec list's
        // build state (below).
        let paths;
        const root = this.follow ? workspacesDir() : `${workspacesDir()}/${this.workspace}`;
        try { paths = await watchFolder(root); }
        catch { return; } // the layout's screen reads again every LIST_EVERY anyway; the others have Refresh
        const dir = `${workspacesDir()}/${this.workspace}`;
        const under = (d) => (d && String(d).startsWith(home() + "/") ? String(d).replace(/\/+$/, "") : null);
        // The workspace's own decisions, specs, documents and maps folders (Specs, Docs and Maps read them too).
        const owns = [this.status?.dir, this.status?.specsDir, this.status?.docsDir, this.mapList?.mapsDir].map(under).filter(Boolean);
        // macOS names /tmp and /var by their real place (/private/tmp/…) in the watch's answer, while
        // home() keeps the name it was given: compare without that prefix.
        const priv = (x) => (String(home()).startsWith("/private/") ? String(x) : String(x).replace(/^\/private(?=\/(tmp|var)\/)/, ""));
        // Maps' rendered pages (maps/.rendered, written by Open in browser) aren't a change to read again for.
        const ours = (q) => { const p = priv(q); if (/\/maps\/\.rendered(\/|$)/.test(p)) return false; return p.startsWith(`${dir}/decisions/`) || p === `${dir}/decisions` || p === `${dir}/workspace.jsonc` || p.startsWith(`${dir}/automations/`) || p.startsWith(`${dir}/maps/`) || owns.some((o) => p === o || p.startsWith(o + "/")); };
        // The watched root itself means refresh everything: Herdr dropped the paths past its bound.
        const isRoot = (p) => priv(p).replace(/\/+$/, "") === priv(root).replace(/\/+$/, "");
        // The board's cards: read again for Build slices…, and the spec list once they settle (cardsSettled): a spec's
        // group and row (not started, building, in review) come from its card's Slices rows, which spec start, spec
        // done and the board change without touching anything else.
        if (this.workspace && Array.isArray(paths) && paths.some((q) => isRoot(q) || priv(q).startsWith(`${dir}/tasks/`))) this.cardsAt = this.specCardsAt = Date.now();
        if (!this.workspace || !Array.isArray(paths) || !paths.some((p) => isRoot(p) || ours(p))) continue;
        this.dirtyAt = Date.now();
      }
    });
    // On a timer, not in render: a task started while rendering never gets to run.
    cx.timer.every(400, (cx) => this.tick(cx));
    cx.timer.every(500, (cx) => cx.spawn(async (cx) => this.readSound(cx)));
  }

  // A workspace as it opens.
  reset() {
    this.status = null;      // status's answer
    this.list = null;        // list's answer
    this.decisions = [];     // decisionsOf(list)
    this.sel = null;         // the selected row's key (keyOf)
    this.shows = {};         // key -> show's answer
    this.extra = {};         // id -> show's answer, for rows that need it (told, reviews)
    this.cards = {};         // card id -> title
    this.boardCards = null;  // the board's cards as the board reads them (boardplan.js cardFromText), for Build slices…
    this.cardsAt = 0;        // the tasks folder changed: read the cards again
    this.specCardsAt = 0;    // the tasks folder changed: read spec list again once it settles (cardsSettled)
    this.builderSeen = null; // the shown spec's builder as last drawn, to redraw when it starts or ends
    this.scanned = null;     // scan's notReviewed
    this.prs = {};           // id -> { number, state } for a decision's own branch
    this.paged = {};         // tab -> { key, end }: the group "Show 20 more" / "Show 20 earlier" was last pressed on
    this.detailPaged = null; // { key, end, at }: the selected item's list (reviews, components) last pressed on
    this.busy = null;        // what's running: "load", an action's name
    this.error = null;       // what went wrong last, over the detail
    this.loadedAt = 0;
    this.scanAt = 0;
    this.pressAt = 0;        // the last press on a guarded button
    this.changedAt = 0;      // the detail last changed under the pointer
    this.screen = null;      // "first" | "found" | null: the starting step, with nothing selected
    this.keep = null;        // the off screen's Keep new decisions chip ("in" | "out"), from the block (offChoices)
    this.review = true;      // the off screen's review box, from decisions-review's file (offChoices)
    this.offPicked = {};     // { keep?, review? }: pressed on the off screen, over what the block says
    this.offCount = null;    // status --count's answer, once per opening
    this.picker = null;      // the Agent picker beside a starting step (dialogs.js AgentPicker), made with a cx
    this.loadError = null;   // status or list couldn't be read: its words, with Try again
    this.notice = null;      // a quiet word in place ("Show the sidebar to do this"), gone on the next press
    this.armed = null;       // { kind: "uncover" | "path", key, glob?, at }: a drop asked once
    this.listOnly = false;   // narrow: "← Decisions" was pressed; the list stays until a row is picked
    this.sig = "";           // detailSig of the selected decision as last drawn
    this.picks = {};         // spec id -> { [n]: { letter, note, noteOpen } }: a round's answers picked here, not sent yet
    this.noteIns = {};       // "<spec id>|<question key>" -> the note box's InputState (questionKey: a reused number gets a new box)
    this.noteHas = null;     // the noteIns key whose box holds the keyboard (its focus and blur), to give it back when it goes
    this.answerError = {};   // spec id -> herdr-ws-spec's words when spec answer refused (the red strip)
    this.changing = {};      // spec id -> true: Change answers pressed (the agent ended): answered questions take presses again
    this.check = null;       // the beside pane's check answer
    this.besideSel = null;
    this.tab = this.tab ?? "decisions"; // the tab shown: "decisions" | "specs" | "docs" (kept across workspaces)
    this.specs = [];         // specsOf(spec list)
    this.specError = null;   // spec list couldn't be read: its words, in the list
    this.specSel = null;     // the selected spec's key (specKey)
    this.specPicked = false;
    this.specShows = {};     // spec key -> spec show's answer
    this.docs = null;        // docs' documents
    this.docInfo = null;     // docs' answer (its folder)
    this.docError = null;
    this.docSel = null;      // the selected document's key (docKey)
    this.docPicked = false;
    this.made = {};          // spec id -> spec cards' answer and when (the box of state 30)
    this.back = {};          // spec id -> { lead, tail }: what Put it back or Take out left to say
    this.putBackError = {};  // spec id -> spec unstart's words when Put back was refused (said in the stalled strip)
    this.putBackSeen = {};   // spec id -> the build state (viewfacts buildSig) those words were first drawn in: they go when it changes
    this.sent = {};          // spec id -> It doesn't's sent, with the criterion and when ("Sent to ACM-23")
    this.gear = false;       // the gear's panel shows in the detail pane
    this.keepNote = null;    // { n }: Keep new decisions was just changed here (its second line)
    this.reviewNote = null;  // { added }: the review was just added by a press here (its amber line)
    this.gearPick = null;    // the gear's Agents rows: { spec, decision } (dialogs.js AgentPicker, gear: true) and build (BuildPicker)
    this.maps = [];          // mapsOf(map list): the Maps tab's rows
    this.mapList = null;     // map list's answer (its mapsDir, renderedDir), null until read
    this.mapError = null;    // map list couldn't be read: its words, in the list
    this.mapSel = null;      // the selected map's key (mapKey)
    this.mapPicked = false;
    this.mapMsg = {};        // map key -> openAnswer of its last Open in browser / Open plain that wasn't plain sailing
    this.diagramMsg = {};    // "<spec key>|<diagram row key>" -> openAnswer of a spec diagram's last Open in browser (Visual changes)
    this.engine = null;      // map engine status' answer (Archify: for every workspace, read again per workspace)
    this.engineAt = 0;       // when it was last read
    this.engineErr = null;   // Install Archify's failure, in words (the setup screen's Try again, the gear's row)
    this.episodes = {};      // spec key -> herdr-ws-listen's last answer (its script with it)
    this.listenShown = null; // the spec key whose Listen line is on the screen
    this.listenDue = false;  // that line's answer is to be asked
    this.listenAt = 0;       // when a command last started
    this.listenWant = null;  // { verb: "start" | "stop", key, id, ws }: pressed, not run yet
    this.listenSaid = null;  // { title, text } of the shown spec when its line was last looked at
    this.listenOpen = new Set(); // spec keys whose script is open
    this.sound = null;       // what plays or is paused (.player.json), as last read
    this.lefts = {};         // spec key -> where its episode was left (its place.json), as last read
    this.soundError = null;  // the player's words when it couldn't play the shown spec's episode
    this.rate = 1;           // the person's speed
    this.will = null;        // { key, playing, at, wrote, rate, seconds }: what a press will make so, while its command runs
    this.orders = this.orders ?? []; // the player's commands still to run, one at a time
    this.orders.length = 0;
    this.gen = (this.gen ?? 0) + 1;
    this.query?.set_value("");
  }

  tick(cx) {
    // A save in a floating editor, window still open or closing (shared "workspaces.files.stamps",
    // floatfacts stampsSeen): one this copy opened, or of a file it shows, whoever opened it (another
    // Specs copy re-opened the window, the switcher). Read again: the file may be outside the watch.
    const st = stampsSeen(shared(FLOAT_STAMPS), this.floatSeen, { owner: this.floatOwner, wants: (p) => this.showsFile(p) });
    this.floatSeen = st.seen;
    if (st.hits.some((h) => h.saved)) { if (this.beside) { this.besideKey = null; this.shows = {}; } this.dirtyAt = Date.now() - 1000; }
    if (this.beside) {
      if (window()?.visible !== false) this.lookSettings(cx);
      // Its gear's panel follows workspace.jsonc as the other copies do (the watch, an editor's save).
      if (this.gear && this.dirtyAt && !this.busy && Date.now() - this.dirtyAt > 300) { this.dirtyAt = 0; this.readStatus(cx); }
      return this.besideTick(cx);
    }
    const scr = shared("workspaces.screen") ?? null;
    const showing = !this.follow || (scr?.screen === "specs" && (scr.ws ?? null) === (shared("workspaces.active") ?? null));
    const back = showing && !this.showing;
    this.showing = showing;
    const ws = this.follow ? shared("workspaces.active") ?? null : this.workspace;
    if (ws !== this.workspace) { this.workspace = ws; this.reset(); if (showing) this.load(cx, { scan: true }); cx.notify(); return; }
    this.listenLook(cx); // also when not shown: its line is asked again on coming back
    if (!showing || !this.workspace) return;
    // The tab bar's × (viewclose.js), full size only.
    const closeAsk = this.follow ? closeAskFor("specs", this.closeSeen) : null;
    if (closeAsk) {
      this.closeSeen = closeAsk.id; takeClose(closeAsk);
      this.closeGear(cx, false);
      if (this.query.value()) this.query.set_value("");
      this.notice = null; this.armed = null; this.listOnly = false;
      leaveView("specs");
      cx.notify();
      return;
    }
    if (this.cardsAt && Date.now() - this.cardsAt > 300 && this.tab === "specs") { this.cardsAt = 0; cx.spawn(async (cx) => { await this.readBoardCards(cx); }); }
    // The shown spec's builder started or ended, or a slice's closed (no file changes then): the head and its strips
    // are drawn again, and a press on the button that moved waits its half second.
    if (this.tab === "specs") {
      const sp = this.selectedSpec();
      const b = sp ? this.specBuildCtx(sp) : null;
      const seen = buildSig(b);
      // A refused Put back's words go with the state they were refused in (refusalFor), and with the spec shown.
      pruneRefusals(this.putBackError, this.putBackSeen, sp?.id, seen);
      if (seen !== (this.builderSeen ?? "")) { this.builderSeen = seen; this.noteChange(); cx.notify(); }
    }
    // The Agent picker reads settings, the preset and the agents' model lists: made only where it's
    // drawn (a starting step's screen, Specs on), never for a screen that's off or not shown.
    if (this.screen && !this.sel && this.status?.on && featureOn("specs") && (!this.picker || this.picker.workspace !== this.workspace)) this.picker = new AgentPicker(this.workspace, cx);
    const seen = window()?.visible !== false;
    if (seen) this.lookSettings(cx);
    if (back) { this.offCount = null; this.load(cx, { scan: true }); return; }
    // The bell's row for a decision: select it (shared "workspaces.specs.open", taken once). Only the
    // layout's screen takes it: the bell shows that one, and a tab behind others mustn't swallow it.
    const open = this.follow ? shared("workspaces.specs.open") ?? null : null;
    if (open?.workspace === this.workspace && open.at !== this.openAt && Date.now() - open.at < 15000) {
      this.openAt = open.at;
      setShared("workspaces.specs.open", null);
      if (open.spec) { this.setTab("specs", cx, false); this.specSel = String(open.spec); this.specPicked = true; }
      else if (open.id) { this.setTab("decisions", cx, false); this.select(open.id, cx); }
      this.load(cx, { scan: true });
    }
    // It doesn't's answer, put on workspaces.specs.changed by its dialog: "Sent to ACM-23".
    const ch = shared("workspaces.specs.changed") ?? null;
    if (ch?.sent?.spec && ch.workspace === this.workspace && ch.at !== this.sentAt && Date.now() - ch.at < 15000) { this.sentAt = ch.at; this.sent[ch.sent.spec] = { ...ch.sent, at: ch.at }; cx.notify(); }
    // Withdrawn by its dialog: read again at once, so the page behind it doesn't go on offering Withdraw….
    if (ch?.withdrawn && ch.workspace === this.workspace && ch.at !== this.withdrawnAt && Date.now() - ch.at < 15000) { this.withdrawnAt = ch.at; delete this.back[ch.withdrawn]; this.load(cx); }
    // Deleted by its dialog: off the list at once, with what was kept here about it.
    if (ch?.deleted && ch.workspace === this.workspace && ch.at !== this.deletedAt && Date.now() - ch.at < 15000) {
      this.deletedAt = ch.at;
      const its = this.specs.find((x) => x.id === ch.deleted);
      for (const m of [this.back, this.made, this.sent, this.prs, this.picks, this.changing, this.answerError, this.putBackError, this.putBackSeen]) delete m[ch.deleted];
      if (its) { delete this.specShows[specKey(its)]; this.specs = this.specs.filter((x) => x !== its); this.noteChange(); }
      this.load(cx);
      cx.notify();
    }
    // A pull request opened from here (or anywhere) for a decision's own branch: its row says so.
    const pr = shared("workspaces.pr.opened") ?? null;
    if (pr?.at && pr.at !== this.prSeen) {
      this.prSeen = pr.at;
      const d = this.decisions.find((x) => x.branch && x.branch === pr.branch) ?? this.specs.find((x) => x.id && x.branch && x.branch === pr.branch);
      const n = prNumber(pr.url);
      if (d && n) { this.prs[d.id] = { number: n, state: "OPEN", url: pr.url, readAt: Date.now() }; this.noteChange(); cx.notify(); }
    }
    const alert = JSON.stringify(shared("workspaces.specs.alert")?.[this.workspace] ?? null);
    if (alert !== this.alertSeen) { const first = this.alertSeen === undefined; this.alertSeen = alert; if (!first) this.load(cx); }
    // Turned on or off for this workspace (its workspace.jsonc's decisions block): read again.
    const on = defOf(this.workspace)?.specs === true;
    if (on !== this.specsOn) { const first = this.specsOn === undefined; this.specsOn = on; if (!first) { this.offCount = null; this.load(cx, { scan: true }); return; } }
    if (this.busy) return;
    // An agent reading code for a decision came, stopped or ended: what waits for the person is read again.
    const checks = this.checksSig();
    if (seen && checks !== (this.checksSeen ?? "")) { this.checksSeen = checks; this.load(cx); return; }
    // A card changed and Specs is shown: spec list, then the selected spec's show, once the cards were quiet a moment
    // (an agent writing notes into a card doesn't run spec list on every save).
    if (this.tab === "specs" && seen && cardsSettled(this.specCardsAt, Date.now())) {
      this.specCardsAt = 0;
      const gen = this.gen;
      cx.spawn(async (cx) => { await this.loadSpecs(cx, gen); await this.fetchSpecShow(cx, gen); });
      return;
    }
    // Archify being installed by another copy or the CLI (map engine status' installing): looked at every 2 s while
    // Maps or the gear shows it, and the maps read again once it's in.
    if (this.engine?.installing && (this.tab === "maps" || this.tab === "specs" || this.gear) && this.status?.on && featureOn("specs") && seen && Date.now() - this.engineAt > 2000) { this.readEngine(cx, { then: true }); return; }
    // A change in the decisions folder or workspace.jsonc: read again, while the window is seen.
    if (this.dirtyAt && seen && Date.now() - this.dirtyAt > 300) { this.dirtyAt = 0; this.load(cx); return; }
    // Turn on's "has a mistake" shows: status read again every 2 s until it reads right (jsoncStep),
    // also with Specs off, where nothing else reads.
    // For 10 minutes at most: the line can stay, and the next Turn on clears it.
    if (this.jsoncMark?.workspace === this.workspace && this.error === this.jsoncError && seen && Date.now() - (this.jsoncMark.since ?? 0) < 600000 && Date.now() - this.loadedAt > 2000) { this.load(cx); return; }
    // Timed reads: only the layout's screen (it knows it's the one shown), only with Specs on
    // there (the off screen reads once), and only while its window is visible.
    if (!this.follow || !seen || !this.status?.on) return;
    if (Date.now() - this.loadedAt > LIST_EVERY) { this.load(cx); return; }
    if (Date.now() - this.scanAt > SCAN_EVERY) this.scan(cx);
    // "14 min ago" stays true.
    if (Date.now() - (this.drawnAt ?? 0) > 30000) { this.drawnAt = Date.now(); cx.notify(); }
  }

  // Reads status, then (on) the list and the selected decision, in a task of its own. scan: the
  // worktree scan too (on opening, on Refresh, and for the layout's screen once a minute).
  load(cx, { scan = false } = {}) {
    if (!this.workspace || !defOf(this.workspace)) return;
    const gen = this.gen, ws = this.workspace;
    this.loadedAt = Date.now();
    const asked = Date.now();
    cx.spawn(async (cx) => {
      const st = await cli(ws, ["status", ...(this.offCount === null ? ["--count"] : [])]);
      if (gen !== this.gen) return;
      // No answer (no Node, a timeout): a state of its own with Try again, never the off screen.
      if (!this.takeStatus(st, cx, asked)) { this.reloadPicks(cx); return; }
      this.reloadPicks(cx);
      // Turn on's "workspace.jsonc has a mistake" goes once the file reads right again (jsoncStep).
      if (this.jsoncMark) { this.jsoncMark = jsoncStep(this.jsoncMark, st.json); if (!this.jsoncMark && this.error === this.jsoncError) { this.error = null; cx.notify(); } }
      if (this.offCount === null) this.offCount = st.json.defaultCounts ?? [];
      // The off screen's chip and box follow the block and decisions-review at every read, unless pressed there
      // (a Keep changed in the gear, then Turn off, comes back as it was; a review switched off stays off).
      if (st.json.on) this.offPicked = {};
      ({ keep: this.keep, review: this.review } = offChoices(st.json, this.offPicked));
      if (!st.json.on) { this.list = null; this.decisions = []; cx.notify(); return; }
      const ls = await cli(ws, ["list"]);
      if (gen !== this.gen) return;
      if (!ls.json) { this.loadError = `the list: ${ls.error ?? "no answer"}`; cx.notify(); return; }
      const before = JSON.stringify(this.decisions.map((d) => [keyOf(d), d.group, d.status, settleSig(d.settle)]));
      this.list = ls.json;
      this.decisions = decisionsOf(ls.json);
      if (JSON.stringify(this.decisions.map((d) => [keyOf(d), d.group, d.status, settleSig(d.settle)])) !== before) this.changedAt = Date.now();
      this.screen = startScreen(this.decisions);
      // Nothing picked by hand yet: the first row, unless a starting step's screen shows instead.
      // Narrow, after "← Decisions": the list stays, nothing is picked for it.
      if (this.listOnly) this.sel = null;
      else if (!this.picked || !this.decisions.some((d) => keyOf(d) === this.sel)) this.sel = firstPick(this.decisions, this.picked ? this.sel : null, this.screen);
      cx.notify();
      // The specs every time (the status line counts them); the rest for the tab shown.
      await this.loadSpecs(cx, gen);
      if (this.tab === "specs") await this.readBoardCards(cx);
      if (gen !== this.gen) return;
      if (this.tab === "specs") {
        await this.fetchSpecShow(cx, gen);
        // Visual changes says what Archify allows (Visualize changes, or Open Maps to install it): its state, read
        // when not known yet, on Refresh and on coming back to the view, and at most once a minute after.
        if (gen === this.gen && (scan || !this.engine || Date.now() - (this.engineAt ?? 0) > 60000)) await this.readEngineNow(cx);
      }
      else if (this.tab === "docs") { await this.loadDocs(cx, gen); await this.fetchDocShows(cx, gen); }
      else if (this.tab === "maps") await this.loadMaps(cx, gen);
      else { await this.fetchShow(cx, gen); await this.fetchExtra(cx, gen); }
      if (scan) this.scan(cx);
    });
  }

  // workspace.jsonc doesn't parse or its decisions block has a mistake: every press that writes is off.
  frozen() { return Boolean(this.status?.parseError || this.status?.configError); }

  // status's answer taken: false when there's nothing more to read (no answer, or a workspace.jsonc
  // that doesn't parse).
  // asked: when the read started. One that started before a Build style press had written (or while it ran) keeps the
  // row as the press showed it: its answer may be from before the write, and the press's own re-read follows.
  takeStatus(st, cx, asked = 0) {
    if (!st.json) { this.loadError = st.error ?? "herdr-ws-spec gave no answer"; cx.notify(); return false; }
    this.loadError = null;
    st = { ...st, json: styleReadTaken(this.status, st.json, { asked, doneAt: this.styleDoneAt ?? 0, busy: this.busy === "set-style" }) };
    // workspace.jsonc doesn't parse, and it had (or still shows) a decisions block: the view stays as
    // it was, with what it last read, and says so (the gear's state 4a), rather than the off screen.
    // What's on disk is read again once the file is saved (the folder watch).
    if (st.json.parseError && (this.status?.on || st.json.blockSeen)) {
      const was = this.status?.on ? this.status : st.json;
      // The build style is read fresh: every workspace's from ~/.herdr/settings.jsonc, and whether this one follows it
      // from the broken file's text (buildStyleFrom null while it holds a "buildStyle": its own can't be told).
      const style = { ...Object.fromEntries(STYLE_FIELDS.map((k) => [k, st.json[k]])), buildStyleEveryError: st.json.buildStyleEveryError };
      if (this.status && style.buildStyleFrom !== this.status.buildStyleFrom) this.styleScopeAt = Date.now();
      this.status = { ...was, ...style, on: true, configError: st.json.configError, parseError: true, problem: st.json.problem ?? null };
      this.armed = null; // a drop asked once can't be answered now
      cx.notify();
      return false;
    }
    if (!st.json.on) { this.gear = false; this.keepNote = null; }
    // Only for <name> and Same as every workspace swapped (here or in another view): the one now there waits.
    if (this.status && st.json.buildStyleFrom !== this.status.buildStyleFrom) this.styleScopeAt = Date.now();
    if (st.json.configError) this.armed = null;
    this.status = st.json;
    return true;
  }

  // The pick for every workspace lives in ~/.herdr/settings.jsonc, outside the watch: looked at every 2 s
  // while the gear's panel shows and the view is shown in a visible window, and its rows (and the starting
  // steps' picker) read again when it changed (another view, a dialog, by hand).
  lookSettings(cx) {
    if (!this.gear || !this.gearPick || this.settingsLook || Date.now() - (this.settingsAt ?? 0) <= 2000) return;
    this.settingsLook = true;
    this.settingsAt = Date.now();
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(`${home()}/.herdr/settings.jsonc`).catch(() => null);
        // status too (it reloads the picks): every workspace's build style lives there as well.
        if (this.settingsText !== undefined && text !== this.settingsText) { if (this.busy) this.reloadPicks(cx); else this.readStatus(cx); }
        this.settingsText = text;
      } finally { this.settingsLook = false; }
    });
  }

  // The Agents rows read again: workspace.jsonc (its own picks) or ~/.herdr/settings.jsonc (the pick for
  // every workspace, which another Specs view or a dialog may have changed).
  // The starting steps' picker too, wherever the gear's are read (its trigger shows what starts).
  reloadPicks(cx) {
    this.picker?.reload?.(cx);
    if (this.gear && this.gearPick) for (const p of Object.values(this.gearPick)) p.reload(cx);
  }

  // The beside pane's gear: status alone (the pane reads no list of its own).
  readStatus(cx) {
    if (!this.workspace) return;
    const gen = this.gen, ws = this.workspace;
    this.loadedAt = Date.now();
    const asked = Date.now();
    cx.spawn(async (cx) => {
      const st = await cli(ws, ["status"]);
      if (gen !== this.gen) return;
      this.takeStatus(st, cx, asked);
      this.reloadPicks(cx);
      cx.notify();
    });
  }
  // Read again after a press or a change on disk: the beside pane its status, the rest everything.
  reread(cx) { if (this.beside) this.readStatus(cx); else this.load(cx); }

  // spec list: the Specs tab's rows.
  async loadSpecs(cx, gen) {
    const r = await cli(this.workspace, ["spec", "list"]);
    if (gen !== this.gen) return;
    if (!Array.isArray(r.json?.specs)) { this.specError = r.error ?? "herdr-ws-spec gave no answer"; this.specs = []; cx.notify(); return; }
    this.specError = null;
    const sig = (xs) => JSON.stringify(xs.map((x) => [specKey(x), x.group, x.status, x.proposes ?? [], x.quotes?.gone ?? 0, (x.withdrawn?.decisions ?? []).map(settleSig)]));
    const before = sig(this.specs);
    this.specs = specsOf(r.json);
    if (sig(this.specs) !== before) this.changedAt = Date.now();
    if (this.listOnly && this.tab === "specs") this.specSel = null;
    else if (!this.specPicked || !this.specs.some((x) => specKey(x) === this.specSel)) this.specSel = firstOf(this.specs, SPEC_GROUPS, (x) => x.group, specKey, this.specPicked ? this.specSel : null);
    cx.notify();
  }

  selectedSpec() { return this.specs.find((x) => specKey(x) === this.specSel) ?? null; }

  // spec show for the selected spec; docs too when a quote is gone (the strip says when its document changed).
  async fetchSpecShow(cx, gen) {
    const s = this.selectedSpec();
    if (!s || s.group === "unreadable" || !s.id) return;
    const r = await cli(this.workspace, ["spec", "show", s.id, ...(s.file ? ["--at", s.file] : [])]);
    if (gen !== this.gen) return;
    if (r.json) this.specShows[specKey(s)] = r.json;
    // Picks for questions gone from Open questions, or answered in the spec since, are dropped.
    // While changing (Change answers), the answered ones' picks stay.
    const changing = r.json ? this.isChanging(s, r.json) : false;
    if (r.json && this.picks[s.id]) this.picks[s.id] = keptPicks(this.picks[s.id], r.json, { changing });
    if (r.json) {
      // Boxes of questions gone, answered or rewritten go with their picks; a question without options shows its box
      // at once: made here, never while drawing.
      const rows = s.group === "shaping" ? roundRows(r.json) : [];
      const live = new Set(rows.filter((q) => !q.answer || changing).map((q) => `${s.id}|${questionKey(q)}`));
      this.dropNotes(Object.keys(this.noteIns).filter((k) => k.startsWith(`${s.id}|`) && !live.has(k)), cx);
      for (const q of rows) if (!q.answer && !q.options.length) this.noteIn(s, q);
    }
    this.listenLook(cx); // with the page, not a tick later
    if (goneQuotes(r.json).length) await this.loadDocs(cx, gen);
    if (s.group === "branch" && s.branch) await this.fetchPr({ id: s.id, branch: s.branch, worktree: s.worktree ?? specWorktree(s), repo: s.repo });
    this.noteChange();
    cx.notify();
  }

  // docs: the Docs tab's rows.
  async loadDocs(cx, gen) {
    const r = await cli(this.workspace, ["docs"]);
    if (gen !== this.gen) return;
    if (!Array.isArray(r.json?.documents)) { this.docError = r.error ?? "herdr-ws-spec gave no answer"; this.docs = []; cx.notify(); return; }
    this.docError = null;
    this.docInfo = r.json;
    this.docs = r.json.documents;
    if (this.listOnly && this.tab === "docs") this.docSel = null;
    else if (!this.docPicked || !this.docs.some((x) => docKey(x) === this.docSel)) this.docSel = firstOf(this.docs, DOC_GROUPS, docGroup, docKey, this.docPicked ? this.docSel : null);
    cx.notify();
  }

  selectedDoc() { return (this.docs ?? []).find((x) => docKey(x) === this.docSel) ?? null; }

  // The selected document's quoting specs, shown (their quotes, criteria and cards).
  async fetchDocShows(cx, gen) {
    const d = this.selectedDoc();
    for (const q of (d?.quotedBy ?? []).slice(0, 8)) {
      const s = this.specs.find((x) => x.id === q.spec);
      if (!s) continue;
      const r = await cli(this.workspace, ["spec", "show", s.id, ...(s.file ? ["--at", s.file] : [])]);
      if (gen !== this.gen) return;
      if (r.json) this.specShows[specKey(s)] = r.json;
    }
    cx.notify();
  }

  // show <id> for the selected decision (its reviews, told, text, built on it).
  async fetchShow(cx, gen) {
    const d = this.selected();
    if (!d) return;
    if (d.group === "unreadable") {
      // A file that can't be read: its first lines as the CLI read them (show --at <file>).
      const r = await cli(this.workspace, ["show", ...(d.id ? [d.id] : []), "--at", d.file, "--no-scan"]);
      if (gen !== this.gen) return;
      this.shows[keyOf(d)] = { lines: Array.isArray(r.json?.lines) ? r.json.lines : [] };
      cx.notify();
      return;
    }
    const r = await cli(this.workspace, SHOW(d));
    if (gen !== this.gen) return;
    if (r.json) this.shows[keyOf(d)] = r.json;
    // Cards by the file the CLI found them in (a card's file needn't be <id>.md).
    const files = {};
    for (const c of r.json?.builtOn?.cards ?? []) if (c?.id && c.cardFile) files[c.id] = c.cardFile;
    for (const x of r.json?.told ?? []) if (x?.card && x.cardFile) files[x.card] = x.cardFile;
    for (const c of [...new Set([d.card, ...(r.json?.builtOn?.cards ?? []).map((c) => c.id), ...(r.json?.reviews ?? []).map((x) => x.card), ...(r.json?.told ?? []).map((x) => x.card)].filter(Boolean))]) {
      if (!(c in this.cards) || (files[c] && this.cards[c]?.file !== files[c])) this.cards[c] = await cardInfo(this.workspace, c, files[c] ?? null);
    }
    if (ownBranch(d.branch) && d.group === "branch") await this.fetchPr(d);
    this.noteChange();
    cx.notify();
  }

  // The rows whose line needs more than list gives: what the waiting agent was told, a Goes against.
  async fetchExtra(cx, gen) {
    const alert = shared("workspaces.specs.alert")?.[this.workspace]?.ids ?? [];
    const want = this.decisions.filter((d) => d.id && (d.group === "waiting" || (d.group === "inForce" && alert.includes(d.id)))).slice(0, 12);
    for (const d of want) {
      const r = await cli(this.workspace, SHOW(d));
      if (gen !== this.gen) return;
      if (r.json) this.extra[d.id] = r.json;
    }
    for (const d of this.decisions.filter((x) => x.group === "branch" && ownBranch(x.branch)).slice(0, 6)) await this.fetchPr(d);
    if (gen !== this.gen) return;
    this.noteChange();
    cx.notify();
  }

  // The pull request of a decision's own branch (gh, in its worktree or repo), at most once a minute.
  async fetchPr(d) {
    const was = this.prs[d.id];
    if (was?.readAt && Date.now() - was.readAt < 60000) return;
    const cwd = d.worktree ?? (this.status?.repos ?? []).find((r) => r.name === d.repo)?.path;
    if (!cwd) return;
    const r = await exec("gh", ["pr", "list", "--head", d.branch, "--state", "all", "--json", "number,state,url", "--limit", "5"], { cwd, timeout: 20000 }).catch(() => null);
    const pr = r?.code === 0 ? branchPr(r.stdout) : null;
    // gh not there or not signed in: what was known stays (a pull request opened from here).
    this.prs[d.id] = r?.code === 0 ? { ...(pr ?? {}), readAt: Date.now(), none: !pr } : { ...(was ?? {}), readAt: Date.now() };
  }

  // The worktrees' changes nobody reviewed yet (scan), when shown and once a minute while shown.
  scan(cx) {
    if (this.scanning || !this.status?.on) return;
    this.scanning = true;
    this.scanAt = Date.now();
    const gen = this.gen;
    cx.spawn(async (cx) => {
      try {
        const r = await cli(this.workspace, ["scan"], { timeout: 120000 });
        if (gen !== this.gen) return;
        if (r.json) { this.scanned = r.json.notReviewed ?? []; cx.notify(); }
      } finally { this.scanning = false; }
    });
  }

  // The selected decision's strip and buttons changed (an answer arrived after the click that
  // selected it): the buttons now under the pointer wait half a second (guarded()).
  noteChange() {
    let sig;
    if (this.tab === "specs") {
      const sp = this.selectedSpec();
      const show = sp ? this.specShows[specKey(sp)] : null;
      sig = `s:${specSig(sp, show, { agentThere: this.agentThere(sp), pr: sp?.id ? this.prs[sp.id] : null, build: sp ? this.specBuildCtx(sp) : null, changing: sp ? this.isChanging(sp, show) : false, putBackError: sp ? this.refusalOf(sp) : null })}|${handSig(show)}`
        // Its Visual changes buttons follow the diagrams, Archify's state and the last Open's answer.
        + `|${sp ? JSON.stringify([(sp.diagrams ?? []).map((d) => [d.name, d.branch ?? ""]), engineState(this.engine, { busy: this.busy === "install" }).state, Object.entries(this.diagramMsg).filter(([k, v]) => v && k.startsWith(`${specKey(sp)}|`))]) : ""}`
        // The Listen line: what it offers, and its script open, move what's under it. A step doesn't.
        + `|${sp ? this.listenSig(specKey(sp)) : ""}`;
    } else if (this.tab === "maps") {
      // A map's head and strip follow Archify's state and the last Open's answer.
      const m = this.selectedMap();
      sig = `m:${m ? mapKey(m) : ""}|${engineState(this.engine, { busy: this.busy === "install" }).state}|${m ? JSON.stringify(this.mapMsg[mapKey(m)] ?? null) : ""}`;
    } else {
      const d = this.selected();
      const s = d ? this.shows[keyOf(d)] ?? (d.id ? this.extra[d.id] : null) : null;
      sig = detailSig(d, s, d?.id ? this.prs[d.id] : null);
    }
    if (sig !== this.sig) { this.sig = sig; this.changedAt = Date.now(); }
  }

  // A file this copy shows (a decision, a spec, a document, the workspace's workspace.jsonc), for the
  // editors' stamps: a save of it from anywhere makes this copy read again.
  showsFile(path) {
    if (!path || !this.workspace) return false;
    if (path === `${defOf(this.workspace)?.dir}/workspace.jsonc`) return true;
    return (this.decisions ?? []).some((d) => d.file === path) || (this.specs ?? []).some((s) => s.file === path)
      || (this.docs ?? []).some((d) => d.file === path) || (this.maps ?? []).some((m) => m.file === path)
      || (this.specs ?? []).some((s) => (s.diagrams ?? []).some((d) => d.file === path));
  }

  // A button that needs the switcher's sidebar copy: done when it's there, else said in place.
  viaSwitcher(fn, cx) {
    if (away()) { this.notice = AWAY; cx?.notify(); return false; }
    this.notice = null;
    fn();
    return true;
  }
  // A decision, spec, document or workspace.jsonc: floating in a window over the layout (floatfile.js),
  // one per file, so the view stays as it is. Opened from here, so no switcher is needed; a file that
  // isn't there gets the opener's notice (Specs has no starter for these). Resolves to the overlay id.
  openFile(path, cx) {
    this.notice = null;
    cx?.notify();
    return openFloating(path, { kind: "window", owner: this.floatOwner });
  }

  // The workspace's def, as the switcher has it; while its workspace.jsonc doesn't parse the switcher
  // keeps it under its id alone, so the name is the one status last read.
  liveDef() {
    const d = defOf(this.workspace);
    return d?.error && this.status?.parseError && this.status?.name ? { ...d, name: this.status.name } : d;
  }

  // --- the gear's panel ---

  // The gear: open the panel (the keyboard on it, for Esc), or close it.
  toggleGear(cx) {
    if (this.gear) return this.closeGear(cx);
    this.gear = true;
    // Read now: every workspace's build style may have changed in another workspace's gear meanwhile.
    this.readStatus(cx);
    // Archify's row: read now (installed or removed from another view, a terminal).
    this.readEngine(cx);
    // The Agents rows' pickers, read now (what Start a spec and Record start with in this workspace).
    if (!this.gearPick || this.gearPick.spec.workspace !== this.workspace) this.gearPick = { spec: new AgentPicker(this.workspace, cx, { key: "spec", gear: true }), decision: new AgentPicker(this.workspace, cx, { key: "decision", gear: true }),
      build: new BuildPicker(this.workspace, cx) };
    else this.reloadPicks(cx);
    this.keepNote = null;
    this.reviewNote = null;
    this.notice = null;
    this.error = null;
    this.armed = null;
    this.gearFromQuery = Boolean(this.queryHad);
    // On the panel once it's drawn: a handle focuses only an element that's on screen.
    cx.timer.after(1, () => { try { this.gearHandle.focus(); } catch {} });
    cx.notify();
  }

  // Close the panel: what was there shows again, the same tab and row. The keyboard goes back only while
  // the panel still held it (a click in a terminal meanwhile keeps it there; it can't be handed back to
  // one): to the Filter box if that had it when the gear was pressed, else to the layout's screen (its own
  // handle) or, in a tab or pane, to the Filter box, the list's one place for keys. keyboard: false for a
  // press on a row, which takes it itself.
  closeGear(cx, keyboard = true) {
    if (!this.gear) return;
    let had = false;
    try { had = this.gearHandle.is_focused(); } catch {}
    this.gear = false;
    // What the panel covered comes back under the pointer: a press within half a second (the second half
    // of a double-click on the ×) mustn't land on a button that slid in, as after select().
    this.changedAt = Date.now();
    this.keepNote = null;
    this.reviewNote = null;
    if (this.armed?.kind === "off" || this.armed?.kind === "uninstall") this.armed = null;
    this.picker?.reload?.(cx); // a pick changed in the gear shows beside the starting steps at once
    this.error = null;
    if (keyboard && had && !this.beside) {
      const toQuery = this.gearFromQuery || !this.follow;
      cx.timer.after(1, () => { try { if (toQuery) this.query.focus(); else this.handle.focus(); } catch {} });
    }
    cx.notify();
  }

  // Narrow: the list alone, nothing picked on the shown tab (the detail's "← Decisions" and the panel's Back).
  toList(cx) {
    if (this.tab === "specs") this.specSel = null; else if (this.tab === "docs") this.docSel = null; else if (this.tab === "maps") this.mapSel = null; else this.sel = null;
    this.picked = this.specPicked = this.docPicked = this.mapPicked = true;
    this.listOnly = true;
    this.armed = null;
    cx.notify();
  }

  // A chip pressed: herdr-ws-spec set <key> <value> --me, over workspace.jsonc as it is now. The status
  // line and the chips follow at once; then everything is read again.
  setBlock(key, value, cx) {
    const st = this.status;
    // The review row's value is its automation's switch (status.review), the others the block's keys (Build style
    // has its own press, setStyle).
    const isReview = key === "review";
    const field = key;
    const now0 = isReview ? (st?.review?.exists && st.review.enabled ? "on" : "off") : st?.[field];
    if (!st?.on || st.configError || this.busy || now0 === value) return;
    const now = Date.now();
    if (tooSoon(this.pressAt, now)) return;
    this.pressAt = now;
    const a = setArgs(key, value);
    if (!a) return;
    // Lit at once, and the status line with it; put back if herdr-ws-spec refuses.
    const was = isReview ? st.review : st[field];
    this.status = isReview ? { ...st, review: { ...(st.review ?? {}), exists: true, enabled: value === "on" } } : { ...st, [field]: value };
    if (isReview) this.reviewNote = null;
    this.busy = `set-${key}`;
    this.error = null;
    cx.notify();
    const c = st.counts ?? {};
    const ws = this.workspace, name = this.liveDef()?.name ?? ws, n = total(c) + (Number(c.unreadable) || 0);
    cx.spawn(async (cx) => {
      try {
        const r = await cli(ws, a);
        if (ws !== this.workspace) return;
        if (r.json?.ok !== true) { this.error = setError(r.json, r.error, name); this.status = isReview ? { ...this.status, review: was } : { ...this.status, [field]: was }; return; }
        if (key === "keep" && r.json.changed) this.keepNote = { n };
        if (isReview && r.json.added) this.reviewNote = { added: true };
        setShared("workspaces.specs.changed", { workspace: ws, at: Date.now() });
      } finally {
        this.busy = null;
        this.reread(cx);
        cx.notify();
      }
    });
  }

  // A press on the Build style row (viewfacts stylePress): a chip writes every workspace's style while the workspace
  // follows it (set style <s> --every --me), else its own; Only for <name> keeps the shown style as its own, Same as
  // every workspace takes its own out. Lit at once, put back if herdr-ws-spec refuses, then everything read again.
  // Every workspace's chips work while workspace.jsonc has a mistake; the rest waits for it (styleRow's offs).
  setStyle(press, cx) {
    const st = this.status;
    if (!st?.on || this.busy) return;
    const now = Date.now();
    if (tooSoon(this.pressAt, now)) return;
    // Only for <name> and Same as every workspace take each other's place under the pointer: the newcomer waits.
    if (press.scope && tooSoon(this.styleScopeAt, now)) return;
    const p = stylePress(st, press);
    if (!p) return;
    if (this.frozen() && !(press.chip && st.buildStyleFrom !== "own")) return;
    this.pressAt = now;
    const was = Object.fromEntries(STYLE_FIELDS.map((k) => [k, st[k]]));
    this.status = p.status;
    if (p.status.buildStyleFrom !== st.buildStyleFrom) this.styleScopeAt = now;
    this.busy = "set-style";
    this.error = null;
    cx.notify();
    const ws = this.workspace, name = this.liveDef()?.name ?? ws;
    cx.spawn(async (cx) => {
      try {
        const r = await cli(ws, p.args);
        if (ws !== this.workspace) return;
        if (r.json?.ok !== true) {
          this.error = styleError(r.json, r.error, name);
          if (this.status?.buildStyleFrom !== was.buildStyleFrom) this.styleScopeAt = Date.now();
          this.status = { ...this.status, ...was };
          return;
        }
        setShared("workspaces.specs.changed", { workspace: ws, at: Date.now() });
      } finally {
        this.busy = null;
        this.styleDoneAt = Date.now();
        this.reread(cx);
        cx.notify();
      }
    });
  }

  // The tag a row wears while it holds this workspace's own choice, and the dim words while it follows every
  // workspace: the Agents rows' and the Build style row's, drawn alike.
  onlyInTag(t, name) {
    return div().flex_none().px(7).py(1).rounded(5).border_1().border_color(t.accent).text_size(11.5).text_color(t.accent).child(`Only in ${name}`);
  }
  forEveryWords(t) { return div().text_size(12).text_color(t.dim).child("For every workspace"); }

  // Turn Specs off for <name> (criterion 7), answered in its strip: herdr-ws-spec off --me, then the view
  // reads again and shows the off screen. Nothing else is written.
  turnOff(cx) {
    if (this.busy || this.frozen()) return;
    this.busy = "off";
    this.armed = null;
    this.error = null;
    cx.notify();
    const ws = this.workspace, name = this.liveDef()?.name ?? ws;
    cx.spawn(async (cx) => {
      try {
        const r = await cli(ws, ["off", "--me"]);
        if (ws !== this.workspace) return; // another workspace is shown now: its view isn't this answer's
        if (r.json?.ok !== true) { this.error = setError(r.json, r.error, name); return; }
        setShared("workspaces.specs.changed", { workspace: ws, at: Date.now() });
      } finally {
        this.busy = null;
        this.offCount = null;
        this.reread(cx);
        cx.notify();
      }
    });
  }

  // An Agents row: the picker (the dialogs' own, with Kept for), "For every workspace" or the tag "Only in
  // <name>" with Same as every workspace, and its lines (pickfacts agentRowLines).
  agentRow(t, key, label, stack, name) {
    const p = this.gearPick?.[key];
    if (p) p.frozen = this.frozen(); // Only in and Same as every workspace are off while the file has a mistake
    const own = p?.from === "own";
    const right = !p?.src ? div()
      : own ? h_flex().gap(8).items_center()
        .child(this.onlyInTag(t, name))
        .child(this.button(t, `specs-gear-same-${key}`, "Same as every workspace", (cx) => p.scope("every", cx), { quiet: true, off: Boolean(p.scoping) || p.frozen, tip: p.frozen ? "Fix workspace.jsonc first: it has a mistake" : "Takes this workspace's own pick out" }))
      : this.forEveryWords(t);
    const lines = key === "build" ? buildRowLines(p?.src ?? null, name) : p?.src ? agentRowLines(key, p.src, p.own, name) : [{ text: "Reading…" }];
    if (p?.error) lines.push({ text: p.error, tone: "blocked" });
    const rightCol = v_flex().flex_1().min_w(0).gap(6)
      .child(h_flex().flex_wrap().gap(10).items_center().child(p ? p.popup(t, `specs-gear-pick-${key}`) : div()).child(right))
      .children(lines.map((x) => div().text_size(12).line_height("18px").text_color(x.tone ? t[x.tone] : t.dim).child(x.text)));
    return (stack
      ? v_flex().flex_none().gap(6).child(div().text_size(12.5).font_medium().child(label)).child(rightCol)
      : h_flex().flex_none().gap(12).items_start().child(div().w(140).flex_none().pt(5).text_size(12.5).font_medium().child(label)).child(rightCol))
      .when(this.dw > 0, (el) => el.w(this.dw));
  }

  // Automations, open on decisions-review, as the sidebar's footer opens it.
  openAutomations() {
    openOverlay({ mod: "ws-automations", kind: "dialog", modal: true, width: 940, height: 680, props: { workspace: this.workspace, pick: { scope: "workspace", name: "decisions-review" } } });
  }

  // A switch, as Settings draws one (ws-settings/extras.js toggle): 36×20. off: greyed, no clicks.
  toggleEl(t, id, on, onClick, off = false) {
    return div().id(id).w(36).h(20).flex_none().rounded(10).p(2).flex()
      .bg(on ? t.accent : t.hover).when(on, (el) => el.justify_end())
      .when(off, (el) => el.opacity(0.4))
      .when(!off, (el) => el.cursor_pointer().on_click((_e, cx) => onClick(cx)))
      .child(div().w(16).h(16).rounded(8).bg(on ? t.accent_foreground : t.muted));
  }

  // History's 28px icon button, as Refresh; raised with its border while the panel shows.
  gearButton(t) {
    const on = this.gear;
    return h_flex().id("specs-gear").size(28).flex_none().items_center().justify_center().rounded(7).cursor_pointer()
      .when(on, (el) => el.bg(t.raised).border_1().border_color(t.border).text_color(t.foreground))
      .when(!on, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .tooltip(gearTitle(this.liveDef()?.name ?? this.workspace ?? ""))
      .on_click((_e, cx) => this.toggleGear(cx))
      .child(svg("mods/workspace-chrome/settings.svg").size(14));
  }

  // A choice chip, as the off screen's: 26 tall, 13 corners; lit with the accent border. off: greyed,
  // nothing lit, not pressable (a mistaken workspace.jsonc).
  // again: a press on the lit chip still counts (Build style's One slice at a time over a value that is neither).
  choiceChip(t, id, label, lit, fn, off = false, again = false) {
    const on = lit && !off;
    return h_flex().id(id).h(26).px(11).flex_none().items_center().rounded(13).text_size(12)
      .border_1().border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_color(on ? t.foreground : t.muted)
      .when(off, (el) => el.opacity(0.5))
      .when(!off && (!on || again), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => { if (!off && (!lit || again)) fn(cx); })
      .child(label);
  }

  // A row of the panel: its label, then its chips with their lines under them. Narrow: the label above.
  // scope: a line under the chips (Build style's For every workspace or Only in <name>), when given.
  settingRow(t, narrow, label, chips, lines, scope = null) {
    const right = v_flex().flex_1().min_w(0).gap(6)
      .child(h_flex().flex_wrap().gap(6).children(chips))
      .when(Boolean(scope), (el) => el.child(scope))
      .children(lines.filter(Boolean).map((x) => div().text_size(12).line_height("18px").text_color(x.tone ? t[x.tone] : t.dim).child(x.text)));
    // The pane's width (this.dw): inside the scroll area a row has none of its own, and its lines would wrap early.
    return (narrow
      ? v_flex().flex_none().gap(6).child(div().text_size(12.5).font_medium().child(label)).child(right)
      : h_flex().flex_none().gap(12).items_start().child(div().w(140).flex_none().pt(4).text_size(12.5).font_medium().child(label)).child(right))
      .when(this.dw > 0, (el) => el.w(this.dw));
  }

  // "Specs in <name>": This workspace (Keep new decisions, Who accepts, Build style, where things are read from).
  // The review switch, Turn Specs off and the Agents section come after the folder rows (S2, S3).
  gearPane(t, def, narrow) {
    this.dw = this.width > 0 ? Math.max(0, this.width - (narrow ? 0 : 290) - 44) : 0;
    // Under 460 px of its own (narrow, or a view not much over NARROW), labels go above their chips.
    const stack = narrow || (this.dw > 0 && this.dw < 460);
    const st = this.status ?? {};
    const name = def.name;
    const broken = gearBroken(st, name);
    const off = Boolean(broken);
    // The head (Back when narrow, a press's error, the title with its × and line) stays put while the
    // rest scrolls under it, with a line under it; in a pane under 400 px, it scrolls with the rest.
    const top = [];
    const body = [];
    if (narrow) top.push(div().id("specs-gear-back").flex_none().mb(10).text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      // To the list itself, also when a row was picked before the pane was narrowed.
      .on_click((_e, cx) => { this.closeGear(cx); if (narrow && !this.beside) this.toList(cx); }).child("← Back to the list"));
    // A press's error: over the title as before; pinned, in its own capped box under the title (pinnedHead).
    const gearMsgs = [];
    if (this.error) gearMsgs.push(h_flex().flex_none().mb(12).px(12).py(8).gap(10).items_start().rounded(8).border_1().border_color(t.blocked).bg(t.surface).text_size(12)
      .child(div().flex_1().min_w(0).pt(5).child(this.error))
      .child(this.button(t, "specs-gear-error-ok", "OK", (cx) => { this.error = null; cx.notify(); })));
    // The × at the title's right, the package's Close × (closeX in dialogs.js): it is the gear's own
    // press, toggleGear, so it closes the panel and puts the keyboard back as the gear does.
    top.push(h_flex().flex_none().gap(10).items_start().when(this.dw > 0, (el) => el.w(this.dw))
      .child(v_flex().flex_1().min_w(0).gap(4)
        .child(div().text_size(17).font_semibold().child(gearTitle(name)))
        .child(div().text_size(12.5).text_color(t.muted).child(gearLine(name))))
      .child(div().id("specs-gear-close").size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close")
        .on_click((_e, cx) => this.toggleGear(cx))
        .child(svg("mods/workspace-chrome/x.svg").size(14))));
    body.push(div().flex_none().pt(16).pb(8).text_size(11.5).text_color(t.dim).child("This workspace"));
    const v = v_flex().flex_none().gap(14);
    if (broken) v.child(this.strip(t, "blocked", "specs-gear-broken", broken.title, broken.words,
      [this.button(t, "specs-gear-open", "Open workspace.jsonc", (cx) => this.openFile(`${def.dir}/workspace.jsonc`, cx))]));
    const keep = broken ? null : st.keep === "out" ? "out" : "in";
    const accept = broken ? null : st.accept === "agent" ? "agent" : "you";
    v.child(this.settingRow(t, stack, "Keep new decisions", [
      this.choiceChip(t, "specs-gear-keep-in", "In the repos", keep === "in", (cx) => this.setBlock("keep", "in", cx), off),
      this.choiceChip(t, "specs-gear-keep-out", `Out, in ${name}'s folder`, keep === "out", (cx) => this.setBlock("keep", "out", cx), off),
    ], broken ? [] : [{ text: keepLine(keep, name) }, this.keepNote ? { text: keepAfterLine(this.keepNote.n), tone: "muted" } : null]));
    v.child(this.settingRow(t, stack, "Who accepts", [
      this.choiceChip(t, "specs-gear-accept-you", "You", accept === "you", (cx) => this.setBlock("accept", "you", cx), off),
      this.choiceChip(t, "specs-gear-accept-agent", "The agent", accept === "agent", (cx) => this.setBlock("accept", "agent", cx), off),
    ], broken ? [] : [{ text: acceptLine(accept) }]));
    // How Build slices… builds a spec's slices: every workspace's style while this one follows it, or its
    // own (viewfacts styleRow), with For every workspace / Only for <name> or Only in <name> / Same as every workspace
    // under the chips, as the Agents rows.
    const sr = styleRow(st, { name, frozen: off });
    const sChip = (id, label, v) => this.choiceChip(t, id, label, sr.style === v && !sr.chipsOff, (cx) => this.setStyle({ chip: v }, cx), sr.chipsOff, sr.again && sr.style === v);
    const sBtn = this.button(t, sr.own ? "specs-gear-style-same" : "specs-gear-style-only", sr.button, (cx) => this.setStyle({ scope: sr.own ? "same" : "own" }, cx),
      { quiet: true, off: sr.buttonOff, tip: sr.buttonTip });
    v.child(this.settingRow(t, stack, "Build style", [
      sChip("specs-gear-style-slices", "One slice at a time", "slices"),
      sChip("specs-gear-style-together", "Together on one branch", "together"),
    ], sr.own && off ? [] : sr.lines,
    h_flex().flex_wrap().gap(8).items_center()
      .child(sr.own ? this.onlyInTag(t, name) : sr.unknown ? div().text_size(12).text_color(t.dim).child(sr.label) : this.forEveryWords(t)).child(sBtn)));
    // Review each new pull request against the decisions: a switch tied to decisions-review's file.
    const rv = reviewRow(st, { name, note: this.reviewNote, broken: Boolean(broken) });
    v.child(h_flex().flex_none().gap(12).items_start().when(this.dw > 0, (el) => el.w(this.dw))
      .child(v_flex().flex_1().min_w(0).gap(4)
        .child(div().text_size(12.5).font_medium().child(rv.label))
        .children(rv.lines.map((x) => div().text_size(12).line_height("18px").text_color(x.tone ? t[x.tone] : t.dim).child(x.text)))
        .when(rv.open && featureOn("automations"), (el) => el.child(h_flex().child(this.button(t, "specs-gear-automations", "Open Automations", () => this.openAutomations(), { quiet: true })))))
      .when(rv.toggle !== null, (el) => el.child(div().pt(1).child(this.toggleEl(t, "specs-gear-review", rv.on, (cx) => this.setBlock("review", rv.on ? "off" : "on", cx), rv.off || Boolean(this.busy))))));
    body.push(v);
    // Where decisions, specs and documents are read from: Change folders opens workspace.jsonc in a
    // floating window (ADR-0001); its save makes the view read again, so these rows follow.
    const rows = broken ? [this.quiet(t, "Shown again once workspace.jsonc is fixed.")] : folderRows(st, this.decisions).map((r) => (stack
      ? v_flex().flex_none().gap(2).py(2).text_size(12.5).when(this.dw > 0, (el) => el.w(this.dw))
        .child(h_flex().gap(10).child(div().w(110).flex_none().truncate().child(r.name))
          .child(div().flex_1().min_w(0).truncate().text_color(t.muted).when(!String(r.folder).startsWith("in "), (el) => el.font_family(mono()).text_size(12)).child(r.folder)))
        .child(div().pl(120).truncate().text_color(r.bad ? t.blocked : t.muted).tooltip(r.what).child(r.what))
      : h_flex().flex_none().gap(10).py(2).text_size(12.5).items_center().when(this.dw > 0, (el) => el.w(this.dw))
        .child(div().w(130).flex_none().truncate().child(r.name))
        .child(div().w(150).flex_none().truncate().text_color(t.muted).when(!String(r.folder).startsWith("in "), (el) => el.font_family(mono()).text_size(12)).child(r.folder))
        .child(div().flex_1().min_w(0).truncate().text_color(r.bad ? t.blocked : t.muted).tooltip(r.what).child(r.what))));
    // The pane's width, so a long title wraps rather than push Change folders out of sight.
    body.push(this.section(t, "Where decisions, specs and documents are read from",
      this.button(t, "specs-gear-folders", "Change folders", (cx) => this.openFile(`${def.dir}/workspace.jsonc`, cx), { quiet: true, tip: "Opens workspace.jsonc" }), rows)
      .when(this.dw > 0, (el) => el.w(this.dw)));
    // Turn Specs off for <name>: quiet and red, last in This workspace; it asks once in a strip in its place.
    if (this.armed?.kind === "off" && !broken) {
      const c = st.counts ?? {};
      const words = offWords(name, { decisions: total(c) + (Number(c.unreadable) || 0), specs: this.specs.filter((x) => x.group !== "unreadable").length, docs: st.docsFound ?? 0 },
        runningAgents(this.specs, this.decisions, terminals().map((x) => x.address)));
      const pair = (id, text, fn, el) => el.id(id).h(28).px(11).flex_none().items_center().rounded(7).text_size(12).cursor_pointer()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        // The second half of a double-click lands here: not an answer.
        .on_click((_e, cx) => { if (!this.busy && !tooSoon(this.armed?.at)) fn(cx); }).child(text);
      body.push(div().h(14), this.strip(t, "blocked", "specs-gear-off-ask", words.title,
        v_flex().gap(6).child(div().child(words.lead)).child(div().child(words.rest)),
        [pair("specs-gear-off-yes", this.busy === "off" ? "Turning off…" : "Turn off", (cx) => this.turnOff(cx), h_flex().bg(t.blocked).text_color(t.solid_foreground).font_medium().hover((x) => x.opacity(0.88))),
          pair("specs-gear-off-no", "Keep it on", (cx) => { this.armed = null; cx.notify(); }, h_flex().border_1().border_color(t.input).text_color(t.foreground).hover((x) => x.bg(t.hover)))]));
    } else {
      body.push(h_flex().flex_none().pt(14).child(div().id("specs-gear-off").flex_none().text_size(12.5).text_color(t.blocked)
        .when(Boolean(broken), (el) => el.opacity(0.5))
        .when(!broken, (el) => el.cursor_pointer().hover((x) => x.opacity(0.8)))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => this.guarded((cx) => { if (broken) return; this.armed = { kind: "off", at: Date.now() }; cx.notify(); })(cx))
        .child(`Turn Specs off for ${name}`)));
    }
    // Agents: what Start a spec and Record start with here, for every workspace or only in this one.
    body.push(this.section(t, "Agents", "what Start a spec, Record, Build slices and Build together start with",
      [this.agentRow(t, "spec", "Shapes a spec", stack, name), this.agentRow(t, "decision", "Records a decision", stack, name), this.agentRow(t, "build", "Builds cards together", stack, name)])
      .when(this.dw > 0, (el) => el.w(this.dw)));
    // Maps: the Archify engine, which every workspace's Maps uses.
    body.push(this.engineSection(t, stack));
    // In a pane too short to spare it, the head scrolls with the rest (as a spec's or decision's head does).
    // The scroll area is specs-gear-pane › specs-gear-body in both layouts, so its place survives a resize across 400 px.
    const pane = v_flex().id("specs-gear-pane").flex_1().min_w(0).min_h(0).track_focus(this.gearHandle);
    if (!this.roomToPin()) return pane.child(v_flex().id("specs-gear-body").flex_1().min_w(0).min_h(0).overflow_y_scrollbar().px(22).py(18).children([...top.slice(0, narrow ? 1 : 0), ...gearMsgs, ...top.slice(narrow ? 1 : 0), ...body]));
    return pane.child(this.pinnedHead(t, "specs-gear-head", gearMsgs, top))
      .child(v_flex().id("specs-gear-body").flex_1().min_w(0).min_h(0).overflow_y_scrollbar().px(22).pb(18).children(body));
  }

  // Whether a pane is tall enough to keep a head pinned while the rest scrolls (the gear's panel, a spec's or
  // decision's head): 400 px under it, the status bar left out; not known yet, it pins.
  roomToPin() {
    return !(this.height > 0) || this.height - (this.beside ? 0 : 26) >= 400;
  }

  // Read everything again, the scan too (the Refresh button of a tab, pane or beside copy).
  refresh(cx) {
    if (this.beside) { this.besideKey = null; this.shows = {}; this.besideTick(cx); return; }
    this.shows = {};
    this.specShows = {};
    this.extra = {};
    this.listenShown = null;
    for (const k of Object.keys(this.prs)) this.prs[k].readAt = 0;
    this.load(cx, { scan: true });
  }

  // A drop asked once (Leave it uncovered, a path's ×) goes on any other press, key or pick.
  disarm(cx) {
    if (!this.armed || this.busy) return;
    this.armed = null;
    cx.notify();
  }

  selected() { return this.decisions.find((d) => keyOf(d) === this.sel) ?? null; }

  select(key, cx) {
    if (this.sel === key && !this.screen) return;
    delete this.back[`decision:${this.sel}`];
    this.sel = key;
    this.picked = true;
    this.listOnly = false;
    this.armed = null;
    this.notice = null;
    this.error = null;
    this.changedAt = Date.now();
    const gen = this.gen;
    cx.spawn(async (cx) => { await this.fetchShow(cx, gen); });
    cx.notify();
  }

  // A guarded press (Accept, Keep it, Reopen, Decline and the rest): not the second half of a
  // double-click, not on a button that just slid under the pointer, not while another runs.
  guarded(fn) {
    return (cx) => {
      const now = Date.now();
      if (this.busy || tooSoon(this.pressAt, now) || tooSoon(this.changedAt, now)) return;
      this.pressAt = now;
      fn(cx);
    };
  }

  // A write through herdr-ws-spec, then everything read again; the switcher's tick is told at once.
  act(what, d, cx, args = null) {
    const a = args ?? actionArgs(what, d);
    if (!a) return;
    this.busy = what;
    this.error = null;
    cx.notify();
    const ws = this.workspace;
    cx.spawn(async (cx) => {
      try {
        const r = await cli(ws, a);
        if (r.error) { this.error = what === "send-back" ? sendBackError(r.error, d.review) : r.error; return; }
        setShared("workspaces.specs.changed", { workspace: ws, at: Date.now() });
        if (what === "accept-all" || what === "accept-paths") notify({ title: what === "accept-all" ? "Paths accepted" : `Paths accepted for ${d.id}`, body: "Kept in .herdr.json beside the decisions; the decision files didn't change.", level: "success" });
      } finally {
        this.busy = null;
        this.armed = null;
        this.changedAt = Date.now();
        this.load(cx);
        cx.notify();
      }
    });
  }

  // Leave it uncovered: every path proposed for it is dropped.
  dropAll(d, cx) {
    const globs = (d.proposedCovers ?? []).map((p) => p.glob);
    if (!globs.length) return;
    const ws = this.workspace; // a switch meanwhile mustn't send the rest to another workspace
    this.busy = "drop";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        for (const g of globs) {
          const r = await cli(ws, ["covers", "--drop", d.id, g, ...(d.file ? ["--at", d.file] : [])]);
          if (r.error) { this.error = r.error; break; }
        }
        setShared("workspaces.specs.changed", { workspace: ws, at: Date.now() });
      } finally { this.busy = null; this.armed = null; this.changedAt = Date.now(); this.load(cx); cx.notify(); }
    });
  }

  // Record, Replace and Ask for changes: the dialogs' own openers (dialogs.js).
  openDialog(dialog, d = null) {
    const workspace = this.workspace;
    if (dialog === "record") openRecord({ workspace });
    else if (dialog === "replace") openReplace({ workspace, decision: d });
    else if (dialog === "ask") openAsk({ workspace, decision: d });
  }

  // A starting step: the decision preset, started with the pick (launch.js).
  startStep(step, cx) {
    if (this.busy) return;
    this.busy = step;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await (step === "find" ? startFind : startCovers)({ workspace: this.workspace, pick: this.picker?.startPick?.() ?? null, status: this.status });
        notify({ title: step === "find" ? "Finding the decisions already made" : "Working out what each decision covers", body: "Its proposals wait for you here.", level: "success" });
      } catch (e) {
        this.error = `Couldn't start the agent: ${message(e)}`;
      } finally { this.busy = null; cx.notify(); }
    });
  }

  // Turn on for <workspace> (state 18): the decisions block, Keep's line, and the review automation.
  turnOn(cx) {
    if (this.busy) return;
    this.busy = "on";
    this.error = null;
    this.jsoncMark = null;
    cx.notify();
    const ws = this.workspace;
    cx.spawn(async (cx) => {
      try {
        const r = await cli(ws, onArgs({ keep: this.keep ?? "in", review: this.review, reviewedBy: this.status?.reviewedBy ?? null }));
        // A file that doesn't parse (or can't take the block) opens in the editor; every other refusal (busy,
        // changed, write, unsafe, refused) in setError's own words.
        if (r.json?.error === "jsonc") {
          const file = r.json?.file ?? `${defOf(ws)?.dir}/workspace.jsonc`;
          const shown = Boolean(await this.openFile(file));
          this.error = `${defOf(ws)?.name ?? ws}'s workspace.jsonc has a mistake, so nothing was written. ${shown ? "It's open in a window" : `Fix ${tilde(file)}`}${shown ? ": fix it" : ""}, then press Turn on again.`;
          // Whether it didn't parse, asked now: the refusal doesn't say, and while the file is broken
          // Herdr drops the workspace, so the view's own reads skip it until it's fixed.
          const why = await cli(ws, ["status"]);
          this.jsoncError = this.error;
          this.jsoncMark = { workspace: ws, parse: why.json ? /doesn.?t parse/.test(String(why.json.configError ?? "")) : null, since: Date.now() };
          return;
        }
        if (r.error || r.json?.ok === false) { this.error = r.json?.error ? setError(r.json, r.error, defOf(ws)?.name ?? ws) : `Couldn't turn Specs on: ${r.error}`; return; }
        setShared("workspaces.specs.changed", { workspace: ws, at: Date.now() });
        notify({ title: `Specs is on for ${defOf(ws)?.name ?? ws}`, body: r.json?.wroteAutomation ? "decisions-review is in Automations. Allow its check when Herdr asks." : "Agents started from now get its decisions.", level: "success" });
      } finally { this.busy = null; this.offCount = null; this.load(cx); cx.notify(); }
    });
  }

  // Start <card> (state 23): the board starts it as its own Start does, shown with that card open.
  // The card's file is the one the CLI found by its id: line. Nothing is asked while the switcher
  // isn't running: the board couldn't be shown, and a late start would surprise.
  startCard(card, cx) {
    const ws = this.workspace;
    const file = this.cards[card]?.file ?? `${workspacesDir()}/${ws}/tasks/${card}.md`;
    this.viaSwitcher(() => {
      run(`ws-switcher.show/board/${ws}/${card}`, {});
      setShared("workspaces.board.start", { owner: "screen", ws, file, worktree: false, at: Date.now() });
    }, cx);
    cx.notify();
  }

  // The board's cards, read as the board reads them (boardplan.js cardFromText), for Build slices….
  async readBoardCards(cx) {
    const ws = this.workspace;
    if (!ws) return;
    const dir = `${workspacesDir()}/${ws}/tasks`;
    let names = [];
    try { names = (await fsp.readdir(dir)).filter((n) => n.endsWith(".md") && !n.startsWith(".")); } catch {}
    const out = [];
    for (const n of names) {
      const c = cardFromText(await readTextFile(`${dir}/${n}`).catch(() => null), n, `${dir}/${n}`);
      if (c) out.push(c);
    }
    if (ws !== this.workspace) return;
    this.boardCards = out;
    this.noteChange();
    cx.notify();
  }

  // What Build slices… would do for an accepted spec (viewfacts specActions' ctx.build), counted as the
  // board's own button counts it (boardplan.js specBuildFor): the spec's one card, the card spec show names for its
  // slices' rows, the plan for it, and whether its agent runs; null while no card holds its rows (Add to board then)
  // or nothing is read yet. Never throws while drawing.
  specBuildCtx(s) {
    if (!s?.id || !isBuilt(s.group)) return null;
    const def = defOf(this.workspace);
    if (!def || !this.boardCards) return null;
    try {
      const show = this.specShows[specKey(s)] ?? null;
      const cardFile = (Array.isArray(show?.slices) ? show.slices : []).find((x) => x?.cardFile)?.cardFile ?? null;
      return specBuildFor(def, s, cardFile, this.boardCards, specInfoFrom(show), agents(), terminals(), home());
    } catch (e) { console.error(`ws-specs: Build slices for ${s.id}: ${message(e)}`); return null; }
  }

  // Build N slices…: the board's own start dialog, with its checkboxes, for the spec's one card. The board's copy
  // for this workspace opens it (shared "workspaces.board.build", taken once); when none has taken it a moment
  // later, the board is shown, and its screen takes it as it loads.
  // again: Start again… in the strip of slices whose builder closed (specBuildFor's stalled): the same dialog, which
  // counts them, also while another slice's builder runs; not while the card's own agent does.
  buildSpec(s, cx, again = false) {
    const ws = this.workspace;
    const bd = this.specBuildCtx(s);
    if (!bd?.count || !bd.parentFile || (again ? bd.cardAgent || !bd.stalled?.length : bd.builder)) return;
    const at = Date.now();
    this.viaSwitcher(() => {
      setShared("workspaces.board.build", { ws, file: bd.parentFile, spec: { id: s.id, title: s.title, file: s.file }, at });
      cx.timer.after(1500, () => {
        const ask = shared("workspaces.board.build") ?? null;
        if (ask?.at === at && !ask.taken) run(`ws-switcher.show/board/${ws}`, {});
      });
    }, cx);
    cx.notify();
  }

  // Put back (the strip of slices whose builder closed): spec unstart for them, as the strip shows them. What it kept
  // in git is said once (boardplan.js putBackWords); a refusal's words stay in the strip until the next press, nothing changed.
  putBack(s, cx) {
    const ids = (this.specBuildCtx(s)?.stalled ?? []).map((x) => x.slice);
    if (!s?.id || !ids.length || this.busy) return;
    this.busy = "put-back";
    delete this.putBackError[s.id];
    delete this.putBackSeen[s.id];
    cx.notify();
    const ws = this.workspace;
    cx.spawn(async (cx) => {
      try {
        const r = await cli(ws, ["spec", "unstart", s.id, ...ids]);
        if (r.error || !r.json || r.json.ok === false) { this.putBackError[s.id] = r.json?.message ?? r.error ?? "herdr-ws-spec refused it."; return; }
        const w = putBackWords(r.json);
        if (w) notify({ title: w.title, body: w.body, level: "success" });
        setShared("workspaces.specs.changed", { workspace: ws, at: Date.now() });
      } finally {
        this.busy = null;
        this.changedAt = Date.now();
        await this.readBoardCards(cx);
        this.load(cx);
        // A refusal's words belong to the build state as the cards read now (a builder that came on is in it): they
        // go when that changes (refusalFor), not for as long as Specs is open.
        if (this.putBackError[s.id] != null) this.putBackSeen[s.id] = buildSig(this.specBuildCtx(s));
        cx.notify();
      }
    });
  }

  // A refused Put back's words as the strip says them now, or null once the build state they were refused in has changed.
  refusalOf(s, build = null) {
    const words = s?.id ? this.putBackError[s.id] : null;
    return words ? refusalFor(words, this.putBackSeen[s.id], buildSig(build ?? this.specBuildCtx(s))) : null;
  }

  // Open on board (the head's Open ACM-11 · Todo, the Add to board box's Open on board): the board shown with that
  // card scrolled into view and its border lit, no dialog over it (ws-switcher "show/board/<ws>/<card>/reveal").
  openOnBoard(card, cx) {
    const go = revealCommand(this.workspace, card);
    if (!go) return;
    this.viaSwitcher(() => run(go, {}), cx);
    cx?.notify();
  }
  // A card's column as the board heads it: its status as last read from its file (boardCards), else the one given.
  cardColumn(card, status = null, ws = this.workspace) {
    const c = card && ws === this.workspace ? (this.boardCards ?? []).find((x) => x.id === card) : null;
    return boardColumnWords(c?.status ?? status, this.boardColumns(ws));
  }
  // The workspace's board columns (boardplan.js boardOf), or none when its def isn't there: every column Specs names
  // is named by them, as the board heads it (viewfacts boardColumnWords).
  boardColumns(ws = this.workspace) {
    const def = defOf(ws);
    try { return def ? boardOf(def).columns : []; } catch { return []; }
  }

  // Go to the builder: the spec card's agent, shown (the terminals take a screen's place, as Go to does).
  goToBuilder(s, cx) {
    const term = this.specBuildCtx(s)?.builder?.terminal;
    if (!term) { cx.notify(); return; } // it has ended since: the head is drawn again, with Build
    if (this.follow && shared("workspaces.screen")) setShared("workspaces.screen", null);
    run("agent.focus", { terminal: String(term) });
    cx.notify();
  }

  // Open a pull request… for a decision accepted on its own branch: ws-changes' dialog, filled from it.
  openPr(d) {
    const text = this.shows[keyOf(d)]?.text ?? "";
    openOverlay({ mod: "ws-changes", kind: "dialog", width: 640, height: 620, modal: true, props: prProps(d, text, this.workspace) });
  }

  // --- the Specs and Docs tabs ---

  // A tab picked (or asked for by the bell): its rows are read at once. load: false when the caller loads.
  setTab(tab, cx, load = true) {
    if (this.tab === tab) return;
    this.tab = tab;
    this.query.set_value("");
    this.notice = null;
    this.error = null;
    this.armed = null;
    this.listOnly = false;
    this.changedAt = Date.now();
    if (load) this.load(cx);
    cx.notify();
  }

  selectSpec(key, cx) {
    if (this.specSel === key) return;
    this.specSel = key;
    this.specPicked = true;
    this.listOnly = false;
    this.notice = null;
    this.error = null;
    this.changedAt = Date.now();
    const gen = this.gen;
    cx.spawn(async (cx) => { await this.fetchSpecShow(cx, gen); });
    cx.notify();
  }

  selectDoc(key, cx) {
    if (this.docSel === key) return;
    this.docSel = key;
    this.docPicked = true;
    this.listOnly = false;
    this.notice = null;
    this.error = null;
    const gen = this.gen;
    cx.spawn(async (cx) => { await this.fetchDocShows(cx, gen); });
    cx.notify();
  }

  // Is the spec's shaping agent still there? Its terminal among Herdr's (true/false), else what the
  // CLI said, else not known (null).
  // Herdr's look with no terminal at all (herdr-core away or restarting) is not known (null), never "gone": Specs then
  // keeps Send answers for the agent and nothing is called ended (viewfacts agentThereFrom).
  agentThere(s) { return agentThereFrom(s?.agent, terminals()); }

  // A dialogs.js or launch.js function this copy doesn't have yet: said in place.
  missing(what, cx) { this.error = `${what} isn't in this copy of Specs yet.`; cx?.notify(); }

  // A press on one of a spec's buttons (viewfacts specActions' act).
  specPress(b, s, cx) {
    const ws = this.workspace;
    switch (b.act) {
      case "open-file": return this.openFile(s.file, cx);
      case "open-doc": return b.arg ? this.openFile(b.arg, cx) : this.setTab("docs", cx);
      case "open-decision": { this.setTab("decisions", cx); this.picked = true; this.select(b.arg, cx); return; }
      case "ask": return typeof dialogs.openAskSpec === "function" ? dialogs.openAskSpec({ workspace: ws, spec: s }) : this.missing("Ask for changes on a spec", cx);
      case "accept": case "decline": case "cards": case "spec-back": return this.specAct(b.act, s, cx);
      case "withdraw": { const bd = this.specBuildCtx(s); return dialogs.openWithdraw({ workspace: ws, spec: s, building: Boolean(bd?.builder), card: Boolean(bd) }); }
      case "delete": return dialogs.openDelete({ workspace: ws, spec: s });
      case "settle": return this.specAct(b.id, s, cx, ["spec", "settle", s.id, b.arg.decision, b.arg.answer, "--me", ...(s.file ? ["--at", s.file] : [])]);
      case "check-again": return this.checkAgain(b.id, s.id, cx);
      case "go-check": return this.goToCheck(b.arg?.terminal, cx);
      case "hand-checked": return this.specAct(`hand-${b.arg?.n}`, s, cx, handArgs("checked", s, b.arg?.n));
      case "hand-differs": return typeof dialogs.openHandDiffers === "function" ? dialogs.openHandDiffers({ workspace: ws, spec: s, criterion: b.arg }) : this.missing("It doesn't", cx);
      case "recheck": return this.specLaunch("recheck", s, cx);
      case "carry-on": return this.specLaunch("carry-on", s, cx);
      case "go-to": return this.goTo(s, cx);
      case "take-recs": return this.takeRecs(s, cx);
      case "send-answers": return this.sendAnswers(s, cx);
      case "save-answers": return this.sendAnswers(s, cx, { save: true });
      case "change-answers": return this.changeAnswers(s, cx);
      case "keep-answers": return this.keepAnswers(s, cx);
      case "build": return this.buildSpec(s, cx);
      case "start-again": return this.buildSpec(s, cx, true);
      case "put-back": return this.putBack(s, cx);
      case "go-builder": return this.goToBuilder(s, cx);
      case "open-card": return this.openOnBoard(b.arg, cx);
      case "open-pr": {
        const show = this.specShows[specKey(s)] ?? null;
        openOverlay({ mod: "ws-changes", kind: "dialog", width: 640, height: 620, modal: true, props: specPrProps(s, show, ws) });
        return;
      }
      default: return;
    }
  }

  // Check again, for a withdrawn spec's decisions nobody reads the code for any more: one agent for all of them.
  checkAgain(what, id, cx) {
    this.busy = what;
    this.error = null;
    cx.notify();
    const ws = this.workspace, status = this.status;
    cx.spawn(async (cx) => {
      try { await launch.startCheck({ workspace: ws, spec: id, status }); }
      catch (e) { this.error = `Couldn't start the agent: ${message(e)}`; }
      finally { setShared("workspaces.specs.changed", { workspace: ws, at: Date.now() }); this.busy = null; this.changedAt = Date.now(); this.load(cx); cx.notify(); }
    });
  }
  // The agent that reads the code, shown (as Go to the builder).
  goToCheck(term, cx) {
    if (!term) return;
    if (this.follow && shared("workspaces.screen")) setShared("workspaces.screen", null);
    run("agent.focus", { terminal: String(term) });
    cx.notify();
  }
  // The agents reading code for this workspace's decisions, as Herdr sees them now: when one ends or stops, no file changes.
  checksSig() {
    const terms = [...new Set(this.decisions.map((d) => d.settle?.check?.terminal).filter(Boolean))];
    if (!terms.length) return "";
    const live = terminals(), on = agents();
    return terms.map((x) => `${x}:${live.some((y) => y.address === x)}:${on.find((a) => a.address === x)?.status ?? ""}`).join("|");
  }

  // Accept spec, Decline, Add to board: through herdr-ws-spec, then everything read again.
  specAct(what, s, cx, args = null) {
    const a = args ?? specActionArgs(what, s);
    if (!a) return;
    this.busy = what;
    this.error = null;
    cx.notify();
    const ws = this.workspace;
    cx.spawn(async (cx) => {
      try {
        const r = await cli(ws, a);
        if (r.error || r.json?.ok === false) { this.error = specError(r.json, r.error ?? "herdr-ws-spec refused it."); return; }
        this.back[s.id] = backWords(what, r.json);
        // Answered on the decision's own page: said there too.
        if (r.json?.decision) this.back[`decision:${r.json.decision}`] = this.back[s.id];
        if (what === "cards") {
          this.made[s.id] = { ...(r.json ?? {}), at: Date.now() };
          // Said at once, naming the card and its column; a click shows the card on the board, lit.
          const w = madeToast(r.json, this.cardColumn(r.json?.card, r.json?.status, ws));
          const go = revealCommand(ws, r.json?.card);
          if (w) notify({ title: w.title, body: w.body, level: "success", ...(go ? { action: { name: go, args: {} } } : {}) });
        }
        setShared("workspaces.specs.changed", { workspace: ws, at: Date.now() });
      } finally {
        this.busy = null;
        this.changedAt = Date.now();
        this.load(cx);
        cx.notify();
      }
    });
  }

  // Recheck with an agent (state 8) and Carry on with an agent… (an ended shaping agent): the spec
  // preset, started with the "spec" pick (launch.js reads it).
  specLaunch(kind, s, cx) {
    const fn = kind === "recheck" ? launch.startRecheck : launch.startCarryOn;
    if (typeof fn !== "function") return this.missing(kind === "recheck" ? "Recheck with an agent" : "Carry on with an agent…", cx);
    if (this.busy) return;
    this.busy = kind;
    this.error = null;
    cx.notify();
    const ws = this.workspace, status = this.status;
    const g = goneQuotes(this.specShows[specKey(s)] ?? null);
    cx.spawn(async (cx) => {
      try {
        if (kind === "recheck") {
          await fn({ workspace: ws, spec: s, criterion: g[0]?.criterion ?? null, quote: g[0]?.quote ?? null, gone: g.map((x) => ({ criterion: x.criterion, text: x.text, doc: x.doc })), status });
          notify({ title: `Rechecking ${s.title}`, body: `An agent reads ${g[0]?.doc ?? "the document"} again and brings the spec in line. It comes back to Waiting for you.`, level: "success" });
        } else {
          // The questions answered in Specs (their Answer lines): the agent writes them into Clarifications first.
          const answered = answeredNumbers(this.specShows[specKey(s)] ?? null);
          await fn({ workspace: ws, spec: s, status, answered });
          notify({ title: `Carrying on with ${s.title}`, body: answered.length
            ? `An agent writes your ${answered.length === 1 ? "answer" : `${answered.length} answers`} into the spec and asks what's still open in its terminal.`
            : "An agent reads the spec and asks you its open questions in its terminal.", level: "success" });
        }
        setShared("workspaces.specs.changed", { workspace: ws, at: Date.now() });
      } catch (e) {
        this.error = `Couldn't start the agent: ${message(e)}`;
      } finally { this.busy = null; this.changedAt = Date.now(); this.load(cx); cx.notify(); }
    });
  }

  // --- answering a round (state 32, agent there) ---

  // The round as drawn, with this spec's picks (roundView).
  // With the agent ended the round is picked the same (S2): Save answers keeps the picks in the spec.
  roundOf(s, show) { return roundView(show, this.picks[s.id] ?? {}, { there: true, changing: this.isChanging(s, show) }); }
  // Change answers is pressed and still holds: only while the agent is ended (Specs offers it then alone).
  isChanging(s, show) { return Boolean(s?.id && this.changing[s.id]) && agentEnded(s, show, this.agentThere(s)); }

  // Change answers (the agent ended, answers saved): each Answer line becomes its question's pick again, so the rows take
  // presses and a new Save replaces the lines. Cancel: back as saved, the lines untouched.
  changeAnswers(s, cx) {
    const show = this.specShows[specKey(s)] ?? null;
    if (!show) return;
    this.picks[s.id] = changePicks(this.picks[s.id], show);
    this.changing[s.id] = true;
    this.answerError[s.id] = null;
    // The notes' boxes are made in the press, never while drawing.
    for (const q of roundRows(show)) if (q.answer && (q.answer.note || !q.options.length)) this.noteIn(s, { ...q, key: questionKey(q) });
    this.changedAt = Date.now();
    cx.notify();
  }
  keepAnswers(s, cx) {
    const show = this.specShows[specKey(s)] ?? null;
    this.picks[s.id] = unchangedPicks(this.picks[s.id], show);
    this.changing[s.id] = false;
    this.answerError[s.id] = null;
    const answered = new Set(roundRows(show).filter((q) => q.answer).map((q) => `${s.id}|${questionKey(q)}`));
    this.dropNotes(Object.keys(this.noteIns).filter((k) => answered.has(k)), cx);
    this.changedAt = Date.now();
    cx.notify();
  }

  // A press on an option row: picks it; on the row already picked, takes the pick back (the question stays open).
  // Take the recommendations: each recommended option picked, nothing sent.
  // An answered question under Change answers (q.keeps) keeps its pick: its Answer line can't be taken back.
  pick(s, q, letter, cx) { this.picks[s.id] = withPick(this.picks[s.id], q.n, letter, q.key, { keep: Boolean(q.keeps) }); this.answerError[s.id] = null; cx.notify(); }
  takeRecs(s, cx) {
    const show = this.specShows[specKey(s)] ?? null;
    this.picks[s.id] = takeRecommendations(this.picks[s.id], this.roundOf(s, show));
    this.answerError[s.id] = null;
    cx.notify();
  }
  // + Add a note: the question's one-line box (made once, kept with the picks). Made in a press or when a show
  // arrives, never while drawing (InputState can't be made there): render only reads noteIns.
  // Keyed by the question (questionKey), so a number the agent reuses for another question never shows the old text.
  noteIn(s, q) {
    const key = q.key ?? questionKey(q), n = q.n;
    const k = `${s.id}|${key}`;
    if (!this.noteIns[k]) {
      const was = this.picks[s.id]?.[n];
      const st = InputState.new({ value: was?.key === key ? was.note ?? "" : "", placeholder: "Note, or your own answer (optional)" });
      st.on("change", (_e, cx) => {
        const p = this.picks[s.id] ?? {};
        const mine = p[n]?.key === key || !p[n]?.key ? p[n] ?? {} : {};
        this.picks[s.id] = { ...p, [n]: { ...mine, key, note: st.value() } };
        cx.notify();
      });
      st.on("focus", () => { this.noteHas = k; });
      st.on("blur", () => { if (this.noteHas === k) this.noteHas = null; });
      this.noteIns[k] = st;
    }
    return this.noteIns[k];
  }
  openNote(s, q, cx) {
    this.noteIn(s, q);
    const p = this.picks[s.id] ?? {};
    const mine = p[q.n]?.key === q.key || !p[q.n]?.key ? p[q.n] ?? {} : {};
    this.picks[s.id] = { ...p, [q.n]: { ...mine, key: q.key, noteOpen: true } };
    cx.notify();
  }
  // Note boxes that go away (sent, or their question gone or rewritten). The one holding the keyboard gives it back
  // where the gear's panel does (the view's own handle on the screen, the Filter box in a tab), only while it had it.
  dropNotes(keys, cx) {
    let had = false;
    for (const k of keys) { if (this.noteHas === k) { had = true; this.noteHas = null; } delete this.noteIns[k]; }
    if (had && !this.beside) cx?.timer?.after(1, () => { try { if (this.follow) this.handle.focus(); else this.query.focus(); } catch {} });
  }

  // Send answers: spec answer writes the picks under their questions and a pending line in told.jsonl, which the
  // switcher's tick types to the agent once it's free (or, the agent gone, marks ended); then everything read again. A refusal keeps the
  // picks and says herdr-ws-spec's words in the red strip. Guarded (500 ms) like every write.
  // Save answers (save: the agent ended): the same lines with --save, nobody told; Change answers ends with it.
  sendAnswers(s, cx, { save = false } = {}) {
    const show = this.specShows[specKey(s)] ?? null;
    const rv = this.roundOf(s, show);
    const args = save ? saveArgs(s, rv) : answerArgs(s, rv);
    if (!args || this.busy) return;
    this.busy = save ? "save-answers" : "send-answers";
    this.answerError[s.id] = null;
    cx.notify();
    const ws = this.workspace, sent = rv.rows.filter((r) => r.pickable && (r.pick.letter || r.pick.note)).map((r) => ({ n: r.n, key: r.key }));
    cx.spawn(async (cx) => {
      try {
        const r = await cli(ws, args);
        if (r.error || r.json?.ok === false) { this.answerError[s.id] = r.json?.message ?? r.error ?? "it refused them."; return; }
        // The answers are in the spec now: their picks and boxes go (the rows show "A · in the spec").
        const p = { ...(this.picks[s.id] ?? {}) };
        for (const x of sent) delete p[x.n];
        this.dropNotes(sent.map((x) => `${s.id}|${x.key}`), cx);
        this.picks[s.id] = p;
        if (save) this.changing[s.id] = false;
        setShared("workspaces.specs.changed", { workspace: ws, at: Date.now() });
      } finally {
        this.busy = null;
        this.changedAt = Date.now();
        this.load(cx);
        cx.notify();
      }
    });
  }

  // Go to claude (state 32): the shaping agent's terminal, shown (the terminals take the place of a
  // screen shown full size, as the bell does).
  goTo(s, cx) {
    const term = s.agent?.terminal;
    if (!term) return;
    if (this.follow && shared("workspaces.screen")) setShared("workspaces.screen", null);
    run("agent.focus", { terminal: String(term) });
    cx.notify();
  }

  // + New on the Specs tab: Start a spec (dialogs.js, state 9).
  startSpec(cx) {
    if (typeof dialogs.openStartSpec !== "function") return this.missing("Start a spec", cx);
    dialogs.openStartSpec({ workspace: this.workspace, status: this.status });
  }

  // + Add on the Docs tab: Add documents… (dialogs.js: the system's file picker, the files copied into
  // the documents folder, a toast), then the list read again.
  addDocs(cx) {
    if (typeof dialogs.openAddDocs !== "function") return this.missing("Add documents…", cx);
    if (this.busy) return;
    this.busy = "add-docs";
    cx.notify();
    const ws = this.workspace, status = this.status;
    cx.spawn(async (cx) => {
      try { await dialogs.openAddDocs({ workspace: ws, status }); }
      catch (e) { this.error = `Couldn't add the documents: ${message(e)}`; }
      finally { this.busy = null; this.load(cx); cx.notify(); }
    });
  }

  // --- the Maps tab (spec herdr/maps S2): herdr-ws-spec map list, map engine status|install|uninstall, map open ---

  // map engine status and map list: the tab's rows, and whether Archify is there. With Archify there and nothing
  // picked by hand, the first row is picked; without it, nothing is, so the setup screen shows (criterion 6).
  async loadMaps(cx, gen) {
    await this.readEngineNow(cx);
    if (gen !== this.gen) return;
    const r = await cli(this.workspace, ["map", "list"]);
    if (gen !== this.gen) return;
    if (r.json?.on === false) return; // Specs went off meanwhile: the view reads status again and shows the off screen
    if (!Array.isArray(r.json?.maps)) { this.mapError = r.error ?? "herdr-ws-spec gave no answer"; this.maps = []; this.mapList = this.mapList ?? {}; cx.notify(); return; }
    this.mapError = null;
    const sig = (xs) => JSON.stringify(xs.map((x) => [mapKey(x), x.group, x.against ?? false]));
    const before = sig(this.maps);
    this.mapList = r.json;
    this.maps = mapsOf(r.json);
    if (sig(this.maps) !== before) this.changedAt = Date.now();
    const ready = engineState(this.engine).state === "installed";
    if (this.listOnly && this.tab === "maps") this.mapSel = null;
    else if (!this.mapPicked || !this.maps.some((x) => mapKey(x) === this.mapSel)) this.mapSel = ready ? firstMap(this.maps, this.mapPicked ? this.mapSel : null) : null;
    this.noteChange();
    cx.notify();
  }

  // map engine status, awaited (the caller's task); kept in this.engine.
  async readEngineNow(cx) {
    this.engineAt = Date.now();
    const r = await cli(this.workspace, ["map", "engine", "status"]);
    if (r.json && r.json.on !== false) this.engine = r.json;
    cx.notify();
    return this.engine;
  }
  // The same in a task of its own (the gear, the 2 s look while another install runs). then: read the maps again
  // once the install it waited on is over.
  readEngine(cx, { then = false } = {}) {
    if (this.engineLook) return;
    this.engineLook = true;
    const was = Boolean(this.engine?.installing), gen = this.gen;
    cx.spawn(async (cx) => {
      try { await this.readEngineNow(cx); } finally { this.engineLook = false; }
      if (then && was && !this.engine?.installing && gen === this.gen && this.tab === "maps") this.load(cx);
    });
  }

  selectedMap() { return this.maps.find((x) => mapKey(x) === this.mapSel) ?? null; }

  selectMap(key, cx) {
    if (this.mapSel === key) return;
    this.mapSel = key;
    this.mapPicked = true;
    this.listOnly = false;
    this.notice = null;
    this.error = null;
    this.changedAt = Date.now();
    this.noteChange();
    cx.notify();
  }

  // Install Archify (the setup screen, a map's strip, the gear's row): map engine install, then the engine and the
  // maps read again, the first map picked (criterion 6: straight to the list). A press while one runs here or
  // anywhere (installing) does nothing (F7); the CLI's lock leaves a second install to the first one, too.
  installEngine(cx) {
    if (this.busy || !this.status?.on || !featureOn("specs") || this.engine?.installing) return;
    this.busy = "install";
    this.engineErr = null;
    this.error = null;
    cx.notify();
    const ws = this.workspace;
    cx.spawn(async (cx) => {
      try {
        const r = await cli(ws, ["map", "engine", "install"], { timeout: 600000 });
        if (r.json?.on === false) return;
        if (r.json?.ok !== true) this.engineErr = engineError(r);
      } finally {
        this.busy = null;
        if (ws === this.workspace) this.load(cx);
        if (this.gear) this.readEngine(cx);
        cx.notify();
      }
    });
  }

  // Uninstall (the gear's row, asked once in a strip): map engine uninstall, which removes Herdr's own copy alone.
  uninstallEngine(cx) {
    if (this.busy || !this.status?.on) return;
    this.busy = "uninstall";
    this.armed = null;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await cli(this.workspace, ["map", "engine", "uninstall"]);
        if (r.json?.on !== false && r.json?.ok !== true) this.error = `Couldn't uninstall Archify: ${engineError(r)}`;
      } finally {
        this.busy = null;
        this.changedAt = Date.now();
        await this.readEngineNow(cx);
        if (this.tab === "maps") this.load(cx);
        cx.notify();
      }
    });
  }

  // Open in browser and Open plain: map open <id> [--plain] renders (or reuses the page) and opens it. Archify
  // missing: the map's strip offers Install Archify (F5); Archify refusing the map: its words with Open JSON.
  openMap(m, plain, cx) {
    if (this.busy || !m?.id) return;
    const key = mapKey(m), ws = this.workspace;
    this.busy = plain ? "map-plain" : "map-open";
    this.mapMsg[key] = null;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await cli(ws, ["map", "open", m.id, ...(plain ? ["--plain"] : [])], { timeout: 300000 });
        if (ws !== this.workspace || r.json?.on === false) return;
        const a = openAnswer(r);
        if (!a.ok || a.warnings.length) this.mapMsg[key] = a;
        if (a.missing) await this.readEngineNow(cx);
      } finally {
        this.busy = null;
        this.changedAt = Date.now();
        this.noteChange();
        cx.notify();
      }
    });
  }

  // Make a map… and Update map: an agent with the workspace's spec pick, told Archify's folder and where to write
  // (launch.js startMakeMap, startUpdateMap; keep "in": a maps/… branch in a worktree, main untouched).
  mapLaunch(kind, m, cx) {
    const fn = kind === "make" ? launch.startMakeMap : launch.startUpdateMap;
    if (typeof fn !== "function") return this.missing(kind === "make" ? "Make a map" : "Update map", cx);
    if (this.busy || !this.status?.on) return;
    const archify = engineState(this.engine).state === "installed" ? this.engine.path : null;
    if (!archify) return;
    this.busy = kind === "make" ? "make-map" : "update-map";
    this.error = null;
    cx.notify();
    const ws = this.workspace, status = this.status, name = this.liveDef()?.name ?? ws;
    cx.spawn(async (cx) => {
      try {
        const r = kind === "make"
          ? await fn({ workspace: ws, archify, mapsDir: this.mapList?.mapsDir ?? null, maps: this.maps.filter((x) => x.group !== "unreadable"), status })
          : await fn({ workspace: ws, archify, map: m, status });
        notify(kind === "make"
          ? { title: `Making a map of ${name}`, body: r?.trees?.length ? `An agent maps the code on ${r.trees.map((x) => x.branch).filter((b, i, a) => a.indexOf(b) === i).join(", ")}, in a worktree per repo. The maps list here once they're merged.` : "An agent reads the code and writes the map; it lists here once it's written.", level: "success" }
          : { title: `Updating ${m.title}`, body: r?.branch ? `An agent brings the map up to date on ${r.branch}, in a worktree; main's checkout doesn't change.` : "An agent brings the map up to date in place.", level: "success" });
      } catch (e) {
        this.error = `Couldn't start the agent: ${message(e)}`;
      } finally { this.busy = null; this.changedAt = Date.now(); cx.notify(); }
    });
  }

  // A component's decision opens in Decisions; a spec touching it, in Specs.
  openMapDecision(id, cx) { this.setTab("decisions", cx); this.picked = true; this.select(id, cx); }
  openMapSpec(id, cx) { this.setTab("specs", cx, false); this.specSel = String(id); this.specPicked = true; this.load(cx); }

  // A spec's Visual changes (herdr/maps S3). Open in browser on one of its diagrams: map open --spec <id> <file>
  // renders it (when its page is missing or older than the JSON) and opens it. Archify missing: the section offers
  // Open Maps (F5); Archify refusing it: its words with Open JSON, the last page kept (F6).
  openDiagram(s, d, cx) {
    if (this.busy || !s?.id) return;
    const k = `${specKey(s)}|${d.key}`, ws = this.workspace;
    this.busy = `diagram:${d.key}`;
    this.diagramMsg[k] = null;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await cli(ws, ["map", "open", "--spec", s.id, d.name], { timeout: 300000 });
        if (ws !== this.workspace || r.json?.on === false) return;
        const a = openAnswer(r);
        if (!a.ok || a.warnings.length) this.diagramMsg[k] = a;
        if (a.missing) await this.readEngineNow(cx);
      } finally {
        this.busy = null;
        this.changedAt = Date.now();
        this.noteChange();
        cx.notify();
      }
    });
  }

  // Visualize changes… (no diagram yet) and Refresh visual diff: an agent with the workspace's spec pick draws the
  // spec's change-marked diagrams beside its spec.md, told Archify's folder and the baseline maps (launch.js
  // startVisualize: a merged repo spec on a new spec/<slug>-visual branch in a worktree, main untouched).
  visualLaunch(s, refresh, cx) {
    const fn = launch.startVisualize;
    if (typeof fn !== "function") return this.missing(refresh ? "Refresh visual diff" : "Visualize changes", cx);
    if (this.busy || !this.status?.on) return;
    const archify = engineState(this.engine).state === "installed" ? this.engine.path : null;
    if (!archify) return;
    this.busy = refresh ? "visual-refresh" : "visual-make";
    this.error = null;
    cx.notify();
    const ws = this.workspace, status = this.status;
    cx.spawn(async (cx) => {
      try {
        // The baseline maps, for their component ids: the Maps tab's list, else read now.
        let list = this.mapList?.maps ? this.mapList : null;
        if (!list) { const r = await cli(ws, ["map", "list"]); list = Array.isArray(r.json?.maps) ? r.json : null; }
        const maps = list ? mapsOf(list).filter((x) => x.group !== "unreadable") : [];
        const r = await fn({ workspace: ws, archify, spec: s, maps, refresh, status });
        const what = refresh ? "brings its diagrams up to date" : "draws what it changes";
        notify({ title: refresh ? `Refreshing ${s.title}'s diagrams` : `Visualizing ${s.title}`, level: "success",
          body: r?.branch ? `An agent ${what} on ${r.branch}, in a worktree; main's checkout doesn't change. They list under Visual changes as they're written.` : `An agent ${what} beside its spec.md; they list under Visual changes as they're written.` });
      } catch (e) {
        this.error = `Couldn't start the agent: ${message(e)}`;
      } finally { this.busy = null; this.changedAt = Date.now(); cx.notify(); }
    });
  }

  // --- Listen ---

  // The spec whose page is shown and has a Listen line, or null.
  listenSpec() {
    if (this.beside || !this.showing || this.tab !== "specs" || this.gear || !this.status?.on || !featureOn("specs")) return null;
    if (!listenOn(shared("workspaces.settings"), window()?.platform)) return null;
    const s = this.selectedSpec();
    return s && listenShows(s) ? s : null;
  }

  // Runs what's due, one command at a time: a pressed start or stop, else show when a spec has just been shown or says
  // something else than it did, and every 2 s the window is seen while its episode is being made.
  listenLook(cx) {
    const s = this.listenSpec(), key = s ? specKey(s) : null, show = key ? this.specShows[key] : null;
    const said = show ? { title: show.title, text: show.text } : null;
    if (key !== this.listenShown) { this.listenShown = key; this.listenDue = Boolean(key); this.listenSaid = said; cx.notify(); }
    else if (said) {
      // A spec that changed while its page is open may have made its episode an old one.
      if (this.listenSaid && (said.title !== this.listenSaid.title || said.text !== this.listenSaid.text)) this.listenDue = true;
      this.listenSaid = said;
    }
    if (this.listening) return;
    const want = this.listenWant;
    if (want) { this.listenWant = null; this.askListen(want.verb, want, cx); return; }
    if (!key || window()?.visible === false) return;
    if (this.listenDue || (listenBusy(this.episodes[key]) && Date.now() - this.listenAt >= LISTEN_EVERY)) this.askListen("show", { key, id: s.id, ws: this.workspace }, cx);
  }

  askListen(verb, { key, id, ws }, cx) {
    const gen = this.gen;
    this.listening = { verb, key };
    this.listenDue = false;
    this.listenAt = Date.now();
    cx.spawn(async (cx) => {
      const r = await exec(listenBin(), listenArgs(verb, id, ws), { timeout: 60000 }).catch((e) => ({ code: 1, stdout: "", stderr: message(e) }));
      this.listening = null;
      const now = this.listenSpec();
      // An answer for a spec no longer shown is dropped: it's asked again when that one is.
      if (gen === this.gen && now && specKey(now) === key) {
        const { answer, error } = listenRead(r);
        if (answer) { this.episodes[key] = answer; this.noteChange(); if (answer.state === "ready") await this.readSound(cx); }
        // A read that failed keeps the last answer. A refused start or stop says why, then the line is read again.
        else if (verb !== "show") { this.error = error; this.listenDue = true; }
        cx.notify();
      }
      this.listenLook(cx);
    });
  }

  // A start or a stop for this spec is running, or waits for the command that is.
  pending(verb, key) { return (this.listenWant?.verb === verb && this.listenWant.key === key) || (this.listening?.verb === verb && this.listening.key === key); }

  listenPress(verb, s, cx) {
    if (this.pending(verb, specKey(s))) return;
    this.listenWant = { verb, key: specKey(s), id: s.id, ws: this.workspace };
    this.listenLook(cx);
    cx.notify();
  }

  // The player's files, while a ready episode is shown: drawn again when a second shown or a state changed. A press's
  // command reads them itself once it's done (after).
  async readSound(cx, after = false) {
    const s = this.listenSpec(), key = s ? specKey(s) : null, a = this.episodes[key];
    if (a?.state !== "ready" || window()?.visible === false || (this.orders.running && !after)) return;
    const ws = this.workspace, json = (file) => fsp.readFile(`${home()}/${file}`, "utf8").then(parsed, () => null);
    const sound = stateFrom(await json(PLAYER_FILE));
    const mine = soundIsOf(sound, ws, s.id, a, Date.now());
    const place = mine ? null : await json(placeFile(ws, s.id));
    const rate = mine ? sound.rate : rateOf((await json(SPEED_FILE))?.rate);
    if (ws !== this.workspace || (this.orders.running && !after)) return;
    this.sound = sound;
    this.lefts[key] = place;
    this.rate = rate;
    const v = this.soundNow(a, s, key);
    // Try again arrives, or goes: like any button that just came, it takes no press at once.
    if ((v.error ?? null) !== this.soundError) { this.soundError = v.error ?? null; this.noteChange(); }
    const seen = `${key}|${v.current}|${v.playing}|${Math.floor(v.at)}|${v.rate}|${v.error ?? ""}`;
    if (seen === this.soundSeen) return;
    this.soundSeen = seen;
    cx.notify();
  }

  // What the line shows of a ready episode's sound: what a press will make so, else what's read.
  soundNow(a, s, key) {
    const w = this.will, now = Date.now();
    if (w?.key === key) return { current: true, playing: w.playing, at: w.playing ? movedTo(w, now) : w.at, rate: w.rate };
    const place = placeAt(this.lefts[key], a.made_at);
    return soundOf({ sound: this.sound, ws: this.workspace, id: s.id, a, place, rate: this.rate }, now);
  }

  // A press on the player: drawn at once as it will be, then the command, one at a time in the pressed order.
  order(args, key, a, v, cx) {
    this.will = { key, playing: v.playing, at: v.at, rate: v.rate, wrote: Date.now(), seconds: a.seconds };
    this.orders.push(args);
    cx.notify();
    if (this.orders.running) return;
    this.orders.running = true;
    const gen = this.gen;
    cx.spawn(async (cx) => {
      do {
        while (this.orders.length) {
          const r = await exec(listenBin(), this.orders.shift(), { timeout: 60000 }).catch((e) => ({ code: 1, stdout: "", stderr: message(e) }));
          const j = parsed(r.stdout);
          if (j?.ok === true) continue;
          // Refused: its words, and the line is asked again (a file that's gone says so there). Not in another workspace.
          if (gen !== this.gen) continue;
          this.error = `Couldn't play the episode: ${j?.error || String(r.stderr ?? "").trim().split("\n").pop() || `herdr-ws-listen gave no answer (exit ${r.code ?? 1})`}`;
          this.orders.length = 0;
          this.listenDue = true;
        }
        await this.readSound(cx, true);
      } while (this.orders.length);
      this.orders.running = false;
      this.will = null;
      cx.notify();
      this.listenLook(cx);
    });
  }

  // Play or Pause, from the line. A second press within half a second is the same one.
  listenToggle(s, a, cx) {
    if (tooSoon(this.toggleAt)) return;
    this.toggleAt = Date.now();
    const key = specKey(s), v = this.soundNow(a, s, key);
    if (v.playing) this.order(["pause", "--json"], key, a, { ...v, playing: false }, cx);
    else this.order(listenArgs("play", s.id, this.workspace), key, a, { ...v, playing: true, at: v.at >= a.seconds - 0.5 ? 0 : v.at }, cx);
  }

  // A jump to a second of the episode (to), or by some from where it is (by).
  listenJump(s, a, { to = null, by = 0 }, cx) {
    const key = specKey(s), v = this.soundNow(a, s, key);
    const at = Math.round(jumpTo(to ?? v.at + by, a.seconds) * 10) / 10;
    const [verb, id, ...rest] = listenArgs("seek", s.id, this.workspace);
    this.order([verb, id, String(at), ...rest], key, a, { ...v, at }, cx);
  }

  listenSpeed(s, a, cx) {
    const key = specKey(s), v = this.soundNow(a, s, key), rate = nextRate(v.rate);
    this.order(["speed", String(rate), "--json"], key, a, { ...v, rate }, cx);
  }

  // The player in the line: play or pause, 15 seconds back and forward, the bar, the time and the speed.
  playerParts(t, s, key, a, v, note) {
    // A button that has just arrived takes no press.
    const press = (fn) => (cx) => { if (!tooSoon(this.changedAt)) fn(cx); };
    const icon = (id, file, tip, fn) => div().id(`specs-listen-${id}-${key}`).w(27).h(27).flex_none().flex().items_center().justify_center().rounded(7).cursor_pointer()
      .hover((x) => x.bg(t.hover)).tooltip(tip).on_click((_e, cx) => press(fn)(cx)).child(svg(`mods/ws-specs/${file}.svg`).size(16).text_color(t.muted));
    const share = Math.min(100, Math.max(0, (v.at / a.seconds) * 100));
    return [
      this.playButton(t, s, key, a, v),
      icon("back", "back-15", "15 seconds back", (cx) => this.listenJump(s, a, { by: -15 }, cx)),
      icon("forward", "forward-15", "15 seconds forward", (cx) => this.listenJump(s, a, { by: 15 }, cx)),
      // Where the press landed on the bar: its place in the element over the element's width, both in the same pixels.
      div().id(`specs-listen-bar-${key}`).flex_1().min_w(40).h(27).flex().items_center().cursor_pointer()
        .on_mouse_down("left", (e, cx) => press(() => {
          const x = e?.local_position?.x ?? e?.position?.x - e?.bounds?.x, w = e?.bounds?.width;
          if (Number.isFinite(x) && w > 0) this.listenJump(s, a, { to: (x / w) * a.seconds }, cx);
        })(cx))
        .child(div().w("100%").h(4).rounded(2).overflow_hidden().bg(t.input).child(div().h(4).bg(t.accent).w(`${share}%`))),
      h_flex().id(`specs-listen-time-${key}`).flex_none().min_w(76).justify_end().gap(4).text_size(12.5)
        .when(Boolean(note), (el) => el.tooltip(note))
        .child(div().child(stamp(v.at))).child(div().text_color(t.muted).child(`of ${length(a.seconds)}`)),
      div().id(`specs-listen-speed-${key}`).w(38).h(27).flex_none().flex().items_center().justify_center().rounded(6).text_size(12.5).text_color(t.muted).cursor_pointer()
        .hover((x) => x.bg(t.hover).text_color(t.foreground)).tooltip("Speed").on_click((_e, cx) => press((c) => this.listenSpeed(s, a, c))(cx)).child(`${v.rate}×`),
    ];
  }

  // One width for both words.
  playButton(t, s, key, a, v) {
    return this.button(t, `specs-listen-play-${key}`, v.playing ? "Pause" : "Play", (cx) => { if (!tooSoon(this.changedAt)) this.listenToggle(s, a, cx); },
      { icon: `mods/ws-specs/${v.playing ? "pause" : "play"}.svg`, widths: ["Play", "Pause"] });
  }

  listenScript(key, cx) {
    if (!this.listenOpen.delete(key)) this.listenOpen.add(key);
    this.noteChange();
    cx.notify();
  }

  listenSig(key) {
    const a = this.listenShown === key ? this.episodes[key] : null;
    return a ? `${listenBusy(a) ? "made" : a.state},${this.listenOpen.has(key)},${this.soundError ?? ""},${a.old ?? ""},${a.remake?.state ?? ""},${a.stopped ?? ""}` : "";
  }

  // The line under the head, and the script under it while it's open. Nothing until the command has answered once.
  listenRows(t, s, key) {
    const shown = this.listenSpec(), a = this.episodes[key];
    if (!a || !shown || specKey(shown) !== key) return [];
    let line = listenLine(a);
    const sound = line.play ? this.soundNow(a, s, key) : null;
    // The player couldn't play the file: said as a file that's gone is, with a way to make a new one.
    if (sound?.error) line = listenLine({ state: "failed", why: sound.error, todo: "Try again to make a new one.", script: a.script });
    const player = Boolean(sound) && !sound.error && hasPlayer(sound);
    const B = (id, text, fn, o) => this.button(t, `specs-listen-${id}-${key}`, text, this.guarded(fn), o);
    // A button that starts it: … while its command is on the way, as the head's do.
    const starting = this.pending("start", key);
    const start = (id, text, o = {}) => B(id, starting ? `${text}…` : text, (cx) => this.listenPress("start", s, cx), { ...o, act: true, widths: [text, `${text}…`] });
    // Pressed, Stop says so at once: the line has no button until it's over.
    if (line.stop && this.pending("stop", key)) line = { text: "Stopping…" };
    const stop = () => B("stop", "Stop", (cx) => this.listenPress("stop", s, cx), { quiet: true });
    const open = this.listenOpen.has(key) && line.script;
    const script = () => B("script", open ? "Hide script" : "Read script", (cx) => this.listenScript(key, cx), { quiet: true, widths: ["Read script", "Hide script"] });
    const words = () => div().flex_1().min_w(0).text_size(12.5).line_height("14px");
    // What didn't work out: a title in the warning colour, and under it what to do.
    const why = (x) => v_flex().id(`specs-listen-why-${key}`).flex_1().min_w(0).gap(1).when(Boolean(x.tip), (el) => el.tooltip(x.tip))
      .child(div().text_size(12.5).line_height("17px").font_medium().text_color(t.working).child(x.title))
      .when(Boolean(x.under), (el) => el.child(div().text_size(12).line_height("16px").text_color(t.muted).child(x.under)));
    const muted = (text) => div().text_size(12).line_height("16px").text_color(t.muted).child(text);
    // Where the script of a new one goes, in the voice maker's own words, is beside the button that sends it.
    const again = () => start("again", "Make a new one");
    const out = [], under = [];
    if (line.listen) out.push(start("start", "Listen", { icon: "mods/ws-specs/listen.svg" }), words().text_color(t.muted).child(line.text));
    else if (line.step) out.push(
      h_flex().w(58).gap(3).flex_none().children([1, 2, 3].map((n) => {
        const bar = div().flex_1().h(4).rounded(2).bg(n < line.step ? t.muted : n === line.step ? t.accent : t.input);
        return n === line.step ? bar.loop("opacity", { from: 0.4, to: 1, period: 1500 }) : bar;
      })),
      h_flex().flex_1().min_w(0).gap(5).text_size(12.5).child(div().min_w(0).truncate().child(line.text)).child(div().flex_none().text_color(t.muted).child(line.of)),
      stop());
    else if (line.play) {
      if (player) out.push(...this.playerParts(t, s, key, a, sound, line.note), ...(line.script ? [script()] : []));
      else out.push(
        this.playButton(t, s, key, a, sound),
        v_flex().flex_1().min_w(0).gap(1)
          .child(h_flex().min_w(0).gap(5).text_size(12.5)
            .when(Boolean(line.length), (el) => el.child(div().flex_none().font_medium().child(line.length)))
            .when(Boolean(line.made), (el) => el.child(div().min_w(0).truncate().text_color(line.old ? t.working : t.muted).child(line.length ? `· ${line.made}` : line.made)))
            .when(Boolean(line.note), (el) => el.child(div().id(`specs-listen-note-${key}`).flex_1().min_w(0).truncate().text_color(t.working).tooltip(line.note).child(`· ${line.note}`))))
          .when(Boolean(line.old && !line.remake && line.about), (el) => el.child(muted(line.about))),
        ...(line.script ? [script()] : []), ...(line.old && !line.remake ? [again()] : []));
      // The player stays as it is, and what's wrong with a new one, or with this one's age, has a line of its own.
      if (line.remake) under.push(why(line.remake), start("again", line.remake.again));
      else if (line.old && player) under.push(
        v_flex().flex_1().min_w(0).gap(1)
          .child(div().text_size(12.5).line_height("17px").text_color(t.working).child(`${OLD[0].toUpperCase()}${OLD.slice(1)}`))
          .when(Boolean(line.about), (el) => el.child(muted(line.about))),
        again());
    } else if (line.title) out.push(why(line), ...(line.script ? [script()] : []), start("again", line.again));
    else out.push(words().text_color(t.muted).child(line.text), ...(line.stop ? [stop()] : []));
    // Unpinned, nothing draws a line between the head and this one.
    const top = !this.roomToPin();
    const row = (id, children) => h_flex().id(id).flex_none().min_h(43).py(7).items_center().border_color(t.border).when(this.dw > 0, (el) => el.w(this.dw)).children(children);
    const extra = under.length || line.after;
    const rows = [row(`specs-listen-${key}`, out).gap(player ? 8 : 10).when(!extra, (el) => el.border_b(1)).when(top, (el) => el.mt(14).border_t(1))];
    if (under.length) rows.push(row(`specs-listen-under-${key}`, under).gap(10).when(!line.after, (el) => el.border_b(1)));
    if (line.after) rows.push(div().id(`specs-listen-after-${key}`).flex_none().pb(8).border_b(1).border_color(t.border).when(this.dw > 0, (el) => el.w(this.dw)).child(muted(line.after)));
    if (open) rows.push(v_flex().flex_none().pt(12).pb(3).border_b(1).border_color(t.border).when(this.dw > 0, (el) => el.w(this.dw))
      .children(turnsOf(a).map((turn) => h_flex().flex_none().gap(12).pb(9).items_start()
        .child(div().w(62).flex_none().text_size(12).line_height("19px").text_color(t.dim).child(String(turn.who ?? "")))
        .child(div().flex_1().min_w(0).max_w(560).text_size(13).line_height("19px").child(turn.text)))));
    return rows;
  }

  // --- drawing ---

  render(cx) {
    if (this.dialog) return renderDialog(this, props(), cx);
    const t = theme();
    const shell = v_flex().id("specs").size_full().min_h(0).bg(t.canvas).text_size(13).text_color(t.foreground)
      .on_size_change((size, cx) => {
        const z = Number(settings().zoom) > 0 ? Number(settings().zoom) : 1, w = size.width / z, h = size.height / z;
        if (w !== this.width || h !== this.height) { this.width = w; this.height = h; cx.notify(); }
      })
      .when(this.follow, (el) => el.track_focus(this.handle));
    // Esc puts back what the gear's panel covered (see the main return below).
    const esc = (e, cx) => {
      if (this.armed) { this.disarm(cx); if (e.key === "escape") cx.stop_propagation(); return; }
      if (e.key === "escape" && this.gear) { this.closeGear(cx); cx.stop_propagation(); }
    };
    if (this.beside) {
      const bdef = this.liveDef();
      if (!this.gear) return shell.child(this.besidePane(t));
      return shell.on_key_down(esc).child(this.status?.on && bdef ? this.gearPane(t, bdef, true)
        : v_flex().size_full().px(22).py(18).gap(10).track_focus(this.gearHandle)
          .child(div().id("specs-gear-back").flex_none().text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
            .on_click((_e, cx) => this.closeGear(cx)).child("← Back to the list"))
          .child(this.quiet(t, this.loadError ? `Specs can't be read: herdr-ws-spec answered: ${this.loadError}` : this.status && !this.status.on ? "Specs is off for this workspace." : "Reading…")));
    }
    if (this.follow && (shared("workspaces.active") ?? null) !== this.workspace) return shell;
    const def = this.liveDef();
    if (!def) return shell.items_center().justify_center().text_color(t.dim)
      .child(this.workspace ? "This workspace is gone." : "Specs belong to a workspace: choose one in the switcher to see its decisions.");
    if (!featureOn("specs")) return shell.items_center().justify_center().text_color(t.dim).child("Specs is off: it's experimental. Turn it on in Settings > Experimental.");
    const st = this.status;
    // herdr-ws-spec can't be read (no Node, a timeout): say so, with Try again; never the off screen.
    // Whatever the last status said: an off screen mustn't stay up as if it had just been read.
    if (this.loadError) return shell.items_center().justify_center().gap(10).px(24)
      .child(div().text_size(14).font_medium().child("Specs can't be read"))
      .child(div().max_w(560).text_center().text_size(12.5).text_color(t.muted).child(/too many open files/i.test(this.loadError) ? "Herdr has too many files open just now to start herdr-ws-spec. Try again in a moment."
        : `herdr-ws-spec answered: ${this.loadError}. It needs Node 20 or newer on the PATH.`))
      .child(this.button(t, "specs-retry", "Try again", (cx) => { this.loadError = null; this.offCount = null; this.load(cx, { scan: true }); cx.notify(); }));
    if (!st) return shell.items_center().justify_center().text_color(t.dim).child("Reading…");
    if (!st.on) return shell.child(this.offScreen(t, def)).child(this.statusBar(t));
    const narrow = this.width > 0 && this.width < NARROW;
    // Narrow, the gear's panel takes the list's place (Back to the list closes it).
    const gearNarrow = narrow && this.gear;
    return shell
      // A drop asked once goes on any other click or key (the pair's own presses stop here).
      .on_mouse_down("left", (_e, cx) => this.disarm(cx))
      // Esc puts back what the gear's panel covered: from the panel, or from the search box once it's
      // empty (with text in it, its own Esc clears the text first and stops there).
      .on_key_down(esc)
      .child(h_flex().flex_1().min_h(0).items_stretch()
        .when(!gearNarrow && (!narrow || !this.tabSel()), (el) => el.child(this.listPane(t, narrow)))
        .when(gearNarrow || !narrow || Boolean(this.tabSel()), (el) => el.child(this.detailPane(t, def, narrow))))
      .child(this.statusBar(t));
  }

  // The shown tab's selected key (narrow shows the list while it's null).
  tabSel() { return this.tab === "specs" ? this.specSel : this.tab === "docs" ? this.docSel : this.tab === "maps" ? this.mapSel : this.sel; }

  statusBar(t) {
    return h_flex().h(26).flex_none().px(12).gap(8).items_center().border_t(1).border_color(t.border).bg(t.chrome).text_size(11.5).text_color(t.dim)
      .child(div().flex_1().min_w(0).truncate().child(statusLine(this.status, this.decisions, this.specs.filter((x) => x.group !== "unreadable").length)))
      .when(Boolean(this.scanning), (el) => el.child(div().flex_none().child("Looking at the worktrees…")));
  }

  // A button: plain (bordered), quiet (no border), solid (the one filled), danger tone.
  // act: it changes something (a write, a dialog or an agent that would): off, with why, while
  // workspace.jsonc doesn't parse, as every write is refused then (the view stays on with what it last read).
  // dot: a status (working, blocked, done, idle) drawn as the 7px dot an agent's row has, before the text.
  // widths: every label it can show, laid out unseen so it keeps the widest (a label that changes never moves its neighbour).
  button(t, id, text, action, { solid = false, quiet = false, tip = null, off = false, tone = null, act = false, dot = null, widths = null, icon = null } = {}) {
    if (act && this.frozen()) { off = true; tip = "Fix workspace.jsonc first: it has a mistake"; }
    const el = h_flex().id(id).h(28).px(11).gap(6).flex_none().items_center().rounded(7).text_size(12)
      .when(!off, (el) => el.cursor_pointer())
      .when(solid, (el) => el.bg(t.solid).text_color(t.solid_foreground).font_medium().when(!off, (x) => x.hover((s) => s.opacity(0.88))))
      .when(!solid && !quiet, (el) => el.border_1().border_color(t.input).text_color(tone ? t[tone] : t.foreground).when(!off, (x) => x.hover((s) => s.bg(t.hover))))
      .when(quiet, (el) => el.text_color(t.muted).when(!off, (x) => x.hover((s) => s.bg(t.hover).text_color(t.foreground))))
      .when(off, (el) => el.opacity(0.5))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => { if (!off) action(cx); })
      .when(Boolean(dot), (el) => el.child(div().size(7).flex_none().rounded_full().bg(t[dot] ?? t.unknown ?? t.dim)))
      .when(Boolean(icon), (el) => el.child(svg(icon).size(12).flex_none().text_color(t.foreground)))
      .when(!widths?.length, (el) => el.child(text))
      .when(Boolean(widths?.length), (el) => el.justify_center().child(v_flex().items_center().child(div().child(text))
        .children(widths.filter((w) => w !== text).map((w) => div().h(0).overflow_hidden().invisible().child(w)))));
    const widest = [text, ...(widths ?? [])].reduce((a, w) => Math.max(a, String(w).length), 0);
    el.estW = 24 + Math.ceil(widest * 7) + (dot ? 13 : 0) + (icon ? 18 : 0); // its rough width, for strip() and head()
    return el;
  }

  // Under a list that isn't drawn whole: "180 more · Show 20 more" (accent link; with a filter typed "narrow the search").
  // page: keeps what was pressed. pad: the line has the list rows' side padding.
  moreRow(id, w, searching, t, page, pad = false) {
    const m = moreLine(w, searching);
    if (!m) return null;
    return h_flex().flex_none().gap(4).items_center().when(pad, (el) => el.px(8)).py(4).text_size(12).text_color(t.dim).child(`${m.count} ·`)
      .child(m.action ? div().id(id).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8))
        .on_click((_e, cx) => { page(pressMore(w)); cx.notify(); }).child(m.action) : div().child(m.note));
  }
  // Above a list whose first rows gave way: "Show 20 earlier".
  earlierRow(id, w, t, page, pad = false) {
    const text = earlierLine(w);
    if (!text) return null;
    return h_flex().flex_none().items_center().when(pad, (el) => el.px(8)).py(4).text_size(12)
      .child(div().id(id).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8))
        .on_click((_e, cx) => { page(pressEarlier(w)); cx.notify(); }).child(text));
  }

  // A decision's reviews (the latest answer for each pull request or branch first, then the earlier ones) and the
  // branches nobody reviewed yet, as its detail draws them.
  decisionLists(d) {
    const s = this.shows[keyOf(d)] ?? null;
    const reviews = byLatest(s?.reviews);
    const { latest, earlier } = latestReviews(reviews);
    const nr = [...(s?.notReviewed ?? []), ...(this.scanned ?? []).filter((x) => x.id === d.id)];
    const seen = new Set();
    const notReviewed = nr.filter((x) => { const k = `${x.branch}|${x.worktree}`; if (seen.has(k)) return false; seen.add(k); return true; });
    return { reviews, earlier, ordered: [...latest, ...reviews.filter((r) => earlier.has(r))], notReviewed };
  }

  // What the selected item's own lists that grow draw (speclistfacts.js detailDraw): a decision's reviews and unreviewed
  // branches, a map's components. Their rows come out of the tab's ceiling; the list pane takes the rest.
  detailDrawn() {
    let lists = [], at = null;
    if (this.tab === "decisions") {
      const d = this.decisions.find((x) => keyOf(x) === this.sel);
      if (d && d.group !== "unreadable") { const l = this.decisionLists(d); lists = [{ key: "reviews", total: l.ordered.length }, { key: "notReviewed", total: l.notReviewed.length }]; at = `d:${this.sel}`; }
    } else if (this.tab === "maps") {
      const m = this.selectedMap();
      if (m && m.group !== "unreadable") { lists = [{ key: "components", total: componentRows(m).length }, { key: "drills", total: drillRows(m).length }]; at = `m:${this.mapSel}`; }
    }
    const p = this.detailPaged;
    return detailDraw(lists, { paged: p && at && p.at === at ? p : null });
  }
  // Keeps what was pressed under or over one of the selected item's lists.
  detailPage(p) { this.detailPaged = { ...p, at: this.tab === "maps" ? `m:${this.mapSel}` : `d:${this.sel}` }; }

  // The list: Filter and + New (per tab), the tabs, the groups.
  listPane(t, narrow) {
    const alert = shared("workspaces.specs.alert")?.[this.workspace] ?? null;
    const q = this.query.value();
    const rows = [];
    const groupHead = (g) => h_flex().h(30).flex_none().px(8).pt(8).items_center().text_size(11.5).text_color(t.dim)
      .child(div().flex_1().child(g.title)).child(div().flex_none().child(String(g.total)));
    // Under a cut group: "180 more · Show 20 more" (link in accent), or with a filter typed "180 more · narrow the search".
    // At the top of a group slid past its first rows: "Show 20 earlier" (longlistfacts.js).
    const page = (p) => { (this.paged ??= {})[this.tab] = p; };
    const more = (g) => this.moreRow(`specs-more-${this.tab}-${g.key}`, g.w, g.searching, t, page, true);
    const earlier = (g) => this.earlierRow(`specs-earlier-${this.tab}-${g.key}`, g.w, t, page, true);
    // Each tab's groups cut to what one render draws (speclistfacts.js), less the room the selected item's own long lists
    // take; the selected row is always drawn.
    const ceiling = SPECS_CEILING - this.detailDrawn().room;
    const cut = (groups, sel, keyOf) => specsDraw(groups, { paged: this.paged?.[this.tab] ?? null, q, ceiling, sel, keyOf });
    let empty = null;
    if (this.tab === "specs") {
      const ctx = this.specRowCtx();
      const groups = cut(specGroupsOf(this.specs, { q, ctx }), this.specSel, specKey);
      for (const g of groups) {
        rows.push(groupHead(g), earlier(g));
        for (const x of g.rows) { const k = specKey(x); rows.push(this.rowEl(t, `specs-srow-${k}`, x.title || k, specRow(x, ctx), k === this.specSel, (cx) => this.selectSpec(k, cx))); }
        rows.push(more(g));
      }
      if (!groups.length) empty = this.specError ? `Specs can't be read: ${this.specError}` : q.trim() ? "No specs like that." : "No specs yet";
    } else if (this.tab === "docs") {
      const groups = cut(docGroupsOf(this.docs ?? [], { q }), this.docSel, docKey);
      for (const g of groups) {
        rows.push(groupHead(g), earlier(g));
        for (const x of g.rows) { const k = docKey(x); rows.push(this.rowEl(t, `specs-drow-${k}`, x.name, docRow(x), k === this.docSel, (cx) => this.selectDoc(k, cx))); }
        rows.push(more(g));
      }
      if (!groups.length) empty = this.docError ? `The documents can't be read: ${this.docError}` : this.docs === null ? "Reading…" : q.trim() ? "No documents like that." : "No documents yet";
    } else if (this.tab === "maps") {
      const groups = cut(mapGroupsOf(this.maps, { q }), this.mapSel, mapKey);
      for (const g of groups) {
        rows.push(groupHead(g), earlier(g));
        for (const x of g.rows) { const k = mapKey(x); rows.push(this.rowEl(t, `specs-mrow-${k}`, x.title || k, mapRow(x), k === this.mapSel, (cx) => this.selectMap(k, cx))); }
        rows.push(more(g));
      }
      if (!groups.length) empty = this.mapError ? `Maps can't be read: ${this.mapError}` : this.mapList === null ? "Reading…" : q.trim() ? "No maps like that." : "No maps yet";
    } else {
      const ctx = this.rowCtx();
      const groups = cut(groupsOf(this.decisions, { q, ctx }), this.sel, keyOf);
      for (const g of groups) {
        rows.push(groupHead(g), earlier(g));
        for (const d of g.rows) rows.push(this.row(t, d, ctx));
        rows.push(more(g));
      }
      if (!groups.length) empty = q.trim() ? "No decisions like that." : "No decisions yet";
    }
    if (empty) rows.push(div().px(8).py(10).text_size(12).text_color(t.dim).child(empty));
    const search = h_flex().id("specs-filter").flex_1().min_w(0).h(28).px(9).gap(7).items_center().rounded(7).border_1().border_color(t.input).bg(t.background)
      .on_key_down((e, cx) => { if (e.key === "escape" && this.query.value()) { this.query.set_value(""); cx.stop_propagation(); cx.notify(); } })
      .child(svg("mods/workspace-chrome/search.svg").size(12).flex_none().text_color(t.dim))
      .child(Input.new(this.query).flex_1().min_w(0).text_size(12).text_color(t.foreground));
    // + New is the tab's own: Record a decision, Start a spec, Add documents (copies files in).
    // Maps' + New is Make a map…, once Archify is there to check the map with.
    const mapsReady = engineState(this.engine).state === "installed";
    const add = this.tab === "maps"
      ? this.button(t, "specs-new", this.busy === "make-map" ? "+ New…" : "+ New", this.guarded((cx) => this.mapLaunch("make", null, cx)), { act: true, off: !mapsReady || Boolean(this.busy),
        tip: mapsReady ? "Make a map: an agent maps the code with Archify" : "Install Archify first" })
      : this.tab === "specs"
      ? this.button(t, "specs-new", "+ New", (cx) => this.startSpec(cx), { act: true, tip: "Start a spec: describe a feature, an agent shapes it with you" })
      : this.tab === "docs"
        ? this.button(t, "specs-new", this.busy === "add-docs" ? "+ Add…" : "+ Add", (cx) => this.addDocs(cx), { act: true, tip: "Add documents: copies the files you pick into the documents folder" })
        : this.button(t, "specs-new", "+ New", (cx) => this.openDialog("record"), { act: true, tip: "Record a decision: describe it, an agent writes it as Proposed" });
    const tab = (k, title) => {
      const on = this.tab === k;
      return h_flex().id(`specs-tab-${k}`).h(26).px(10).gap(6).items_center().rounded(7).text_size(12.5).cursor_pointer()
        .when(on, (el) => el.bg(t.raised).border_1().border_color(t.border).font_medium())
        .when(!on, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)))
        .on_click((_e, cx) => this.setTab(k, cx))
        .child(title)
        .when(k === "decisions" && Number(alert?.against) > 0, (el) => el.child(div().size(6).rounded(3).bg(t.blocked)));
    };
    return v_flex().flex_none().min_h(0).border_r(1).border_color(t.border).bg(t.canvas)
      .when(!narrow, (el) => el.w(290)).when(narrow, (el) => el.flex_1())
      .child(h_flex().flex_none().px(10).pt(10).pb(6).gap(8).items_center()
        .child(search)
        .when(!this.follow, (el) => el.child(this.refreshButton(t)))
        .child(this.gearButton(t))
        .child(add))
      .child(h_flex().flex_none().px(10).pb(4).gap(4).items_center().children(TABS.map((x) => tab(x.key, x.title))))
      .child(v_flex().id(`specs-list-${this.tab}`).flex_1().min_h(0).overflow_y_scrollbar().px(6).pb(10).gap(1).children(rows.filter(Boolean)));
  }

  // The Specs rows' context: what each waiting spec's agent was told, the pull requests of spec branches.
  specRowCtx() {
    const told = {};
    for (const x of this.specs) { const sh = x.id ? this.specShows[specKey(x)] : null; if (sh?.told) told[x.id] = specToldNow(x, sh.told); }
    return { now: Date.now(), told, pr: this.prs };
  }

  // Refresh, for a tab, pane or beside copy: they don't read on a timer (they can't tell whether
  // they're in front). History's 26px icon button.
  refreshButton(t) {
    return h_flex().id("specs-refresh").size(28).flex_none().items_center().justify_center().rounded(7).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Read the decisions again")
      .on_click((_e, cx) => this.refresh(cx))
      .child(svg("mods/ws-files/refresh.svg").size(14));
  }

  rowCtx() {
    const told = {}, againstOf = {};
    for (const [id, s] of Object.entries(this.extra)) {
      const d = this.decisions.find((x) => x.id === id);
      if (d) told[id] = toldNow(d, s.told);
      const a = against(s.reviews);
      if (a) againstOf[id] = a;
    }
    for (const [key, s] of Object.entries(this.shows)) {
      const d = this.decisions.find((x) => keyOf(x) === key);
      if (!d?.id || !s?.reviews) continue;
      told[d.id] = toldNow(d, s.told);
      const a = against(s.reviews);
      if (a) againstOf[d.id] = a;
    }
    const real = this.decisions.filter((d) => d.group !== "unreadable");
    return { now: Date.now(), told, against: againstOf, pr: this.prs, alert: shared("workspaces.specs.alert")?.[this.workspace]?.ids ?? [],
      allUncovered: !real.some((d) => (d.covers ?? []).length) };
  }

  row(t, d, ctx) {
    const key = keyOf(d);
    return this.rowEl(t, `specs-row-${key}`, d.title || key, rowOf(d, ctx), key === this.sel, (cx) => this.select(key, cx));
  }

  // A list row: a dot, the title, then the id or home in mono and one fact.
  rowEl(t, id, title, r, on, pick) {
    const dot = { ok: green(t), work: t.working, err: t.blocked, idle: t.idle }[r.tone] ?? t.idle;
    // While the gear's panel shows, the picked row goes quiet (surface), so it doesn't read as what's on
    // the right; a press on any row closes the panel and shows that row.
    const lit = on && !this.gear;
    return v_flex().id(id).flex_none().px(9).py(7).gap(2).rounded(7).cursor_pointer()
      .when(lit, (el) => el.bg(t.selected)).when(on && this.gear, (el) => el.bg(t.surface)).when(!lit, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => { if (this.gear) this.closeGear(cx, false); pick(cx); })
      .child(h_flex().gap(7).items_center()
        .child(div().size(7).flex_none().rounded(4).bg(dot))
        .child(div().flex_1().min_w(0).truncate().font_medium().child(title)))
      .child(h_flex().pl(14).gap(5).min_w(0).text_size(11.5).text_color(t.dim)
        .child(div().flex_none().font_family(mono()).text_size(11).child(r.line))
        .child(div().flex_none().child("·"))
        .child(div().flex_1().min_w(0).truncate().tooltip(r.meta).child(r.meta)));
  }

  // --- the detail ---

  // Inside the detail's scroll area a row has no definite width of its own, so a strip and the head
  // get the pane's (this.dw, from its size): the words take what the buttons leave, and the buttons
  // go under the words when that would be under 340 px (stacked: est is their rough width).
  // full: what the body was cut from, on its tooltip.
  strip(t, tone, id, title, body, buttons = [], full = null) {
    const c = t[tone] ?? t.accent;
    const est = estWidth(buttons);
    const stack = buttons.length > 0 && this.dw > 0 && this.dw - 30 - est < 340;
    const words = div().min_w(0)
      .child(div().font_semibold().text_size(13).child(title))
      .when(Boolean(body), (el) => el.child(div().id(`${id}-body`).pt(3).text_size(12.5).line_height("18px").text_color(t.muted).when(Boolean(full), (x) => x.tooltip(full)).child(body)));
    const box = (stack ? v_flex().items_start() : h_flex().items_center()).id(id).flex_none().px(14).py(11).gap(stack ? 10 : 14).rounded(8).border_1().border_color(alpha(c, "66")).bg(alpha(c, "14"))
      .when(this.dw > 0, (el) => el.w(this.dw));
    return box.child(stack || !(this.dw > 0) ? words.when(!stack, (el) => el.flex_1()) : words.w(Math.max(200, this.dw - 30 - 14 - est)))
      .when(buttons.length > 0, (el) => el.child(h_flex().flex_none().gap(8).children(buttons)));
  }

  // A section: its title with words (or a quiet button) at the right, then its rows. A long title wraps
  // between its words, never cut. Words at its right give way first: at most half the row (the pane's
  // width, this.dw), cut with the whole of them on a tooltip (as the pull request dialog's Description
  // head), so a short title ("Agents") stays whole beside them. A button goes under the title when the
  // two don't fit side by side.
  section(t, title, right, content) {
    const words = typeof right === "string";
    const button = Boolean(right) && !words;
    const cap = this.dw > 0 ? Math.floor(this.dw / 2) : 0;
    const el = v_flex().flex_none().gap(8)
      .pt(14).mt(14).border_t(1).border_color(t.border)
      .child(h_flex().gap(8).items_center().text_size(11.5).text_color(t.dim).when(button, (x) => x.flex_wrap())
        // With a button: the title's own width first (so the button wraps under it), shrinking to wrap.
        .child(button ? div().min_w(0).child(title) : div().flex_1().min_w(0).child(title))
        .when(Boolean(right) && words, (x) => x.child(cap > 0
          ? div().flex_none().max_w(cap).truncate().text_right().tooltip(right).child(right)
          : div().flex_none().child(right)))
        .when(button, (x) => x.child(div().flex_1()).child(right)))
      .children(content);
    el.isSection = true; // its top line hides under a pinned head's line when it comes first (detailPane)
    return el;
  }

  // A pinned head (the gear's panel's, a spec's or decision's), over a line: Back and the head (title, line,
  // buttons) first, so they always show, then msgs (a press's error, the notice), the answer to a press of
  // those buttons, in a box of at most a quarter of the pane that scrolls when they run long. The whole
  // never takes more than half the pane; past that it scrolls inside itself. Each has its own id.
  pinnedHead(t, id, msgs, head) {
    const room = (this.height || 0) - (this.beside ? 0 : 26);
    return v_flex().id(id).flex_none().px(22).pt(18).pb(12).border_b(1).border_color(t.border).bg(t.canvas)
      .when(room > 0, (el) => el.max_h(Math.floor(room / 2)).overflow_y_scroll())
      .children(head)
      .when(msgs.length > 0, (el) => el.child(v_flex().id(`${id}-msgs`).flex_none().mt(12)
        .when(room > 0, (x) => x.max_h(Math.floor(room / 4)).overflow_y_scroll()).children(msgs)));
  }

  chip(t, text) {
    return div().flex_none().px(6).py(1).rounded(5).border_1().border_color(t.border).bg(t.background).font_family(mono()).text_size(12).child(text);
  }

  quiet(t, text) { return div().text_size(12).line_height("18px").text_color(t.dim).child(text); }

  detailPane(t, def, narrow) {
    // The pane's inner width, for strips and the head (22px padding each side).
    this.dw = this.width > 0 ? Math.max(0, this.width - (narrow ? 0 : 290) - 44) : 0;
    if (this.gear) return this.gearPane(t, def, narrow);
    // The strips above everything: a press's error, the workspace's own (workspace.jsonc, .herdr.json),
    // a notice; then Back when narrow.
    const err = [], ws = [], note = [];
    if (this.error) err.push(h_flex().flex_none().mb(12).px(12).py(8).gap(10).items_start().rounded(8).border_1().border_color(t.blocked).bg(t.surface).text_size(12)
      .child(div().flex_1().min_w(0).pt(5).child(this.error))
      .child(this.button(t, "specs-error-ok", "OK", (cx) => { this.error = null; cx.notify(); })));
    if (this.status?.configError) ws.push(this.strip(t, "working", "specs-config", this.status.parseError ? `${def.name}'s workspace.jsonc has a mistake` : `${def.name}'s decisions block has a mistake`,
      this.status.parseError ? `${gearBroken(this.status, def.name)?.words.replace(/ Nothing here.*$/, "") ?? ""} Agents started in ${def.name} get no decisions until it's fixed.`
        : `${this.status.configError}. Specs works with the defaults until it's fixed, and its buttons that change something are off until then.`,
      [this.button(t, "specs-config-open", "Open workspace.jsonc", (cx) => this.openFile(`${def.dir}/workspace.jsonc`, cx))]));
    for (const h of this.list?.herdrJsonError ?? []) ws.push(this.strip(t, "working", `specs-hj-${h.file}`, `${tilde(h.file)} can't be read`,
      `${h.why}. No paths from it are used, and nothing writes to it until it's fixed.`, [this.button(t, `specs-hj-open-${h.file}`, "Open file", (cx) => this.openFile(h.file, cx))]));
    if (this.notice) note.push(div().flex_none().mb(10).text_size(12).text_color(t.muted).child(this.notice));
    const back = (label) => div().id("specs-back").flex_none().mb(10).text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { if (this.tab === "specs") this.specSel = null; else if (this.tab === "docs") this.docSel = null; else if (this.tab === "maps") this.mapSel = null; else this.sel = null; this.picked = this.specPicked = this.docPicked = this.mapPicked = true; this.listOnly = true; cx.notify(); }).child(label);
    const scroll = (id, items) => v_flex().id(id).flex_1().min_w(0).min_h(0).overflow_y_scrollbar().px(22).py(18).children(items);
    // A spec's or decision's head stays put while what's under it scrolls: pinned are a press's error, the
    // notice, Back and the head itself (title, line, buttons: detail() and specDetail() say where it ends,
    // in .pinned, the head being the last thing before), over a line, at most half the pane (pinnedHead).
    // Under the line, first, the item's own strips (each with its 14 px gap after it), nearest its head,
    // then the workspace's (standing conditions; the head's buttons already say "Fix workspace.jsonc
    // first"), then the rest. In a pane too short to spare it (under 400 px) everything scrolls as one,
    // in the order it always had. The scroll area keeps its id either way, so its place survives a redraw.
    const item = (id, backEl, rest) => {
      if (!this.roomToPin()) return scroll(id, [...err, ...ws, ...note, ...backEl, ...rest]);
      const n = rest.pinned ?? 0;
      const under = [...rest.slice(0, Math.max(0, n - 1)), ...ws.flatMap((x) => [x, div().h(14)])];
      let after = rest.slice(n);
      // A section right under the pinned line: its own margin and line (15 px) pulled up under it, one
      // line, not two. (Wrapped, not drawn again: an element goes into one parent only.)
      if (!under.length && after[0]?.isSection) after = [div().flex_none().mt(-15).child(after[0]), ...after.slice(1)];
      return v_flex().flex_1().min_w(0).min_h(0)
        .child(this.pinnedHead(t, `${id}-head`, [...err, ...note], [...backEl, ...(n > 0 ? [rest[n - 1]] : [])]))
        .child(v_flex().id(id).flex_1().min_w(0).min_h(0).overflow_y_scrollbar().px(22).pb(18)
          .children([...(under.length ? [div().h(14), ...under] : []), ...after]));
    };
    const body = [...err, ...ws, ...note];
    if (this.tab === "specs") {
      const sp = this.selectedSpec();
      if (sp) return item(`specs-detail-s-${this.specSel ?? "none"}`, narrow ? [back("← Specs")] : [], this.specDetail(t, def, sp));
      return scroll(`specs-detail-s-${this.specSel ?? "none"}`, [...body, this.specsEmpty(t, def)]);
    }
    if (this.tab === "docs") {
      const doc = this.selectedDoc();
      if (narrow && doc) body.push(back("← Docs"));
      body.push(...(doc ? this.docDetail(t, def, doc) : [this.docsEmpty(t, def)]));
      return scroll(`specs-detail-d-${this.docSel ?? "none"}`, body);
    }
    if (this.tab === "maps") {
      const m = this.selectedMap();
      if (m) return item(`specs-detail-m-${this.mapSel ?? "none"}`, narrow ? [back("← Maps")] : [], this.mapDetail(t, def, m));
      return scroll(`specs-detail-m-${this.mapSel ?? "none"}`, [...body, this.mapsEmpty(t, def)]);
    }
    const d = this.selected();
    if (d) return item(`specs-detail-${this.sel ?? "none"}`, narrow ? [div().id("specs-back").flex_none().mb(10).text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { this.sel = null; this.picked = true; this.listOnly = true; this.armed = null; cx.notify(); }).child("← Decisions")] : [], this.detail(t, def, d));
    body.push(this.screen === "found" ? this.foundScreen(t, def) : this.screen === "first" ? this.firstScreen(t, def) : this.quiet(t, "Choose a decision on the left."));
    return scroll(`specs-detail-${this.sel ?? "none"}`, body);
  }

  // The head: title, sub line, plain buttons at the right.
  head(t, title, sub, buttons) {
    const est = estWidth(buttons);
    // The buttons go under the title rather than squeeze it below 260 px (est: their rough width).
    const stack = buttons.length > 0 && this.dw > 0 && this.dw - 14 - est < 260;
    const titleW = this.dw > 0 && !stack ? Math.max(200, this.dw - 14 - est) : 0;
    // The id in mono, then the rest in words ("api/ADR-0003 · In force since 20 Nov · accepted by you").
    // sub may be { mono, rest } instead: a path, then words that run on from it.
    const str = typeof sub === "object" ? null : String(sub);
    const id = String((str == null ? sub?.mono : str.split(" · ")[0]) ?? "");
    const rest = str == null ? sub?.rest ?? "" : str.split(" · ").slice(1).join(" · ");
    // When the id and the words don't fit on one line (rough widths: 7.3px a mono letter, 6.4px a word's letter at
    // 12px), the words go on a line of their own under the id, rather than wrap in a narrow column beside it (a long
    // id left them a letter a line).
    const under = Boolean(rest) && this.dw > 0 && Math.ceil(id.length * 7.3 + 5 + (rest.length + 2) * 6.4) > (titleW || this.dw);
    // The buttons sit at the right edge: est is only a guess at their width, so the title's column can come out
    // narrower than the room left, and the gap goes between them, not after the buttons.
    return (stack ? v_flex().items_start() : h_flex().items_start().justify_between()).flex_none().gap(stack ? 10 : 14)
      .when(this.dw > 0, (el) => el.w(this.dw))
      .child(v_flex().min_w(0).gap(4).when(titleW > 0, (el) => el.w(titleW)).when(!titleW, (el) => el.flex_1())
        .child(div().text_size(17).font_semibold().child(title))
        .child(under
          ? v_flex().gap(2).text_size(12).text_color(t.muted)
            .child(div().min_w(0).font_family(mono()).child(id))
            .child(div().min_w(0).child(rest))
          : h_flex().gap(5).items_start().text_size(12).text_color(t.muted)
            .child(div().flex_none().font_family(mono()).child(id))
            .when(Boolean(rest), (el) => el.child(div().flex_1().min_w(0).child(str == null ? rest : `· ${rest}`)))))
      // Stacked under the title and still wider than the pane (a map's four buttons in a narrow pane): they wrap.
      .child(h_flex().flex_none().gap(8).when(stack && this.dw > 0 && est > this.dw, (el) => el.w(this.dw).flex_wrap()).children(buttons));
  }

  detail(t, def, d) {
    const s = this.shows[keyOf(d)] ?? null;
    const key = keyOf(d);
    const B = (id, text, fn, o) => this.button(t, `specs-${id}-${key}`, this.busy === id ? `${text}…` : text, this.guarded(fn), { ...(o ?? {}), act: true });
    const openFile = () => this.button(t, `specs-open-${key}`, "Open file", (cx) => this.openFile(d.file, cx), { quiet: true, tip: tilde(d.file) });
    const out = [];

    if (d.group === "unreadable") {
      out.push(this.strip(t, "working", "specs-bad", "This file can't be read as a decision",
        `${d.why ?? "It doesn't parse"}. Agents aren't given it and reviews don't check it until it's fixed.`,
        [this.button(t, `specs-bad-open-${key}`, "Open file", (cx) => this.openFile(d.file, cx), { solid: true })]));
      out.push(div().h(14));
      out.push(this.head(t, d.title, filePlace(d.file, this.status?.repos ?? [], home()), []));
      out.pinned = out.length; // the head stays put; the strip above it scrolls (detailPane)
      const lines = s?.lines ?? [];
      out.push(this.section(t, "The file's first lines", null, [v_flex().flex_none().px(10).py(8).rounded(7).bg(t.background).border_1().border_color(t.border)
        .font_family(mono()).text_size(12).children(lines.map((l, i) => h_flex().gap(10)
          .child(div().w(18).flex_none().text_right().text_color(t.dim).child(String(i + 1)))
          .child(div().flex_1().min_w(0).truncate().child(l || " "))))]));
      out.push(this.whereSection(t, def));
      out.push(div().pt(10).child(this.quiet(t, "Every other decision is read and given to agents as usual.")));
      return out;
    }

    const reviews = byLatest(s?.reviews);
    const a = d.group === "inForce" || d.group === "deferred" ? against(reviews) : null;
    const told = toldNow(d, s?.told ?? this.extra[d.id]?.told);
    const lastTold = told[told.length - 1] ?? null;
    const agentName = lastTold?.to ?? whoName(d.proposed_by) ?? "the agent";
    const revising = d.group === "waiting" && told.some((x) => x.what === "changes");
    const gone = d.group === "waiting" && lastTold && toldState(lastTold) === "noted" && lastTold.card;
    const strips = [];
    const buttons = [];

    // Its spec was withdrawn and it's the person's to keep or take out, or an agent reads the code for that (the same strip
    // as on the spec's page).
    const settle = settleStrip(d.settle);
    if (settle) {
      const s0 = { id: d.settle.spec, title: d.settle.specTitle, file: null };
      strips.push(this.strip(t, settle.tone, `specs-settle-${key}`, settle.title, `${settle.body} It came with “${d.settle.specTitle}”, which you withdrew.`,
        settle.buttons.map((b) => this.button(t, `specs-${b.id}-${key}`, this.busy === b.id ? `${b.text}…` : b.text, this.guarded((cx) => this.specPress(b, s0, cx)), { solid: b.solid && !a, tip: b.tip ?? null, act: b.act !== "go-check" })), settle.full));
    }

    // The strip that says what's wrong or left to do holds the one filled button.
    // Who made the change: the agent of the card the review names (its agent: line, else its terminal's).
    const card = a?.card ? this.cards[a.card] : null;
    const sendTo = card?.agent ? whoName(card.agent) : card?.terminal ? whoName(terminals().find((x) => x.address === card.terminal)?.app ?? null) : null;
    if (a) {
      const w = againstStrip(a, d);
      strips.push(this.strip(t, "blocked", "specs-against", w.title, `${w.body} ${w.tail}`, [
        this.button(t, `specs-replace-${key}`, "Propose a replacement…", () => this.openDialog("replace", d), { act: true }),
        B("send-back", `Send back${sendTo ? ` to ${sendTo}` : ""}`, (cx) => this.act("send-back", { ...d, pr: a.pr, review: a }, cx), { solid: true, tip: "Typed into the prompt of the agent that made the change, once it's free" }),
      ]));
    }
    if (gone) strips.push(this.strip(t, "accent", "specs-gone", `${agentName} had ended, so your words went on ${lastTold.card}`,
      "They are under Notes on the card. Starting the card gives them to its next agent, with the card's task.", [
        this.button(t, `specs-card-${key}`, "Open card", (cx) => this.viaSwitcher(() => run(`ws-switcher.show/board/${this.workspace}/${lastTold.card}`, {}), cx)),
        this.button(t, `specs-start-${key}`, `Start ${lastTold.card}`, this.guarded((cx) => this.startCard(lastTold.card, cx)), { solid: true }),
      ]));
    if (d.group === "paths") {
      const real = this.decisions.filter((x) => x.group !== "unreadable");
      // Decisions with paths in Herdr (proposed, or accepted there), not the ones only their file covers; waiting:
      // every one Accept all takes, whichever group shows it.
      const proposed = real.filter((x) => (x.proposedCovers ?? []).length || x.coversFrom === "herdr" || x.coversFrom === "both").length;
      const waiting = real.filter((x) => (x.proposedCovers ?? []).length).length;
      const none = real.filter((x) => x.group === "nothing").length, replaced = real.filter((x) => x.group === "replaced").length;
      const by = whoName(d.proposedCovers?.[0]?.by) ?? "The agent";
      const tail = [none ? `${by} found no code for ${none}` : "", replaced ? `the replaced one${replaced > 1 ? "s need" : " needs"} none` : ""].filter(Boolean).join(", and ");
      strips.push(this.strip(t, "accent", "specs-paths", `Paths proposed for ${proposed} of ${real.length} decisions, ${waiting} still waiting`,
        `${tail ? `${tail.charAt(0).toUpperCase()}${tail.slice(1)}. ` : ""}Accepted paths are kept in .herdr.json beside the decisions; the decision files don't change.`,
        [B("accept-all", `Accept all ${waiting}`, (cx) => this.act("accept-all", d, cx))]));
    }
    const pr = this.prs[d.id] ?? null;
    if (d.group === "branch" && ownBranch(d.branch) && d.status === "accepted") {
      const w = branchStrip(d, pr, !d.worktree);
      strips.push(this.strip(t, "accent", "specs-waitpr", w.title, w.body,
        w.button ? [this.button(t, `specs-pr-${key}`, "Open a pull request…", this.guarded(() => this.openPr(d)), { solid: true })] : []));
    }

    // The proposed paths' pair: in the head of a decision under Paths proposed (solid: the filled one), else
    // under its Proposed paths section. Leave it uncovered (Drop these paths when it covers something already)
    // drops the agent's proposals, which can't be put back: the first press turns the pair into Cancel and
    // "Drop N paths" (filled in blocked).
    const pathButtons = (solid) => {
      const n = (d.proposedCovers ?? []).length;
      const armed = this.armed?.kind === "uncover" && this.armed.key === key;
      const pair = (id, text, fn, el) => el.id(`specs-${id}-${key}`).h(28).px(11).flex_none().items_center().rounded(7).text_size(12).cursor_pointer()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        // The second half of a double-click lands here: not an answer.
        .on_click((_e, cx) => { if (!this.busy && !this.frozen() && !tooSoon(this.armed?.at)) fn(cx); }).child(text);
      if (armed) return [
        pair("drop-cancel", "Cancel", (cx) => { this.armed = null; cx.notify(); }, h_flex().border_1().border_color(t.input).text_color(t.muted).hover((x) => x.bg(t.hover).text_color(t.foreground))),
        pair("drop-yes", this.busy === "drop" ? "Dropping…" : dropWords(n), (cx) => this.dropAll(d, cx), h_flex().bg(t.blocked).text_color(t.solid_foreground).font_medium().hover((x) => x.opacity(0.88)))];
      return [
        this.button(t, `specs-drop-${key}`, (d.covers ?? []).length ? "Drop these paths" : "Leave it uncovered", this.guarded((cx) => { this.armed = { kind: "uncover", key, at: Date.now() }; cx.notify(); }), { tip: "Drop every path proposed for it", act: true }),
        B("accept-paths", "Accept these paths", (cx) => this.act("accept-paths", d, cx), { solid })];
    };

    // The head's own buttons: plain, unless nothing above holds the one filled button.
    const filled = strips.length === 0 || (d.group === "paths" && !a && !gone && !settle) || (d.group === "agent" && !settle);
    switch (d.group) {
      case "paths":
        buttons.push(openFile(), ...pathButtons(true));
        break;
      case "agent":
        buttons.push(openFile(), B("reopen", "Reopen", (cx) => this.act("reopen", d, cx), { tip: "Back to Proposed" }),
          B("keep", "Keep it", (cx) => this.act("keep", d, cx), { solid: filled }));
        break;
      case "waiting":
        // Decline in the danger tone, bordered, so it's seen; first of the three as before, never the filled one.
        buttons.push(B("decline", "Decline", (cx) => this.act("decline", d, cx), { tone: "blocked" }),
          this.button(t, `specs-ask-${key}`, "Ask for changes", () => this.openDialog("ask", d), { act: true, tip: `Keeps it Proposed; ${whoName(d.proposed_by) ?? "its agent"} is told what to change` }),
          B("accept", "Accept decision", (cx) => this.act("accept", d, cx), { solid: filled && !revising && !gone }));
        break;
      case "branch":
        buttons.push(openFile(), B("reopen", "Reopen", (cx) => this.act("reopen", d, cx)));
        break;
      case "inForce": case "deferred":
        buttons.push(openFile());
        if (!a) buttons.push(this.button(t, `specs-replace-${key}`, "Replace…", () => this.openDialog("replace", d), { act: true }));
        break;
      case "nothing":
        buttons.push(openFile(), B("covers", "Work out what these cover", (cx) => this.startStep("covers", cx)));
        break;
      case "declined":
        buttons.push(openFile(), B("reopen", "Reopen", (cx) => this.act("reopen", d, cx)));
        break;
      default:
        buttons.push(openFile());
    }
    out.push(...strips.flatMap((x) => [x, div().h(14)]));
    out.push(this.head(t, d.title, subLine(d, { from: s?.from }), buttons));
    out.pinned = out.length; // the head (the last thing before this) stays put; the strips above it scroll (detailPane)

    // It stays after all, or the agent that read for it is still there.
    const kept = this.back[`decision:${d.id}`];
    if (kept) out.push(this.toldBox(t, kept.lead, [], kept.tail));

    // The told line (states 22, 23): what was answered and where it went.
    if (told.length) {
      const first = told[0];
      const asks = told.filter((x) => x.what === "changes" && x.said);
      const st = toldState(lastTold);
      const verb = lastTold.what === "reopen" ? "You reopened it" : lastTold.what === "against" ? "You sent the change back" : `You asked for changes${fromPhone(told)}`;
      const lead = st === "told" ? `${verb} at ${clock(first.at)}; ${agentName} was told at ${clock(lastTold.told_at)}.`
        : st === "noted" ? `${verb} at ${clock(first.at)}.`
        : st === "nobody" ? `${verb} at ${clock(first.at)}. Nobody was told: ${lastTold.nobody}.`
        : `${verb} at ${clock(first.at)}; it reaches ${agentName} once it's free.`;
      const tail = d.status === "proposed" ? (st === "told" ? ` It stays Proposed. When ${agentName} rewrites the file, it is yours to decide again.` : " It stays Proposed.") : "";
      out.push(v_flex().flex_none().mt(12).px(12).py(9).rounded(8).bg(t.surface).border_1().border_color(t.border).gap(4).text_size(12.5).line_height("18px")
        .child(div().font_semibold().child(lead))
        .children(asks.map((x) => div().text_color(t.foreground).child(`“${x.said}”`)))
        .when(Boolean(tail), (el) => el.child(div().text_color(t.muted).child(tail.trim()))));
    }

    // Notes under the head.
    if (d.group === "agent") out.push(div().h(12), this.strip(t, "accent", "specs-agent-note", "Accepted without you",
      this.status?.accept === "agent"
        ? `In ${def.name} an agent may accept a decision it proposed itself. Reopen puts it back to Proposed.`
        : `In ${def.name} you accept decisions, but ${whoName(d.accepted_by) ?? "an agent"} accepted this one itself. Reopen puts it back to Proposed.`));
    if (d.replaces && d.status !== "replaced" && (d.group === "waiting" || d.group === "paths")) {
      const old = this.decisions.find((x) => x.id === d.replaces);
      out.push(div().h(12), this.strip(t, "accent", "specs-retires", "Accepting it retires a decision in force",
        `${d.replaces}${old ? ` ${old.title}` : ""}${old?.accepted_at ? `, accepted ${whoName(old.accepted_by) === "you" ? "by you " : ""}on ${when(old.accepted_at)}` : ""}. It stays readable as Replaced.`));
    }
    if (d.group === "branch" && !ownBranch(d.branch)) out.push(div().pt(10).child(this.quiet(t, `Agents working on ${d.branch} have it now; everyone else gets it when the branch merges.`)));

    // The text: the decision, its Why, then its other sections.
    const parts = textParts(s?.text ?? "");
    const prose = [];
    const lead = parts.find((p) => p.title === null);
    const why = parts.find((p) => /^why\b/i.test(p.title ?? ""));
    for (const p of lead?.paras ?? []) prose.push(this.para(t, p, false));
    if (why) why.paras.forEach((p, i) => prose.push(this.para(t, p, true, i === 0 ? `${why.title.replace(/[:.]$/, "")}: ` : "")));
    if (prose.length) out.push(v_flex().flex_none().pt(14).gap(8).children(prose));
    else if (!s) out.push(div().pt(14).child(this.quiet(t, "Reading…")));
    for (const p of parts.filter((x) => x !== lead && x !== why).slice(0, 4)) {
      out.push(this.section(t, p.title, null, p.paras.slice(0, 12).map((x) => this.para(t, x, true))));
    }

    // Covers, and the proposed paths (state 20). A decision in a more urgent group (waiting, accepted by an
    // agent, not merged, a Goes against) shows its proposed paths here too, with their pair under them.
    const coversRight = d.status === "accepted" && d.group !== "branch" && d.group !== "paths" ? "Agents changing these files are shown this decision" : null;
    const coversSection = () => this.section(t, coversTitle(d), coversRight, [h_flex().flex_wrap().gap(6).children(d.covers.map((g) => this.chip(t, g)))]);
    if ((d.proposedCovers ?? []).length) {
      const by = d.proposedCovers[0];
      // What it covers already (its file's covers: and paths accepted before), as any decision shows it.
      if ((d.covers ?? []).length) out.push(coversSection());
      out.push(this.section(t, `Proposed paths${d.repo ? `, in ${d.repo}` : ""}`, by ? `${whoName(by.by) ?? "an agent"} · ${ago(by.at)}` : null, [
        ...d.proposedCovers.map((p) => {
          // A path's × asks once too: it becomes "Drop" (blocked) until another press or key.
          const on = this.armed?.kind === "path" && this.armed.key === key && this.armed.glob === p.glob;
          return h_flex().flex_none().gap(10).items_center()
            .child(this.chip(t, p.glob))
            .child(div().flex_1().min_w(0).text_size(12).text_color(t.muted).truncate().tooltip(p.why ?? "").child(p.why ?? ""))
            .child(on
              ? div().id(`specs-dropone-${key}-${p.glob}`).flex_none().px(8).py(2).rounded(5).bg(t.blocked).text_color(t.solid_foreground).text_size(11.5).cursor_pointer()
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click((_e, cx) => { if (!this.busy && !this.frozen() && !tooSoon(this.armed?.at)) this.act("drop-one", d, cx, ["covers", "--drop", d.id, p.glob, ...(d.file ? ["--at", d.file] : [])]); })
                .child(this.busy === "drop-one" ? "Dropping…" : "Drop")
              // Off, as the other writing buttons, while workspace.jsonc has a mistake.
              : div().id(`specs-drop-${key}-${p.glob}`).flex_none().px(6).rounded(5).text_color(t.dim)
                .when(this.frozen(), (x) => x.opacity(0.5)).when(!this.frozen(), (x) => x.cursor_pointer().hover((y) => y.bg(t.hover).text_color(t.foreground)))
                .tooltip(this.frozen() ? "Fix workspace.jsonc first: it has a mistake" : "Drop this path").on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click((_e, cx) => this.guarded((cx) => { if (this.frozen()) return; this.armed = { kind: "path", key, glob: p.glob, at: Date.now() }; cx.notify(); })(cx)).child("×"));
        }),
        this.quiet(t, "Agents changing these files will be shown this decision, and reviews will check changes to them against it."),
        ...(d.group === "paths" ? [] : [h_flex().flex_none().gap(8).children(pathButtons(false))]),
      ]));
      const nothing = this.decisions.filter((x) => x.group === "nothing");
      if (d.group === "paths" && nothing.length) out.push(this.section(t, "A decision that covers nothing", null, [this.quiet(t,
        `Its title still reaches every agent, and an agent can still be pointed at it by a card. No check names it and no review checks against it. ${nothing[0].id} is one: the agent found no code for it.`)]));
    } else if ((d.covers ?? []).length) {
      out.push(coversSection());
    } else if (d.group === "inForce" || d.group === "nothing") {
      out.push(this.section(t, "Covers", null, [this.quiet(t, "Nothing yet. Its title reaches every agent, but no check names it and no review checks a change against it.")]));
    }

    // Checked in reviews, and what nobody reviewed yet.
    const { ordered, earlier, notReviewed } = this.decisionLists(d);
    if (reviews.length || notReviewed.length) {
      const dd = this.detailDrawn().windows;
      const rw = dd.get("reviews"), nw = dd.get("notReviewed");
      out.push(this.section(t, "Checked in reviews", reviewCount(reviews), [
        this.earlierRow(`specs-rev-earlier-${key}`, rw, t, (p) => this.detailPage(p)),
        ...(rw ? drawnOf(ordered, rw) : []).map((r, i) => v_flex().flex_none().gap(3).when(earlier.has(r), (el) => el.opacity(0.6))
          .child(h_flex().gap(10).items_center()
            .child(div().flex_none().px(6).py(1).rounded(5).border_1().text_size(11.5)
              .border_color(alpha(r.verdict === "against" ? t.blocked : green(t), "88")).text_color(r.verdict === "against" ? t.blocked : green(t))
              .child(r.verdict === "against" ? "Goes against" : "Follows"))
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).child([r.pr != null ? `PR #${r.pr}` : r.branch ?? "", r.card ? `${r.card}${this.cards[r.card]?.title ? ` ${this.cards[r.card].title}` : ""}` : ""].filter(Boolean).join(" · ")))
            .child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${whoName(r.by) ?? r.by ?? ""} · ${when(r.at)}${earlier.has(r) ? " · earlier" : ""}`)))
          .when(Boolean(r.said), (el) => el.child(div().pl(2).text_size(12).text_color(t.muted).child(`“${r.said}”`)))),
        this.moreRow(`specs-rev-more-${key}`, rw, false, t, (p) => this.detailPage(p)),
        this.earlierRow(`specs-nr-earlier-${key}`, nw, t, (p) => this.detailPage(p)),
        ...(nw ? drawnOf(notReviewed, nw) : []).map((x) => this.quiet(t, `Not reviewed yet: ${x.branch}${x.card ? ` (${x.card})` : ""} changes ${listWords((x.files ?? []).slice(0, 3))}${(x.files ?? []).length > 3 ? ` and ${x.files.length - 3} more` : ""}.`)),
        this.moreRow(`specs-nr-more-${key}`, nw, false, t, (p) => this.detailPage(p)),
      ].filter(Boolean)));
    }

    // Waiting on it: the card it was proposed on, and whether its agent is there.
    if (d.group === "waiting" && d.card) {
      const from = who(d.proposed_by);
      const live = from?.terminal ? terminals().some((x) => x.address === from.terminal) : false;
      const state = gone ? "its agent has ended" : revising ? `${agentName} is revising it` : live ? `${from.name} is waiting` : from && !from.you ? "its agent has ended" : "";
      out.push(this.section(t, "Waiting on it", null, [
        h_flex().gap(10).text_size(12.5).child(div().w(80).flex_none().text_color(t.dim).child("Card"))
          .child(div().flex_1().min_w(0).child([`${d.card}${this.cards[d.card]?.title ? ` ${this.cards[d.card].title}` : ""}`, state].filter(Boolean).join(" · "))),
        ...(!told.length && from && !from.you && from.terminal ? [this.quiet(t, `Whatever you press here, ${from.name} is told in its prompt.`)] : []),
      ]));
    } else if (d.group === "waiting" && !told.length && who(d.proposed_by)?.terminal) {
      out.push(div().pt(12).child(this.quiet(t, `Whatever you press here, ${whoName(d.proposed_by)} is told in its prompt.`)));
    }

    // Where it is: a decision on its own branch (state 26).
    if (d.group === "branch" && ownBranch(d.branch)) {
      out.push(this.section(t, "Where it is", null, [
        this.fact(t, "Branch", `${d.branch}${d.base ? `, from ${d.base}` : ""}${d.worktree ? `, in its own worktree of ${d.repo ?? "the repo"}` : ", its worktree is gone"}`),
        this.fact(t, "Pull request", prWords(pr)),
        this.quiet(t, `Once the pull request merges, every agent in ${def.name} gets it. Until then only an agent in that worktree does.`),
      ]));
    }

    // Built on it.
    const cards = s?.builtOn?.cards ?? [];
    const specsOn = s?.builtOn?.specs ?? [];
    const replaced = d.replaces ? this.decisions.find((x) => x.id === d.replaces) : null;
    if (cards.length || specsOn.length || (replaced && d.status !== "proposed")) {
      out.push(this.section(t, d.group === "agent" ? "Already built on it" : "Built on it", d.group === "agent" ? "Reopening does not undo this" : null, [
        ...(cards.length ? [this.fact(t, cards.length === 1 ? "Card" : "Cards", cards.map((c) => `${c.id}${cards.length === 1 && c.title ? ` ${c.title}` : ""}${cards.length === 1 && c.status ? ` · ${c.status}` : ""}`).join(", "))] : []),
        ...(specsOn.length ? [this.fact(t, specsOn.length === 1 ? "Spec" : "Specs", specsOn.map((x) => x.title).join(", "))] : []),
        ...(replaced && d.status !== "proposed" ? [this.fact(t, "Replaced", `${replaced.id} ${replaced.title}`)] : []),
      ]));
    }
    return out;
  }

  // --- a spec (states 7, 8, 29, 30, 32) ---

  specDetail(t, def, s) {
    const key = specKey(s);
    const show = this.specShows[key] ?? null;
    const agent = specAgent(s);
    const there = this.agentThere(s);
    const gone = goneQuotes(show);
    const doc = gone.length ? (this.docs ?? []).find((x) => x.name === gone[0].doc) : null;
    const round = s.group === "shaping" && show ? this.roundOf(s, show) : null;
    const build = this.specBuildCtx(s);
    const ctx = { name: def.name, agentThere: there, changedAt: doc?.changed_at ?? null, pr: s.id ? this.prs[s.id] ?? null : null, now: Date.now(), build,
      cardColumn: (() => { const id = specCardId(s, show, build); return id ? this.cardColumn(id) : ""; })(),
      round, answerError: s.id ? this.answerError[s.id] ?? null : null, changing: show ? this.isChanging(s, show) : false,
      putBackError: this.refusalOf(s, build) };
    const { strips, head } = specActions(s, show, ctx);
    const GUARDED = new Set(["accept", "decline", "cards", "build", "start-again", "put-back", "withdraw", "delete", "spec-back", "settle", "check-again", "go-check", "recheck", "carry-on", "go-to", "go-builder", "open-card", "open-pr", "open-decision", "send-answers", "save-answers", "change-answers", "keep-answers"]);
    // The buttons that only open or show something stay on while workspace.jsonc has a mistake (Take the
    // recommendations only picks).
    const READS = new Set(["open-file", "open-doc", "open-decision", "go-to", "go-check", "go-builder", "open-card", "open-pr", "take-recs", "change-answers", "keep-answers"]);
    const btn = (b) => {
      const fn = (cx) => this.specPress(b, s, cx);
      return this.button(t, `specs-s-${b.id ?? b.act}-${key}`, this.busy === (b.id ?? b.act) ? `${b.text.replace(/…$/, "")}…` : b.text, GUARDED.has(b.act) ? this.guarded(fn) : fn,
        { solid: b.solid, quiet: b.quiet, off: b.off, tone: b.tone ?? null, act: !READS.has(b.act), dot: b.dot ?? null, widths: b.widths ?? null, tip: b.act === "open-file" ? tilde(s.file) : b.act === "open-doc" ? tilde(b.arg) : b.tip });
    };
    const out = [];
    for (const st of strips) {
      out.push(this.strip(t, st.tone, `specs-s-strip-${st.key}`, st.title, st.body, st.buttons.map(btn), st.full ?? null));
      // Why the main button is off, under it (Send answers: "Pick an answer first").
      if (st.foot) out.push(h_flex().flex_none().pt(5).justify_end().when(this.dw > 0, (el) => el.w(this.dw)).child(div().text_size(11.5).text_color(t.dim).child(st.foot)));
      out.push(div().h(14));
    }
    out.push(this.head(t, s.title || key, specSub(s, { ...ctx, from: show?.from }), head.map(btn)));
    out.pinned = out.length; // the head (the last thing before this) stays put; the strips above it scroll (detailPane)
    if (s.group === "unreadable") { out.push(div().pt(12).child(this.quiet(t, "Every other spec is read as usual."))); return out; }
    out.push(...this.listenRows(t, s, key));
    if (!show) { out.push(div().pt(14).child(this.quiet(t, "Reading…"))); return out; }

    // What was answered and where it went (the told line), and the card Add to board made or filled (state 30).
    const tw = toldWords(specToldNow(s, show.told), specToldNow(s, show.told).pop()?.to ?? agent, s.status);
    if (tw) out.push(this.toldBox(t, tw.lead, tw.asks, tw.tail));
    const made = this.made[s.id];
    if (made) {
      const column = this.cardColumn(made.card, made.status);
      const w = madeWords(made, { name: def.name, column });
      // Its own Open on board only while the head has no Open <card> · <column> (one button for one jump).
      const go = revealCommand(this.workspace, made.card) && !head.some((b) => b.act === "open-card")
        ? this.button(t, `specs-made-open-${key}`, "Open on board", this.guarded((cx) => this.openOnBoard(made.card, cx)), { tip: `Show ${made.card} on the board, in ${column || "its column"}` })
        : null;
      if (w) out.push(this.toldBox(t, w.lead, [], w.body, go));
    }
    // What Put it back left as it was, or a decision that stays after all.
    const back = this.back[s.id];
    if (back) out.push(this.toldBox(t, back.lead, [], back.tail));
    // A withdrawn spec's decisions, and what became of each.
    const brought = broughtRows(s);
    if (brought.length) {
      out.push(v_flex().flex_none().pt(16)
        .child(div().pb(7).border_b(1).border_color(t.border).text_size(11.5).text_color(t.dim).child("Decisions it brought"))
        .children(brought.map((d) => h_flex().id(`specs-brought-${key}-${d.id}`).flex_none().py(9).gap(14).items_center().border_b(1).border_color(t.border).cursor_pointer().hover((x) => x.bg(t.hover))
          .tooltip(`Open ${d.id}`).on_click((_e, cx) => this.specPress({ act: "open-decision", arg: d.id }, s, cx))
          .child(div().flex_1().min_w(0).text_size(13).font_medium().child(d.title))
          .child(div().flex_none().text_size(12).text_color(d.asks ? t.working : t.muted).child(d.words)))));
    }
    const sw = sentWords(this.sent[s.id]);
    if (sw) out.push(this.toldBox(t, sw.lead, [], sw.body));

    if (s.group === "shaping") {
      out.push(...this.shapingBody(t, s, show, agent, round));
      // Being shaped, its agent draws the diagrams (the spec skill): listed once there are some, nothing started here.
      if ((s.diagrams ?? []).length || (s.diagramProblems ?? []).length) out.push(this.visualSection(t, s, key));
      return out;
    }

    // The Outcome, in one paragraph or two.
    const outcome = specSection(show.text, "Outcome");
    if (outcome.length) out.push(v_flex().flex_none().pt(14).gap(8).children(outcome.slice(0, 3).map((p) => this.para(t, p, false))));

    // The three columns: documents, decisions, slices.
    const colW = this.dw > 0 ? Math.floor((this.dw - 24) / 3) : 0;
    const col = (title, boxes, none) => v_flex().flex_none().gap(6).when(colW > 0, (el) => el.w(colW)).when(!colW, (el) => el.flex_1().min_w(0))
      .child(div().text_size(11.5).text_color(t.dim).child(title))
      .children(boxes.length ? boxes : [this.quiet(t, none)]);
    const box = (id, title, line, { border = t.border, dashed = false, mono: m = false } = {}) => v_flex().id(id).flex_none().px(10).py(7).gap(2).rounded(7).border_1().border_color(border).bg(t.background)
      .when(dashed, (el) => el.border_dashed())
      .child(div().text_size(12.5).font_medium().child(title))
      .when(Boolean(line), (el) => el.child(line));
    const docs = docBoxes(s, show).map((d) => box(`specs-sd-${key}-${d.name}`, d.name, div().text_size(11.5).text_color(d.warn ? t.working : t.muted).child(d.words)));
    // The id in mono, what it is to this spec under it (a box is narrow: one line each).
    const decs = decisionBoxes(s).map((d) => box(`specs-sdec-${key}-${d.id}`, d.title,
      v_flex().gap(1).text_size(11.5).text_color(d.warn ? t.working : t.muted).child(div().font_family(mono()).text_size(11).child(d.id)).when(Boolean(d.note), (el) => el.child(div().child(d.note)))));
    // One line of facts, wrapping as words do; in the warn colour when one of them is a warning.
    const slices = sliceBoxes(show, this.boardColumns(), (build?.stalled ?? []).map((x) => x.slice)).map((x) => box(`specs-ssl-${key}-${x.id}`, x.title,
      div().text_size(11.5).line_height("16px").text_color(x.parts.some((p) => p.warn) ? t.working : t.muted).child(x.parts.map((p) => p.text).join(" · ")),
      { border: x.border === "ok" ? alpha(green(t), "aa") : x.border === "work" ? alpha(t.working, "aa") : t.border, dashed: x.border === "dashed" }));
    out.push(h_flex().flex_none().pt(16).gap(12).items_start()
      .child(col("Documents", docs, "No documents"))
      .child(col(s.group === "waiting" ? "Decisions" : "Decisions it builds on", decs, "None"))
      .child(col("Slices", slices, "No slices yet")));

    // Visual changes: its Archify diagrams beside spec.md (criterion 11 of herdr/maps).
    const vis = this.visualSection(t, s, key);
    if (vis) out.push(vis);

    // Acceptance criteria, each with its quotes and, at its right, its slice and the review's answer.
    // Under its text: what's left to check by hand (state 35), and when it was answered more than once
    // a trail line that unfolds into every answer (state 34; folded at first, kept for the session).
    const crit = criterionRows(s, show, this.boardColumns());
    const tone = (x) => (x === "ok" ? green(t) : x === "warn" ? t.working : t.dim);
    const chip = (tag, tn, said) => div().flex_none().px(6).py(1).rounded(5).border_1().text_size(11.5).border_color(alpha(tone(tn), "88")).text_color(tone(tn))
      .when(Boolean(said), (x) => x.tooltip(said)).child(tag);
    // Met, then the clauses one per line, then the person's Checked and It doesn't (state 36): one
    // pair per criterion, Checked clears all its clauses. Guarded as the head's buttons are.
    const handLine = (c) => v_flex().flex_none().gap(1).text_size(12.5).line_height("18px")
      .child(h_flex().flex_none().child(div().flex_none().text_color(green(t)).child("Met")).child(div().flex_none().text_color(t.working).child("; check by hand:")))
      .children(c.hand.map((x) => div().pl(14).text_color(t.working).child(x)))
      .child(h_flex().flex_none().pt(6).gap(6)
        .child(this.button(t, `specs-hand-ok-${key}-${c.n}`, this.busy === `hand-${c.n}` ? "Checking…" : "Checked",
          this.guarded((cx) => this.specPress({ act: "hand-checked", arg: { n: c.n } }, s, cx)),
          { act: true, tip: c.hand.length === 1 ? "Records that you checked it by hand" : `Records that you checked all ${c.hand.length} by hand` }))
        .child(this.button(t, `specs-hand-no-${key}-${c.n}`, "It doesn't",
          this.guarded((cx) => this.specPress({ act: "hand-differs", arg: { n: c.n, text: c.text, card: c.card, cardStatus: c.cardStatus, backTo: c.cardBackTo, tells: c.cardTells, parent: c.parentBackTo, inSlice: !c.warn } }, s, cx)),
          { act: true, tip: `Turns criterion ${c.n} to Differs with your sentence` })));
    this.trailOpen ??= new Set();
    const trailOf = (sc) => {
      const tl = trailLine(sc, key);
      if (!tl) return [];
      const open = this.trailOpen.has(tl.key);
      const line = h_flex().id(`specs-trail-${tl.key}`).flex_none().gap(5).items_center().text_size(11.8).text_color(t.muted).cursor_pointer().hover((x) => x.text_color(t.foreground))
        .on_click((_e, cx) => { if (open) this.trailOpen.delete(tl.key); else this.trailOpen.add(tl.key); cx.notify(); })
        .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(10).flex_none().text_color(t.dim))
        .child(div().flex_none().text_color(t.foreground).child(tl.verdicts))
        .child(div().flex_1().min_w(0).truncate().child(`· ${open ? tl.open : tl.folded}`));
      if (!open) return [line];
      const rows = trailRows(sc).map((r) => v_flex().flex_none().gap(3).pt(4).pb(6)
        .child(h_flex().flex_none().gap(6).items_center().child(chip(r.tag, r.tone)).child(div().flex_1().min_w(0).text_size(12).text_color(t.muted).child(r.meta)))
        .when(Boolean(r.hand), (el) => el.child(v_flex().text_size(12).text_color(t.working).child(div().child("check by hand:")).children(r.hand.map((x) => div().pl(14).child(x)))))
        .when(Boolean(r.said), (el) => el.child(div().text_size(12).line_height("17px").child(`“${r.said}”`))));
      return [line, v_flex().flex_none().ml(16).pl(12).border_l_1().border_color(t.border).children(rows)];
    };
    if (crit.length) out.push(this.section(t, "Acceptance criteria", criteriaRight(s, show), crit.map((c, i) => h_flex().flex_none().gap(10).items_start()
      .when(this.dw > 0, (el) => el.w(this.dw))
      .child(div().w(18).flex_none().text_right().text_size(12.5).text_color(t.dim).child(String(c.n)))
      .child(v_flex().flex_1().min_w(0).gap(6)
        .child(div().text_size(13).line_height("19px").child(c.text))
        .children(c.quotes.map((q) => this.quoteBlock(t, q.text, q.words, q.state)))
        .when(Boolean(c.hand), (el) => el.child(handLine(c)))
        .children(trailOf(show.criteria[i])))
      .child(h_flex().flex_none().gap(6).items_center()
        .when(Boolean(c.tag) && !c.hand, (el) => el.child(chip(c.tag, c.tagTone, c.said)))
        .child(div().text_size(11.5).text_color(c.warn ? t.working : t.dim).child(c.right))))));

    // While it waits: what was settled with you, and who waits on it (state 29).
    if (s.group === "waiting") {
      const settled = settledRows(show);
      if (settled.length) out.push(this.section(t, "Shaped with you", shapedRight(show), [
        ...settled.slice(-2).map((r) => this.settledRow(t, r)),
        ...(settled.length > 2 ? [this.quiet(t, `and ${settled.length - 2} more in the spec's Clarifications`)] : []),
      ]));
      const n = noCard(s);
      const after = n ? ` Once you accept it, Add to board puts it on the board: one card, with a row per slice.` : "";
      out.push(this.section(t, "Waiting on it", null, [
        this.fact(t, "Agent", there === false ? `${agent} has ended` : `${agent}, in its terminal${s.repo ? ` on ${s.repo}` : ""}${s.branch ? ` · ${s.branch}` : ""}`),
        this.quiet(t, there === false
          ? `${agent} has ended, so your answer goes on the card that names this spec, if there is one.${after}`
          : `Whatever you press here, ${agent} is told in its prompt.${after}`),
      ]));
    }
    return out;
  }

  // State 32: the round waiting, what's settled, what the spec says so far. With the agent there, each question is
  // answered here (roundView): a press on an option row picks it, + Add a note opens its one-line box (shown at once
  // for a question without options); a question answered in the spec says so and its rows take no press.
  shapingBody(t, s, show, agent, round = null) {
    const out = [];
    const rv = round ?? roundView(show, {}, { there: false });
    const open = rv.rows;
    const settled = settledRows(show);
    const tone = { ok: green(t), accent: t.accent, dim: t.dim };
    const label = open.length ? `${roundLabel(show)}${rv.pickable && rv.picked ? ` · ${rv.picked} of ${rv.pickable} picked` : ""}` : null;
    out.push(this.section(t, "Waiting for your answer", label, open.length
      ? open.map((q) => v_flex().flex_none().gap(3).pb(4)
        .child(h_flex().flex_none().gap(10).items_start()
          .child(div().flex_1().min_w(0).text_size(13).font_semibold().line_height("19px").child(`${q.n != null ? `${q.n}. ` : ""}${q.text}`))
          .when(q.pickable || q.inSpec, (el) => el.child(div().flex_none().text_size(11.5).line_height("19px").text_color(tone[q.right.tone] ?? t.dim).child(q.right.text))))
        .when(Boolean(q.recommended), (el) => el.child(div().text_size(12.5).line_height("18px").text_color(t.muted).child(`Recommended: ${q.recommended}`)))
        .when(Boolean(q.why), (el) => el.child(div().text_size(12.5).line_height("18px").text_color(t.muted).child(`Why it matters: ${q.why}`)))
        .when(q.options.length > 0, (el) => el.child(v_flex().flex_none().gap(4).pt(5).children(q.options.map((o) => this.optionRow(t, o, q, s)))))
        .when(q.inSpec && !q.pickable && Boolean(q.answer?.note), (el) => el.child(h_flex().flex_none().pt(3).pl(12).gap(4).text_size(12).line_height("17px")
          .child(div().flex_none().text_color(t.muted).child(q.answer.letter ? "Your note:" : "Your answer:")).child(div().flex_1().min_w(0).child(q.answer.note))))
        .when(q.pickable && !q.noteBox, (el) => el.child(div().id(`specs-note-add-${q.n}`).flex_none().pt(3).pl(12).text_size(12).text_color(t.muted).cursor_pointer()
          .hover((x) => x.text_color(t.foreground)).on_click((_e, cx) => this.openNote(s, q, cx)).child("+ Add a note")))
        .when(q.noteBox && Boolean(this.noteIns[`${s.id}|${q.key}`]), (el) => el.child(h_flex().flex_none().mt(4).h(28).px(9).items_center().rounded(6).border_1().border_color(t.input).bg(t.background)
          .child(Input.new(this.noteIns[`${s.id}|${q.key}`]).flex_1().min_w(0).text_size(12).text_color(t.foreground)))))
      : [this.quiet(t, `No question is waiting now; ${agent} is reading or writing.`)]));
    if (settled.length) out.push(this.section(t, "Settled so far", when(settled[settled.length - 1].date) || null, settled.map((r) => this.settledRow(t, r))));
    const outcome = specSection(show.text, "Outcome"), problem = specSection(show.text, "Problem");
    const so = outcome.length ? ["Outcome", outcome] : problem.length ? ["Problem", problem] : null;
    if (so) out.push(this.section(t, "So far in the spec", so[0], so[1].slice(0, 3).map((p) => this.para(t, p, false))));
    out.push(div().pt(14).child(this.quiet(t, "Read from the spec's Open questions and Clarifications.")));
    return out;
  }

  // One option of a waiting question: a radio dot (pickable rows), its letter, its text, Effect and Cost dim under it.
  // Picked: the selected fill and an accent border. The recommended one, while nothing is picked there, on the quote
  // block's surface with its accent edge; its "recommended" word stays at its right. A press picks it (pickable rows).
  optionRow(t, o, q = null, s = null) {
    const press = Boolean(q?.pickable && s);
    const radio = q && (q.pickable || q.inSpec);
    const el = h_flex().id(`specs-opt-${q?.n ?? "x"}-${o.letter}`).flex_none().gap(9).items_start().pr(10).py(6).rounded(6)
      .when(o.picked, (x) => x.pl(11).border_1().border_color(t.accent).bg(t.selected ?? t.surface))
      .when(!o.picked && (o.edge ?? o.recommended), (x) => x.pl(10).border_l(2).border_color(t.accent).bg(t.surface))
      .when(!o.picked && !(o.edge ?? o.recommended), (x) => x.pl(12))
      .when(press, (x) => x.cursor_pointer().when(o.picked && !q.keeps, (y) => y.tooltip("Press again to leave it open")).when(!o.picked, (y) => y.hover((z) => z.bg(t.hover))).on_click((_e, cx) => this.pick(s, q, o.letter, cx)))
      .when(Boolean(radio), (x) => x.child(h_flex().mt(2).size(14).flex_none().rounded_full().border_1().items_center().justify_center()
        .border_color(o.picked ? t.accent : t.input).when(q?.inSpec && !q?.pickable && !o.picked, (y) => y.opacity(0.5))
        .when(o.picked, (y) => y.child(div().size(6).rounded_full().bg(t.accent)))))
      .child(div().flex_none().w(14).text_size(12.5).line_height("18px").font_semibold().text_color(o.picked || o.recommended ? t.foreground : t.muted).child(o.letter))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(12.5).line_height("18px").text_color(q?.inSpec && !q?.pickable && !o.picked ? t.muted : t.foreground).child(o.text))
        .when(Boolean(o.more), (x) => x.child(div().text_size(11.5).line_height("16px").text_color(t.dim).child(o.more))))
      .when(o.recommended, (x) => x.child(div().flex_none().text_size(11.5).line_height("18px").text_color(t.accent).child("recommended")));
    return el;
  }

  settledRow(t, r) {
    return h_flex().flex_none().gap(6).items_start().text_size(12.5).line_height("18px")
      .when(Boolean(r.q), (el) => el.child(div().flex_none().font_semibold().child(r.q)))
      .child(div().flex_1().min_w(0).child(r.answer ? `${r.question} → ${r.answer}` : r.question));
  }

  // A quote under a criterion: a bar at its left (yellow when it's gone), the words under it.
  quoteBlock(t, text, words, state) {
    const warn = state === "gone" || state === "missing";
    return v_flex().flex_none().px(12).py(7).gap(3).rounded(6).bg(t.surface).border_l(2).border_color(warn ? t.working : t.accent)
      .child(div().text_size(12.5).line_height("18px").child(`“${text ?? ""}”`))
      .child(div().text_size(11.5).text_color(warn ? t.working : t.dim).child(words));
  }

  // The told line's box (and the cards-made box): a bold first sentence, the person's words, the rest muted.
  // button: one under the words (the cards-made box's Open on board).
  toldBox(t, lead, asks = [], tail = "", button = null) {
    return v_flex().flex_none().mt(12).px(12).py(9).rounded(8).bg(t.surface).border_1().border_color(t.border).gap(4).text_size(12.5).line_height("18px")
      .child(div().font_semibold().child(lead))
      .children(asks.map((x) => div().text_color(t.foreground).child(`“${x}”`)))
      .when(Boolean(tail), (el) => el.child(div().text_color(t.muted).child(tail)))
      .when(Boolean(button), (el) => el.child(h_flex().pt(4).child(button)));
  }

  // No specs yet.
  specsEmpty(t, def) {
    if (this.specs.length) return this.quiet(t, "Choose a spec on the left.");
    return v_flex().flex_none().max_w(640).gap(12).pt(16)
      .child(div().text_size(17).font_semibold().child(`No specs in ${def.name} yet`))
      .child(div().text_size(13).line_height("20px").child("A spec shapes a new feature before it's built. An agent reads the decisions, the documents and the code, asks you the real choices in its terminal, and writes one spec with acceptance criteria and slices."))
      .child(div().text_size(13).line_height("20px").text_color(t.muted).child("Nothing is built from it until you accept it; then each slice becomes a card on the board."))
      .when(Boolean(this.specError), (el) => el.child(this.quiet(t, `herdr-ws-spec answered: ${this.specError}`)))
      .child(h_flex().child(this.button(t, "specs-start-spec", "Start a spec…", (cx) => this.startSpec(cx), { solid: true, act: true })));
  }

  // --- a document (state 10) ---

  docDetail(t, def, d) {
    const out = [];
    out.push(this.head(t, d.name, docSub(d, { name: def.name, docsDir: this.docInfo?.folder ?? this.status?.docsDir, workspace: this.workspace }),
      [this.button(t, `specs-doc-open-${docKey(d)}`, "Open document", (cx) => this.openFile(d.file, cx), { tip: tilde(d.file) })]));
    if (d.missing) out.push(div().pt(10).child(this.quiet(t, `${d.why ?? "It isn't there"}. Its quotes are gone; a renamed file is listed under its new name, under Not quoted yet.`)));
    if (d.isText === false) out.push(div().pt(10).child(this.quiet(t, "It isn't a text file, so its quotes can't be checked. Put a text copy (.md or .txt) beside it and quote that.")));
    const cards = [];
    for (const q of d.quotedBy ?? []) {
      const sp = this.specs.find((x) => x.id === q.spec);
      const show = sp ? this.specShows[specKey(sp)] : null;
      const quotes = Array.isArray(q.quotes) ? quotedQuotes(q) : docQuotes(show, d.name);
      out.push(this.section(t, `Quoted by ${q.title ?? sp?.title ?? q.spec}`, quotedRight(q, sp?.status ?? null),
        quotes.length ? quotes.map((x) => this.quoteBlock(t, x.text, x.words, x.state)) : [this.quiet(t, show ? "No quote of it in the spec now." : "Reading…")]));
      const made = Array.isArray(d.cards) ? d.cards.filter((c) => c.spec === q.spec).map((c) => c.id) : (show?.slices ?? []).map((x) => x.card).filter(Boolean);
      made.sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
      if (made.length) cards.push(this.fact(t, made.length === 1 ? "Card" : "Cards", `${listWords(made)}, through ${q.title ?? sp?.title ?? q.spec}`));
    }
    if (!(d.quotedBy ?? []).length) out.push(this.section(t, "Quoted by", null, [this.quiet(t, "No spec quotes it yet. Pick it under Documents in Start a spec.")]));
    if (cards.length) out.push(this.section(t, "Built on it", null, cards));
    out.push(div().pt(14).child(this.quiet(t, "The file is read as it is. Each quote is checked against its text whenever a spec is read, and again within a minute of the file changing.")));
    return out;
  }

  // No documents yet.
  docsEmpty(t, def) {
    if ((this.docs ?? []).length) return this.quiet(t, "Choose a document on the left.");
    const folder = tilde(this.docInfo?.folder ?? this.status?.docsDir ?? "");
    return v_flex().flex_none().max_w(640).gap(12).pt(16)
      .child(div().text_size(17).font_semibold().child(`No documents in ${def.name} yet`))
      .child(div().text_size(13).line_height("20px").child("Documents are what a spec rests on: a PRD, a brief, notes from a call. A spec quotes them word for word under its criteria, and Specs says when a quoted line is no longer there."))
      .child(div().text_size(13).line_height("20px").text_color(t.muted).child(`Add documents… copies the files you pick into ${folder || `${def.name}'s documents folder`}, so a later edit to the original doesn't change what a spec rests on.`))
      .when(Boolean(this.docError), (el) => el.child(this.quiet(t, `herdr-ws-spec answered: ${this.docError}`)))
      .child(h_flex().child(this.button(t, "specs-add-docs", this.busy === "add-docs" ? "Adding…" : "Add documents…", (cx) => this.addDocs(cx), { solid: true, act: true })));
  }

  // --- a map (the Maps tab) ---

  // A picked map: Archify's strip when it can't open it (not installed, being installed, a broken HERDR_ARCHIFY_DIR:
  // Install Archify there, never a raw error, F5) or Archify's refusal with Open JSON; the head (Open in browser
  // filled, Open plain, Update map, Open JSON); its components with their decisions and specs; its drilldowns.
  // A map that can't be read: why, with Open file (F2).
  mapDetail(t, def, m) {
    const key = mapKey(m);
    const out = [];
    const es = engineState(this.engine, { busy: this.busy === "install" });
    const ready = es.state === "installed";
    const msg = this.mapMsg[key] ?? null;
    const openJson = (id, label = "Open JSON") => this.button(t, id, label, (cx) => this.openFile(m.file, cx), { tip: tilde(m.file) });
    if (m.group === "unreadable") {
      out.push(this.head(t, m.title || key, mapSub(m, { name: def.name }), [openJson(`specs-m-file-${key}`, "Open file")]));
      out.pinned = out.length;
      out.push(div().pt(14).text_size(13).line_height("20px").child(`It can't be read: ${m.why ?? "it isn't an Archify architecture map"}.`));
      out.push(div().pt(8).child(this.quiet(t, "Every other map lists and opens as usual. Once the file reads as an Archify architecture map (schema_version 1, diagram_type \"architecture\", components), it lists here again.")));
      return out;
    }
    if (!ready && es.state !== "unknown") out.push(this.engineStrip(t, `specs-m-engine-${key}`, es), div().h(14));
    else if (msg && !msg.ok) out.push(this.strip(t, "blocked", `specs-m-err-${key}`, `Archify couldn't render ${m.title}`, msg.text, [openJson(`specs-m-errjson-${key}`)]), div().h(14));
    const busy = Boolean(this.busy);
    const need = ready ? null : "Install Archify first";
    const plan = updateMapPlan(m, this.status);
    const where = plan.kind === "repo" ? `on a new ${mapBranch("update", mapStem(m.file))} branch, in a worktree of ${plan.repo.name}` : plan.kind === "folder" ? "on the file in place" : "";
    out.push(this.head(t, m.title, mapSub(m, { name: def.name }), [
      this.button(t, `specs-m-open-${key}`, this.busy === "map-open" ? "Opening…" : "Open in browser", this.guarded((cx) => this.openMap(m, false, cx)),
        { solid: ready, off: !ready || busy, widths: ["Open in browser", "Opening…"], tip: need ?? "Renders it with the decisions stamped on and opens it in your browser" }),
      this.button(t, `specs-m-plain-${key}`, this.busy === "map-plain" ? "Opening…" : "Open plain", this.guarded((cx) => this.openMap(m, true, cx)),
        { off: !ready || busy, widths: ["Open plain", "Opening…"], tip: need ?? "Opens it as Archify draws it, without the decisions" }),
      this.button(t, `specs-m-update-${key}`, this.busy === "update-map" ? "Starting…" : "Update map", this.guarded((cx) => this.mapLaunch("update", m, cx)),
        { act: true, off: !ready || busy || plan.kind === "none", widths: ["Update map", "Starting…"], tip: need ?? (plan.kind === "none" ? plan.why : `Starts an agent that brings it up to date ${where}`) }),
      openJson(`specs-m-json-${key}`),
    ]));
    out.pinned = out.length;
    if (msg?.ok && msg.warnings.length) out.push(v_flex().flex_none().pt(10).gap(2).children(msg.warnings.map((w) => this.quiet(t, `Note: ${w}`))));
    const cw = this.detailDrawn().windows.get("components");
    out.push(this.section(t, "Components", componentsRight(m), [
      this.earlierRow(`specs-c-earlier-${key}`, cw, t, (p) => this.detailPage(p)),
      ...(cw ? drawnOf(componentRows(m), cw) : []).map((c, i) => this.componentEl(t, key, c, i)),
      this.moreRow(`specs-c-more-${key}`, cw, false, t, (p) => this.detailPage(p)),
    ].filter(Boolean)));
    const dr = drillRows(m), dw = this.detailDrawn().windows.get("drills");
    if (dr.length) out.push(this.section(t, "Drills down to", null, [
      this.earlierRow(`specs-dr-earlier-${key}`, dw, t, (p) => this.detailPage(p)),
      ...(dw ? drawnOf(dr, dw) : []).map((d) => {
      const i = dr.indexOf(d);
      const go = d.target && this.maps.some((x) => x.id === d.target);
      return h_flex().id(`specs-m-drill-${key}-${i}`).flex_none().gap(8).items_center().text_size(12.5)
        .when(go, (el) => el.cursor_pointer().hover((s) => s.text_color(t.accent)).tooltip(`Show ${d.target}`).on_click((_e, cx) => this.selectMap(d.target, cx)))
        .child(div().flex_none().font_family(mono()).text_size(12).text_color(t.muted).child(d.component))
        .child(div().flex_none().text_color(t.dim).child("→"))
        .child(div().flex_1().min_w(0).truncate().child(d.target ? `${d.label} · ${d.target}` : `${d.label} · ${d.href} isn't a map Herdr found`));
    }),
      this.moreRow(`specs-dr-more-${key}`, dw, false, t, (p) => this.detailPage(p)),
    ].filter(Boolean)));
    const rendered = tilde(this.mapList?.renderedDir ?? "");
    out.push(div().pt(14).child(this.quiet(t, `Open in browser renders a copy of the map with each part's decisions stamped on${rendered ? ` into ${rendered}` : ""} and opens it; the map file itself never changes.${where ? ` Update map starts an agent (what Start a spec starts with) ${where}.` : ""}`)));
    return out;
  }

  // A component: its label, sublabel and type, Goes against when a decision over it was reviewed so, its sources,
  // then each decision that covers it (a press opens it in Decisions) and each spec whose diagram marks it (in Specs).
  componentEl(t, key, c, i) {
    const tone = (x) => (x === "ok" ? green(t) : x === "err" ? t.blocked : t.working);
    const link = (id, tip, on, dot, mono0, words, wordsTone = null) => h_flex().id(id).flex_none().gap(7).items_center().text_size(12).cursor_pointer()
      .hover((s) => s.bg(t.hover)).rounded(5).px(4).py(1).tooltip(tip).on_click((_e, cx) => on(cx))
      .child(div().size(6).flex_none().rounded(3).bg(dot))
      .child(div().flex_none().font_family(mono()).text_size(11.5).child(mono0))
      .child(div().flex_1().min_w(0).truncate().text_color(wordsTone ?? t.muted).child(words));
    return v_flex().id(`specs-m-c-${key}-${c.id}`).flex_none().gap(4).py(8).when(i > 0, (el) => el.border_t(1).border_color(t.border))
      .when(this.dw > 0, (el) => el.w(this.dw))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_none().text_size(13).font_medium().child(c.label))
        .when(Boolean(c.sub), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(c.sub)))
        .when(!c.sub, (el) => el.child(div().flex_1()))
        .when(c.against, (el) => el.child(div().flex_none().px(6).py(1).rounded(5).border_1().border_color(alpha(t.blocked, "88")).text_size(11.5).text_color(t.blocked).child("Goes against"))))
      .child(c.sources.length
        ? div().text_size(11.5).font_family(mono()).text_color(t.dim).child(c.sources.join("   "))
        : div().text_size(12).text_color(t.dim).child("No sources, so no decision is matched to it"))
      .when(Boolean(c.unmatched), (el) => el.child(div().text_size(12).text_color(t.working).child(c.unmatched)))
      .when(c.sources.length > 0 && !c.decisions.length && !c.unmatched, (el) => el.child(div().text_size(12).text_color(t.dim).child("No decision covers it")))
      .children(c.decisions.map((d) => link(`specs-m-c-${key}-${c.id}-d-${d.id}`, `Open ${d.id} in Decisions`, (cx) => this.openMapDecision(d.id, cx), tone(d.tone), d.id,
        `${d.title}${d.words ? ` · ${d.words}` : ""}`, d.tone === "err" ? t.blocked : null)))
      .children(c.specs.map((s) => link(`specs-m-c-${key}-${c.id}-s-${s.id}`, `Open ${s.id} in Specs`, (cx) => this.openMapSpec(s.id, cx), t.accent, s.id, `spec · ${s.words}`)));
  }

  // A spec's Visual changes section (criterion 11): each diagram beside its spec.md (title; type and what it marks;
  // its file, and the branch it's on until merged) with Open in browser, Refresh visual diff at the section's right;
  // none yet: Visualize changes…; Archify not installed: Open Maps, where it's installed. Null while Archify's state
  // isn't known and there's nothing to list.
  visualSection(t, s, key) {
    const es = engineState(this.engine, { busy: this.busy === "install" });
    const v = visualState(s, es);
    if (v.kind === "unknown") return null;
    const ready = es.state === "installed";
    const busy = Boolean(this.busy);
    const quietBtn = (id, label, busyLabel, fn, tip, off = false) => this.button(t, id, busyLabel ?? label, this.guarded(fn), { quiet: true, act: true, off: busy || off, widths: [label, "Starting…"], tip });
    const branch = s.repo && s.merged !== false && !(s.diagrams ?? []).some((d) => d.branch) ? visualBranch(s.slug || String(s.id).split("/").pop()) : null;
    const where = branch ? ` on a new ${branch} branch in a worktree` : s.repo ? ` on ${(s.diagrams ?? []).find((d) => d.branch)?.branch ?? s.branch ?? "its branch"}` : " beside its spec.md";
    let right = v.right;
    if (v.kind === "list" && v.draw && ready) right = quietBtn(`specs-vis-refresh-${key}`, "Refresh visual diff", this.busy === "visual-refresh" ? "Starting…" : null, (cx) => this.visualLaunch(s, true, cx),
      `Starts an agent that brings these diagrams up to date with the spec${where}`);
    else if (v.kind === "missing" || v.kind === "installing" || (v.kind === "list" && !ready)) right = quietBtn(`specs-vis-maps-${key}`, "Open Maps", null, (cx) => this.setTab("maps", cx), "Maps installs Archify");
    const content = v.rows.map((r, i) => this.diagramEl(t, s, key, r, i, ready));
    if (v.kind === "none") content.push(v_flex().flex_none().gap(8).child(this.quiet(t, v.text))
      .when(v.draw, (el) => el.child(h_flex().child(this.button(t, `specs-vis-make-${key}`, this.busy === "visual-make" ? "Starting…" : "Visualize changes…", this.guarded((cx) => this.visualLaunch(s, false, cx)),
        { act: true, off: busy, widths: ["Visualize changes…", "Starting…"], tip: `Starts an agent (what Start a spec starts with) that draws them${where}` })))));
    else if (v.kind !== "list") content.push(this.quiet(t, v.text));
    else if (!ready) content.push(this.quiet(t, es.state === "installing" ? "Archify is being installed: they open once it's in." : "Opening them needs Archify: Open Maps installs it."));
    return this.section(t, "Visual changes", right, content);
  }

  // One diagram: its title with Open in browser at the right, its type and marks, its file (and branch); after an
  // Open that Archify refused, its words in a red strip with Open JSON (F6). A file that isn't a diagram: why, Open JSON.
  diagramEl(t, s, key, r, i, ready) {
    const msg = this.diagramMsg[`${key}|${r.key}`] ?? null;
    const openJson = (id) => this.button(t, id, "Open JSON", (cx) => this.openFile(r.file, cx), { tip: tilde(r.file) });
    const opening = this.busy === `diagram:${r.key}`;
    const btn = r.problem ? openJson(`specs-vis-bad-${key}-${i}`)
      : this.button(t, `specs-vis-open-${key}-${i}`, opening ? "Opening…" : "Open in browser", this.guarded((cx) => this.openDiagram(s, r, cx)),
        { off: !ready || Boolean(this.busy), widths: ["Open in browser", "Opening…"], tip: ready ? `Renders it with Archify and opens it in your browser` : "Install Archify in Maps first" });
    return v_flex().id(`specs-vis-${key}-${i}`).flex_none().gap(6).py(8).when(i > 0, (el) => el.border_t(1).border_color(t.border))
      .when(this.dw > 0, (el) => el.w(this.dw))
      .child(h_flex().gap(10).items_center()
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().text_size(13).font_medium().truncate().child(r.title))
          .child(div().text_size(12).text_color(r.problem ? t.blocked : t.muted).child(r.line))
          .child(h_flex().gap(8).items_center()
            .child(div().flex_none().font_family(mono()).text_size(11.5).text_color(t.dim).child(r.name))
            .when(Boolean(r.branch), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.working).child(`on ${r.branch}, not merged`)))))
        .child(btn))
      .when(Boolean(msg && !msg.ok && msg.missing), (el) => el.child(this.strip(t, "working", `specs-vis-miss-${key}-${i}`, "Archify isn't installed", "Open Maps to install it, then open the diagram again.", [this.button(t, `specs-vis-miss-maps-${key}-${i}`, "Open Maps", (cx) => this.setTab("maps", cx))])))
      .when(Boolean(msg && !msg.ok && !msg.missing), (el) => el.child(this.strip(t, "blocked", `specs-vis-err-${key}-${i}`, `Archify couldn't render ${r.title}`, `${msg.text}${r.html ? " The page drawn before stays as it was." : ""}`, [openJson(`specs-vis-errjson-${key}-${i}`)])))
      .when(Boolean(msg?.ok && msg.warnings?.length), (el) => el.child(v_flex().gap(2).children(msg.warnings.map((w) => this.quiet(t, `Note: ${w}`)))));
  }

  // Archify can't open a map now: why, and Install Archify (filled) where that helps.
  engineStrip(t, id, es) {
    if (es.state === "installing") return this.strip(t, "working", id, "Installing Archify…", "Open in browser and Open plain wait until it's in.", []);
    if (es.state === "broken") return this.strip(t, "working", id, "HERDR_ARCHIFY_DIR isn't an Archify folder", `${this.engine?.note ?? ""}. ${engineNote(es)}`, []);
    return this.strip(t, "working", id, "Archify isn't installed", this.engineErr ? `Couldn't install it: ${this.engineErr}` : "Open in browser and Open plain draw the map with Archify. Install downloads it from GitHub (about 6 MB) into ~/.herdr/maps.",
      [this.installButton(t, `${id}-install`, true)]);
  }

  // Install Archify: filled where it's the screen's one main button; Installing… and off while one runs (F7).
  installButton(t, id, solid, label = "Install Archify") {
    const installing = this.busy === "install" || Boolean(this.engine?.installing);
    const text = installing ? "Installing…" : this.engineErr ? "Try again" : label;
    return this.button(t, id, text, this.guarded((cx) => this.installEngine(cx)), { solid, off: installing || Boolean(this.busy), widths: [label, "Installing…", "Try again"],
      tip: installing ? "Downloading Archify from GitHub" : "Downloads Archify from GitHub into ~/.herdr/maps" });
  }

  // Nothing picked on the Maps tab: the setup screen (Archify not there), Make a map… (no map yet), or a word.
  mapsEmpty(t, def) {
    const es = engineState(this.engine, { busy: this.busy === "install" });
    if (es.state === "unknown") return this.quiet(t, this.mapError ? `Maps can't be read: ${this.mapError}` : "Reading…");
    if (es.state !== "installed") return this.mapsSetup(t, def, es);
    const real = this.maps.filter((x) => x.group !== "unreadable");
    if (real.length) return this.quiet(t, "Choose a map on the left.");
    const bad = this.maps.length - real.length;
    const plan = makeMapPlan(this.status);
    const dir = tilde(this.mapList?.mapsDir ?? "");
    const where = plan.out
      ? `It writes the maps into ${dir || `${def.name}'s maps folder`}, out of the repos: no branch, no commit.`
      : `It writes each repo's map in its docs/maps, on a new ${mapBranch("make")} branch in a worktree of its own, so main's checkout doesn't change${plan.repos.length > 1 ? `, and an overview of them in ${dir || `${def.name}'s maps folder`}` : ""}. A repo's map lists here once its branch is merged.`;
    return v_flex().flex_none().max_w(640).gap(12).pt(16)
      .child(div().text_size(17).font_semibold().child(`No maps in ${def.name} yet`))
      .child(div().text_size(13).line_height("20px").child("A map draws the system as its parts and how they talk, with the code each part is. Maps lists each part with the decisions that cover it and the specs that change it, and opens the map in your browser with those decisions stamped on."))
      .child(div().text_size(13).line_height("20px").text_color(t.muted).child(where))
      .when(bad > 0, (el) => el.child(this.quiet(t, `${bad} map file${bad === 1 ? " can't" : "s can't"} be read: see Can't be read on the left.`)))
      .when(Boolean(this.mapError), (el) => el.child(this.quiet(t, `herdr-ws-spec answered: ${this.mapError}`)))
      .child(h_flex().child(this.button(t, "specs-make-map", this.busy === "make-map" ? "Starting…" : "Make a map…", this.guarded((cx) => this.mapLaunch("make", null, cx)), { solid: true, act: true, off: Boolean(this.busy) })))
      .child(this.quiet(t, "It starts what Start a spec starts with (the gear's Shapes a spec row), told where Archify is."));
  }

  // Archify isn't there (criterion 6): what Maps is, what Install does, Install Archify (filled); its failure and
  // Try again; Installing… while it runs. A broken HERDR_ARCHIFY_DIR is said instead, with no Install: it would win
  // over the installed copy anyway.
  mapsSetup(t, def, es) {
    const installing = es.state === "installing";
    const errBox = (title, words) => v_flex().flex_none().px(12).py(9).gap(3).rounded(8).border_1().border_color(t.blocked).bg(t.surface).text_size(12.5).line_height("18px")
      .child(div().font_semibold().child(title)).child(div().text_color(t.muted).child(words));
    return v_flex().id("specs-maps-setup").flex_none().max_w(640).gap(12).pt(16)
      .child(div().text_size(17).font_semibold().child("Maps uses Archify"))
      .child(div().text_size(13).line_height("20px").child(`Maps draws ${def.name}'s architecture: its parts, how they talk to each other and which code each part is, with the decisions that cover each part and the specs that change it. Each map opens as an interactive page in your browser.`))
      .child(div().text_size(13).line_height("20px").text_color(t.muted).child("Archify (tt-a1i/archify, Apache-2.0) draws them. Install Archify downloads its release from GitHub (about 6 MB), checks its digest and keeps it in ~/.herdr/maps/archify for every workspace; it runs with Node. Nothing goes into ~/.agents/skills, and nothing runs npm."))
      .when(es.state === "broken", (el) => el.child(errBox("HERDR_ARCHIFY_DIR isn't an Archify folder", `${this.engine?.note ?? ""}. ${engineNote(es)}`)))
      .when(es.state !== "broken" && Boolean(this.engineErr) && !installing, (el) => el.child(errBox("Couldn't install Archify", this.engineErr)))
      .when(es.state !== "broken", (el) => el.child(h_flex().child(this.installButton(t, "specs-install-archify", true))))
      .child(this.quiet(t, installing ? "Downloading it from GitHub and checking its digest. The maps list here once it's in." : `herdr-ws-spec map engine install does the same from a terminal.`));
  }

  // The gear's Maps section: the Archify engine row (criterion 9): its state, version and source, Install while
  // it's missing, Uninstall only for Herdr's own copy, asked once in a strip in its place.
  engineSection(t, stack) {
    const es = engineState(this.engine, { busy: this.busy === "install" });
    const lines = [{ text: engineNote(es) }];
    if (this.engineErr && es.state === "missing") lines.push({ text: `Couldn't install it: ${this.engineErr}`, tone: "blocked" });
    const buttons = [];
    if (es.state === "missing" || (es.state === "installing" && !this.engine?.installed)) buttons.push(this.installButton(t, "specs-gear-archify-install", false, "Install"));
    if (es.uninstall && this.armed?.kind !== "uninstall") buttons.push(this.button(t, "specs-gear-archify-uninstall", "Uninstall",
      this.guarded((cx) => { this.armed = { kind: "uninstall", at: Date.now() }; cx.notify(); }), { tone: "blocked", off: Boolean(this.busy), tip: `Removes ${tilde(es.path ?? "")}` }));
    const right = v_flex().flex_1().min_w(0).gap(4)
      .child(div().text_size(12.5).pt(stack ? 0 : 4).text_color(es.state === "broken" ? t.blocked : t.foreground).child(es.line))
      .when(Boolean(es.path) && es.state !== "missing", (el) => el.child(div().text_size(12).font_family(mono()).text_color(t.muted).truncate().tooltip(String(es.path)).child(tilde(es.path))))
      .children(lines.filter((x) => x.text).map((x) => div().text_size(12).line_height("18px").text_color(x.tone ? t[x.tone] : t.dim).child(x.text)))
      .when(buttons.length > 0, (el) => el.child(h_flex().pt(4).gap(8).children(buttons)));
    const row = (stack
      ? v_flex().flex_none().gap(6).child(div().text_size(12.5).font_medium().child("Archify engine")).child(right)
      : h_flex().flex_none().gap(12).items_start().child(div().w(140).flex_none().pt(4).text_size(12.5).font_medium().child("Archify engine")).child(right))
      .when(this.dw > 0, (el) => el.w(this.dw));
    const content = [row];
    if (this.armed?.kind === "uninstall") {
      const pair = (id, text, fn, el) => el.id(id).h(28).px(11).flex_none().items_center().rounded(7).text_size(12).cursor_pointer()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        // The second half of a double-click lands here: not an answer.
        .on_click((_e, cx) => { if (!this.busy && !tooSoon(this.armed?.at)) fn(cx); }).child(text);
      content.push(this.strip(t, "blocked", "specs-gear-archify-ask", "Uninstall Archify?",
        `Removes ${tilde(es.path ?? "")}. Maps can't open a map until Archify is installed again; the maps themselves stay.`,
        [pair("specs-gear-archify-yes", this.busy === "uninstall" ? "Uninstalling…" : "Uninstall", (cx) => this.uninstallEngine(cx), h_flex().bg(t.blocked).text_color(t.solid_foreground).font_medium().hover((x) => x.opacity(0.88))),
          pair("specs-gear-archify-no", "Keep it", (cx) => { this.armed = null; cx.notify(); }, h_flex().border_1().border_color(t.input).text_color(t.foreground).hover((x) => x.bg(t.hover)))]));
    }
    return this.section(t, "Maps", "Archify, for every workspace", content).when(this.dw > 0, (el) => el.w(this.dw));
  }

  fact(t, label, value) {
    return h_flex().flex_none().gap(10).text_size(12.5).items_start()
      .child(div().w(110).flex_none().text_color(t.dim).child(label))
      .child(div().flex_1().min_w(0).child(value));
  }

  para(t, p, muted, prefix = "") {
    const text = `${prefix}${plain(p.text)}`;
    return p.kind === "li"
      ? h_flex().flex_none().gap(7).items_start().text_size(12.5).line_height("19px").text_color(muted ? t.muted : t.foreground).child(div().flex_none().child("•")).child(div().flex_1().min_w(0).child(text))
      : div().flex_none().text_size(13).line_height("20px").text_color(muted ? t.muted : t.foreground).child(text);
  }

  // Where decisions are read from (states 6, 16, 19): a row per repo, then the workspace's own.
  whereSection(t, def) {
    const rows = whereRows(this.status, this.decisions);
    return this.section(t, "Where decisions are read from", this.button(t, "specs-folders", "Change folders", (cx) => this.openFile(`${def.dir}/workspace.jsonc`, cx), { quiet: true, tip: "Opens workspace.jsonc" }), [
      ...rows.map((r) => h_flex().flex_none().gap(10).py(2).text_size(12.5).items_center()
        .child(div().w(130).flex_none().truncate().child(r.name))
        .child(div().w(120).flex_none().truncate().text_color(t.muted).when(r.name !== "Out of the repos" || !r.folder.startsWith("in "), (el) => el.font_family(mono()).text_size(12)).child(r.folder))
        .child(div().flex_1().min_w(0).truncate().text_color(r.bad ? t.blocked : t.muted).tooltip(r.what).child(r.what))),
    ]);
  }

  // The Agent picker beside a starting step: the dialogs' own (AgentPicker), its trigger and its
  // chips in a Popup, so its tooltip, a press on it while open and the pick's saving are theirs.
  pickerButton(t) {
    return this.picker ? this.picker.popup(t, "specs-pick") : div();
  }

  // State 6: no decision files anywhere.
  firstScreen(t, def) {
    return v_flex().flex_none().max_w(640).gap(12).pt(16)
      .child(div().text_size(17).font_semibold().child(`No decisions in ${def.name} yet`))
      .child(div().text_size(13).line_height("20px").child(`A decision is a choice that rules out an alternative someone would reasonably pick later: one database, a generated client. Agents started in ${def.name} get every decision in force and are told to check them before planning.`))
      .child(div().text_size(13).line_height("20px").text_color(t.muted).child("Most projects have made some already, written down only in guides, rules and the code."))
      .child(h_flex().gap(8).items_center()
        .child(this.button(t, "specs-find", this.busy === "find" ? "Starting…" : "Find the decisions already made", (cx) => this.startStep("find", cx), { solid: true, off: Boolean(this.busy), act: true }))
        .child(this.pickerButton(t)))
      .child(this.quiet(t, startLine("find", this.status)))
      .child(this.whereSection(t, def))
      .child(h_flex().pt(12).child(this.button(t, "specs-record", "Record a decision…", () => this.openDialog("record"), { act: true })));
  }

  // State 19: decisions found, none (or few) say which files they cover.
  foundScreen(t, def) {
    const c = this.status?.counts ?? {};
    const n = total(c);
    const ws = this.decisions.some((d) => d.checkout === "workspace");
    const from = ws ? `${shortDir(this.status?.dir, this.status)} in ${def.name}'s folder` : `${def.name}'s repos`;
    const tmpl = this.list?.template ? ` ${this.list.template} isn't a decision; new ones follow it.` : "";
    return v_flex().flex_none().max_w(640).gap(12).pt(16)
      .child(div().text_size(17).font_semibold().child(`${n} decision${n === 1 ? "" : "s"} found in ${def.name}`))
      .child(div().text_size(13).line_height("20px").child(`Read as they are from ${from}: ${countWords(c)}.${tmpl}`))
      .child(div().text_size(13).line_height("20px").text_color(t.muted).child(`${this.decisions.some((d) => (d.covers ?? []).length) ? "Most" : "None"} of them ${this.decisions.some((d) => (d.covers ?? []).length) ? "don't say" : "says"} which files ${this.decisions.some((d) => (d.covers ?? []).length) ? "they cover" : "it covers"}. Their titles already reach every agent started in ${def.name}, but herdr-ws-spec check never names them and no review checks a change against them.`))
      .child(h_flex().gap(8).items_center()
        .child(this.button(t, "specs-covers", this.busy === "covers" ? "Starting…" : "Work out what each covers", (cx) => this.startStep("covers", cx), { solid: true, off: Boolean(this.busy), act: true }))
        .child(this.pickerButton(t)))
      .child(this.quiet(t, startLine("covers", this.status, this.decisions)))
      .child(this.whereSection(t, def));
  }

  // States 18 and 28: Specs is off for this workspace.
  offScreen(t, def) {
    const st = this.status;
    this.dw = this.width > 0 ? Math.min(600, this.width - 48) : 0;
    if (st?.why === "master") return v_flex().flex_1().items_center().justify_center().text_color(t.dim).child("Specs is off: it's experimental. Turn it on in Settings > Experimental.");
    const already = alreadyLine(this.offCount);
    const keep = this.keep ?? "in";
    const chip = (id, label, on, fn) => h_flex().id(id).h(26).px(11).flex_none().items_center().rounded(13).text_size(12).cursor_pointer()
      .border_1().border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_color(on ? t.foreground : t.muted)
      .on_click((_e, cx) => { fn(); cx.notify(); }).child(label);
    const tick = h_flex().id("specs-review-box").size(16).flex_none().items_center().justify_center().rounded(4).border_1().cursor_pointer()
      .border_color(this.review ? t.accent : t.input).bg(this.review ? t.accent : t.background).text_color(t.accent_foreground).text_size(11)
      .on_click((_e, cx) => { this.review = !this.review; this.offPicked = { ...this.offPicked, review: this.review }; cx.notify(); }).child(this.review ? "✓" : "");
    return v_flex().id("specs-off").flex_1().min_h(0).overflow_y_scrollbar().items_center().py(40).px(24)
      .child(v_flex().w_full().max_w(600).gap(14)
        .child(div().text_size(17).font_semibold().child(`Specs is off for ${def.name}`))
        .child(div().text_size(13).line_height("20px").child(`Turning it on gives every agent started in ${def.name} the decisions that cover its work, and one line telling it to check them before planning. Reviews of changes in ${def.name}'s repos then answer Follows or Goes against for each decision a change touches.`))
        .when(Boolean(already), (el) => el.child(div().text_size(13).line_height("20px").text_color(t.muted).child(already.text)))
        .when(this.error !== null && this.error !== undefined, (el) => el.child(this.strip(t, "blocked", "specs-off-error", this.error, null, [])))
        .child(v_flex().gap(6)
          .child(h_flex().gap(12).items_center()
            .child(div().w(140).flex_none().text_size(12.5).child("Keep new decisions"))
            .child(h_flex().gap(6)
              .child(chip("specs-keep-in", "In the repos", keep === "in", () => { this.keep = "in"; this.offPicked = { ...this.offPicked, keep: "in" }; }))
              .child(chip("specs-keep-out", `Out, in ${def.name}'s folder`, keep === "out", () => { this.keep = "out"; this.offPicked = { ...this.offPicked, keep: "out" }; }))))
          .child(div().pl(152).child(this.quiet(t, keepLine(keep, def.name)))))
        .child(st?.reviewedBy
          ? this.quiet(t, `Pull requests in ${def.name} are already reviewed against decisions by its automation ${st.reviewedBy}, so no second review is added.`)
          : h_flex().gap(10).items_start().px(12).py(10).rounded(8).border_1().border_color(t.border).bg(t.surface)
            .child(tick)
            .child(v_flex().flex_1().min_w(0).gap(4)
              .child(div().id("specs-review-label").font_semibold().text_size(12.5).cursor_pointer().on_click((_e, cx) => { this.review = !this.review; this.offPicked = { ...this.offPicked, review: this.review }; cx.notify(); })
                .child("Also review each new pull request against the decisions"))
              .child(this.quiet(t, st?.review?.exists
                ? `Switches ${def.name}'s automation decisions-review on again (it's kept in Automations, switched off). It costs one reviewer run for each pull request that changes files a decision covers; one that touches none starts nothing.`
                : `Adds the automation decisions-review to ${def.name}'s Automations, where it can be switched off. It costs one reviewer run for each pull request that changes files a decision covers; one that touches none starts nothing.`))
              .child(this.quiet(t, featureOn("automations")
                ? "Herdr asks you to allow its check once it's added. Until you do, it doesn't run."
                : "Automations are off in Settings > Features, so it won't run until they're on; Herdr then asks you to allow its check."))))
        .child(h_flex().child(this.button(t, "specs-turn-on", this.busy === "on" ? "Turning on…" : `Turn on for ${def.name}`, this.guarded((cx) => this.turnOn(cx)), { solid: true, off: Boolean(this.busy) })))
        .child(this.quiet(t, st?.kept
          ? `It turns ${def.name}'s decisions block back on, with the choices it had (Who accepts and the folders as before). Settings > Experimental turns Specs off in every workspace.`
          : `It adds a decisions block to ${def.name}'s workspace.jsonc. Settings > Experimental turns Specs off in every workspace.`)));
  }

  // --- the pane beside a terminal (state 5) ---

  // The agent's terminal in this pane's tab: { address, cwd, name }.
  besideAgent() {
    const tab = props()?.tab;
    const ps = panes().filter((p) => p.tab === tab && p.terminal);
    const p = ps.find((x) => x.program?.agent || x.status) ?? ps[0] ?? null;
    if (!p) return null;
    const term = terminals().find((x) => x.address === p.terminal || x.id === p.terminal) ?? null;
    return { address: term?.address ?? p.terminal, cwd: p.cwd, name: p.program?.name ?? whoName(p.app) ?? "the agent" };
  }

  // The beside pane reads when it opens, when the agent or its folder changes, and on Refresh: a pane
  // can't tell whether it's in front, so nothing on a timer.
  besideTick(cx) {
    const ag = this.besideAgent();
    const k = ag ? `${ag.address}|${ag.cwd}` : "";
    if (k !== this.besideKey) {
      this.besideKey = k;
      this.checkAt = Date.now();
      if (!ag?.cwd || !this.workspace) { this.check = { decisions: [], card: null }; cx.notify(); return; }
      cx.spawn(async (cx) => {
        // As that terminal's agent (--terminal), so its card's decisions come too.
        const r = await exec(bin(), ["check", "--diff", "--terminal", String(ag.address ?? ""), "--workspace", this.workspace, "--json"], { cwd: ag.cwd, timeout: 60000 }).catch(() => null);
        let j = null;
        try { j = JSON.parse(String(r?.stdout ?? "")); } catch {}
        this.check = j ?? { decisions: [], card: null, error: cliError(r) };
        const rows = besideRows(this.check);
        const first = rows.changing[0] ?? rows.card?.rows[0] ?? null;
        if (!this.besideSel || ![...rows.changing, ...(rows.card?.rows ?? [])].some((d) => d.id === this.besideSel)) this.besideSel = first?.id ?? null;
        await this.besideShow(cx);
        cx.notify();
      });
    }
  }

  async besideShow(cx) {
    const id = this.besideSel;
    if (!id || this.shows[id]) return;
    const r = await cli(this.workspace, ["show", id, "--no-scan"]);
    if (r.json) this.shows[id] = r.json;
    cx.notify();
  }

  besidePane(t) {
    const ag = this.besideAgent();
    const rows = besideRows(this.check);
    const item = (d) => {
      const on = d.id === this.besideSel;
      const tone = d.group === "agent" || d.status === "proposed" ? t.working : d.status === "deferred" ? t.idle : green(t);
      return v_flex().id(`specs-b-${d.id}`).flex_none().px(9).py(7).gap(2).rounded(7).cursor_pointer()
        .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => { this.besideSel = d.id; cx.spawn(async (cx) => this.besideShow(cx)); cx.notify(); })
        .child(h_flex().gap(7).items_center().child(div().size(7).flex_none().rounded(4).bg(tone)).child(div().flex_1().min_w(0).truncate().font_medium().child(d.title ?? d.id)))
        .child(h_flex().pl(14).gap(5).min_w(0).text_size(11.5).text_color(t.dim)
          .child(div().flex_none().font_family(mono()).text_size(11).child(d.id)).child(div().flex_none().child("·"))
          .child(div().flex_1().min_w(0).truncate().child(besideMeta(d))));
    };
    const sel = [...rows.changing, ...(rows.card?.rows ?? [])].find((d) => d.id === this.besideSel) ?? null;
    const s = sel ? this.shows[sel.id] : null;
    const lead = textParts(s?.text ?? "").find((p) => p.title === null);
    const head = (title, n) => h_flex().h(24).flex_none().items_center().text_size(11.5).text_color(t.dim).child(div().flex_1().child(title)).child(div().child(String(n)));
    const body = [];
    if (!this.check) body.push(this.quiet(t, "Reading…"));
    // A workspace.jsonc that doesn't parse isn't "off": its words (the gear stays, for its strip).
    else if (this.check.on === false && this.check.why === "jsonc") body.push(this.quiet(t, String(this.check.message ?? "Its workspace.jsonc has a mistake.")));
    else if (this.check.on === false) body.push(this.quiet(t, this.check.why === "master" ? "Specs is off: it's experimental. Turn it on in Settings > Experimental." : "Specs is off for this workspace."));
    else {
      body.push(head(`Cover what ${ag?.name ?? "the agent"} is changing`, rows.changing.length));
      if (rows.changing.length) body.push(...rows.changing.map(item));
      else body.push(this.quiet(t, this.check.error ? `Couldn't check: ${this.check.error}` : "No decision covers the files it has changed so far."));
      if (rows.card) { body.push(div().h(10), head(`Named on card ${rows.card.id}`, rows.card.rows.length)); body.push(...rows.card.rows.map(item)); }
      if (sel) body.push(this.section(t, sel.title ?? sel.id, null, (lead?.paras ?? []).slice(0, 3).map((p) => this.para(t, p, false))));
    }
    return v_flex().size_full().min_h(0)
      .child(h_flex().h(34).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border).text_size(12)
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(`Decisions for ${ag?.name ?? "this agent"}`))
        .child(this.refreshButton(t))
        // No gear where Specs is off (its off line shows instead), as the off screen has none.
        .when(Boolean(this.check) && (this.check.on !== false || this.check.why === "jsonc"), (el) => el.child(this.gearButton(t)))
        .child(div().id("specs-all").flex_none().text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => this.viaSwitcher(() => run(`ws-switcher.show/specs/${this.workspace}`, {}), cx)).child("All decisions")))
      .when(Boolean(this.notice), (el) => el.child(div().flex_none().px(12).pt(8).text_size(12).text_color(t.muted).child(this.notice)))
      .child(v_flex().id("specs-beside").flex_1().min_h(0).overflow_y_scrollbar().px(10).py(10).gap(1).children(body));
  }
}
