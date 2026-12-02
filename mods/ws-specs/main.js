// Specs: a workspace's architectural decisions, and (later builds) its specs and maps. Build 1
// has one tab, Decisions: which decisions are in force, which wait for you, and did any change go
// against one. The list is on the left, grouped by what needs you (viewfacts.js GROUPS); the
// selected decision is on the right: its strip when something is wrong or left to do (one filled
// button, there), its head with the plain buttons, its text, what it covers, Checked in reviews,
// Not reviewed yet, Built on it. A status line under both says the workspace, its repos, how many
// are in force and who accepts.
//
// It reads and writes only through herdr-ws-spec (`<args> --workspace <id> --json`): status, list,
// show, scan, check, on, accept, decline, reopen, seen (Keep it), covers and send-back. It opens
// files in Files (shared "workspaces.files.open"), its own dialogs (dialogs.js: Record, Replace,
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
// Off: Settings > Features' "specs" is the master (the view isn't offered at all); a workspace
// without a "decisions" block shows the screen that turns it on (state 18, 28), which counts the
// decision files already in the repos once when it opens (status --count), and reads nothing
// more until it's shown again or the block appears.
//
// Who reads by itself: only the layout's screen, while it's the one shown and its window visible:
// the list every 30 s, the worktree scan ("Not reviewed yet") once a minute. A tab, pane or beside
// copy can't tell whether it's in front, so it reads when it opens, after its own presses, when
// the workspace's decisions folder changes (and its window is visible), and on Refresh. Every
// copy reads again on a change in ~/.herdr/workspaces/<id>/decisions/ or workspace.jsonc. Buttons
// that need the switcher (Files, the board, Specs full size) say "Show the sidebar to do this" when
// it isn't running, and ask nothing.

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, settings, shared, setShared, props, home, appHome, watchFolder, readTextFile, notify, checking, window, openOverlay, closeOverlay, panes, terminals, run } from "herdr";
import { exec } from "./posix.js";
import { renderDialog, initDialog, openRecord, openReplace, openAsk, AgentPicker } from "./dialogs.js";
import { startFind, startCovers } from "./launch.js";
import {
  groupsOf, decisionsOf, keyOf, rowOf, firstPick, startScreen, subLine, coversTitle, textParts, plain, latestReviews, reviewCount, against,
  toldNow, toldState, who, whoName, when, clock, ago, statusLine, whereRows, alreadyLine, keepLine, onArgs, startLine, countWords, total, listWords,
  ownBranch, byLatest, filePlace, prProps, switcherAway, AWAY, detailSig, branchStrip, prWords, sendBackError, dropWords, branchPr, prNumber, besideRows, besideMeta, tooSoon, actionArgs, cliError, againstStrip, shortDir,
} from "./viewfacts.js";

const bin = () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-spec`;
const workspacesDir = () => `${home()}/.herdr/workspaces`;
const defOf = (id) => (shared("workspaces.defs") ?? []).find((d) => d.id === id) ?? null;
const featureOn = (key) => shared("workspaces.settings")?.features?.[key] !== false;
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
  return { code: r.code, json, error: cliError(r), r };
}

// A file opened in Files (the switcher's sidebar copy opens it beside the shown terminal).
function openInFiles(path, line = null) {
  const now = Date.now(), queue = shared("workspaces.files.open");
  const ask = { path, isDir: false, line, on: null, placement: "beside", id: `${now}-specs-${Math.random().toString(36).slice(2, 8)}`, at: now };
  setShared("workspaces.files.open", [...(Array.isArray(queue) ? queue : []).filter((a) => a && typeof a === "object" && now - (a.at ?? 0) < 15000), ask].slice(-64));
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
    this.follow = Boolean(props()?.screen);
    this.beside = !this.follow && Boolean(props()?.beside);
    this.workspace = (this.follow ? null : props()?.workspace) ?? shared("workspaces.active") ?? null;
    this.showing = !this.follow;
    this.query = InputState.new({ value: "", placeholder: "Filter…" });
    this.query.on("change", (_e, cx) => cx.notify());
    this.reset();
    if (checking()) return;
    if (this.showing && !this.beside) this.load(cx, { scan: true });
    cx.spawn(async (cx) => {
      for (;;) {
        // Only what Specs reads in the workspace's folder: decisions/ (reviews.jsonl, told.jsonl,
        // .seen.json and, by default, its decisions) and workspace.jsonc (the block). Cards, notes,
        // runs and the brief change all day and aren't Specs' business.
        let paths;
        try { paths = await watchFolder(this.follow ? workspacesDir() : `${workspacesDir()}/${this.workspace}`); }
        catch { return; } // the layout's screen reads again every LIST_EVERY anyway; the others have Refresh
        const dir = `${workspacesDir()}/${this.workspace}`;
        const own = this.status?.dir && String(this.status.dir).startsWith(home() + "/") ? String(this.status.dir).replace(/\/+$/, "") : null;
        const ours = (p) => String(p).startsWith(`${dir}/decisions/`) || p === `${dir}/decisions` || p === `${dir}/workspace.jsonc` || (own && (p === own || String(p).startsWith(own + "/")));
        if (!this.workspace || !Array.isArray(paths) || !paths.some(ours)) continue;
        this.dirtyAt = Date.now();
      }
    });
    // On a timer, not in render: a task started while rendering never gets to run.
    cx.timer.every(400, (cx) => this.tick(cx));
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
    this.scanned = null;     // scan's notReviewed
    this.prs = {};           // id -> { number, state } for a decision's own branch
    this.opened = new Set(); // groups opened past their first rows
    this.busy = null;        // what's running: "load", an action's name
    this.error = null;       // what went wrong last, over the detail
    this.loadedAt = 0;
    this.scanAt = 0;
    this.pressAt = 0;        // the last press on a guarded button
    this.changedAt = 0;      // the detail last changed under the pointer
    this.screen = null;      // "first" | "found" | null: the starting step, with nothing selected
    this.keep = null;        // the off screen's Keep new decisions chip ("in" | "out")
    this.review = true;      // the off screen's review box
    this.offCount = null;    // status --count's answer, once per opening
    this.picker = null;      // the Agent picker beside a starting step (dialogs.js AgentPicker), made with a cx
    this.loadError = null;   // status or list couldn't be read: its words, with Try again
    this.notice = null;      // a quiet word in place ("Show the sidebar to do this"), gone on the next press
    this.armed = null;       // { kind: "uncover" | "path", key, glob?, at }: a drop asked once
    this.listOnly = false;   // narrow: "← Decisions" was pressed; the list stays until a row is picked
    this.sig = "";           // detailSig of the selected decision as last drawn
    this.check = null;       // the beside pane's check answer
    this.besideSel = null;
    this.gen = (this.gen ?? 0) + 1;
    this.query?.set_value("");
  }

  tick(cx) {
    if (this.beside) return this.besideTick(cx);
    const scr = shared("workspaces.screen") ?? null;
    const showing = !this.follow || (scr?.screen === "specs" && (scr.ws ?? null) === (shared("workspaces.active") ?? null));
    const back = showing && !this.showing;
    this.showing = showing;
    const ws = this.follow ? shared("workspaces.active") ?? null : this.workspace;
    if (ws !== this.workspace) { this.workspace = ws; this.reset(); if (showing) this.load(cx, { scan: true }); cx.notify(); return; }
    if (!showing || !this.workspace) return;
    // The Agent picker reads settings, the preset and the agents' model lists: made only where it's
    // drawn (a starting step's screen, Specs on), never for a screen that's off or not shown.
    if (this.screen && !this.sel && this.status?.on && featureOn("specs") && (!this.picker || this.picker.workspace !== this.workspace)) this.picker = new AgentPicker(this.workspace, cx);
    const seen = window()?.visible !== false;
    if (back) { this.offCount = null; this.load(cx, { scan: true }); return; }
    // The bell's row for a decision: select it (shared "workspaces.specs.open", taken once). Only the
    // layout's screen takes it: the bell shows that one, and a tab behind others mustn't swallow it.
    const open = this.follow ? shared("workspaces.specs.open") ?? null : null;
    if (open?.workspace === this.workspace && open.at !== this.openAt && Date.now() - open.at < 15000) {
      this.openAt = open.at;
      setShared("workspaces.specs.open", null);
      if (open.id) this.select(open.id, cx);
      this.load(cx, { scan: true });
    }
    // A pull request opened from here (or anywhere) for a decision's own branch: its row says so.
    const pr = shared("workspaces.pr.opened") ?? null;
    if (pr?.at && pr.at !== this.prSeen) {
      this.prSeen = pr.at;
      const d = this.decisions.find((x) => x.branch && x.branch === pr.branch);
      const n = prNumber(pr.url);
      if (d && n) { this.prs[d.id] = { number: n, state: "OPEN", url: pr.url, readAt: Date.now() }; this.noteChange(); cx.notify(); }
    }
    const alert = JSON.stringify(shared("workspaces.specs.alert")?.[this.workspace] ?? null);
    if (alert !== this.alertSeen) { const first = this.alertSeen === undefined; this.alertSeen = alert; if (!first) this.load(cx); }
    // Turned on or off for this workspace (its workspace.jsonc's decisions block): read again.
    const on = defOf(this.workspace)?.specs === true;
    if (on !== this.specsOn) { const first = this.specsOn === undefined; this.specsOn = on; if (!first) { this.offCount = null; this.load(cx, { scan: true }); return; } }
    if (this.busy) return;
    // A change in the decisions folder or workspace.jsonc: read again, while the window is seen.
    if (this.dirtyAt && seen && Date.now() - this.dirtyAt > 300) { this.dirtyAt = 0; this.load(cx); return; }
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
    cx.spawn(async (cx) => {
      const st = await cli(ws, ["status", ...(this.offCount === null ? ["--count"] : [])]);
      if (gen !== this.gen) return;
      // No answer (no Node, a timeout): a state of its own with Try again, never the off screen.
      if (!st.json) { this.loadError = st.error ?? "herdr-ws-spec gave no answer"; cx.notify(); return; }
      this.loadError = null;
      this.status = st.json;
      if (this.offCount === null) this.offCount = st.json.defaultCounts ?? [];
      if (this.keep === null) this.keep = st.json.keep === "out" ? "out" : "in";
      if (!st.json.on) { this.list = null; this.decisions = []; cx.notify(); return; }
      const ls = await cli(ws, ["list"]);
      if (gen !== this.gen) return;
      if (!ls.json) { this.loadError = `the list: ${ls.error ?? "no answer"}`; cx.notify(); return; }
      const before = JSON.stringify(this.decisions.map((d) => [keyOf(d), d.group, d.status]));
      this.list = ls.json;
      this.decisions = decisionsOf(ls.json);
      if (JSON.stringify(this.decisions.map((d) => [keyOf(d), d.group, d.status])) !== before) this.changedAt = Date.now();
      this.screen = startScreen(this.decisions);
      // Nothing picked by hand yet: the first row, unless a starting step's screen shows instead.
      // Narrow, after "← Decisions": the list stays, nothing is picked for it.
      if (this.listOnly) this.sel = null;
      else if (!this.picked || !this.decisions.some((d) => keyOf(d) === this.sel)) this.sel = firstPick(this.decisions, this.picked ? this.sel : null, this.screen);
      cx.notify();
      await this.fetchShow(cx, gen);
      await this.fetchExtra(cx, gen);
      if (scan) this.scan(cx);
    });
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
    const d = this.selected();
    const s = d ? this.shows[keyOf(d)] ?? (d.id ? this.extra[d.id] : null) : null;
    const sig = detailSig(d, s, d?.id ? this.prs[d.id] : null);
    if (sig !== this.sig) { this.sig = sig; this.changedAt = Date.now(); }
  }

  // A button that needs the switcher's sidebar copy: done when it's there, else said in place.
  viaSwitcher(fn, cx) {
    if (away()) { this.notice = AWAY; cx?.notify(); return false; }
    this.notice = null;
    fn();
    return true;
  }
  openFile(path, cx) { return this.viaSwitcher(() => openInFiles(path), cx); }

  // Read everything again, the scan too (the Refresh button of a tab, pane or beside copy).
  refresh(cx) {
    if (this.beside) { this.besideKey = null; this.shows = {}; this.besideTick(cx); return; }
    this.shows = {};
    this.extra = {};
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
    this.busy = "drop";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        for (const g of globs) {
          const r = await cli(this.workspace, ["covers", "--drop", d.id, g, ...(d.file ? ["--at", d.file] : [])]);
          if (r.error) { this.error = r.error; break; }
        }
        setShared("workspaces.specs.changed", { workspace: this.workspace, at: Date.now() });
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
        await (step === "find" ? startFind : startCovers)({ workspace: this.workspace, pick: this.picker?.pick ?? null, status: this.status });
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
    cx.notify();
    const ws = this.workspace;
    cx.spawn(async (cx) => {
      try {
        const r = await cli(ws, onArgs({ keep: this.keep ?? "in", review: this.review, reviewedBy: this.status?.reviewedBy ?? null }));
        if (r.json?.error === "jsonc" || r.code === 3) {
          const file = r.json?.file ?? `${defOf(ws)?.dir}/workspace.jsonc`;
          const shown = !away();
          if (shown) openInFiles(file);
          this.error = `${defOf(ws)?.name ?? ws}'s workspace.jsonc has a mistake, so nothing was written. ${shown ? "It's open in Files" : `Fix ${tilde(file)}`}${shown ? ": fix it" : ""}, then press Turn on again.`;
          return;
        }
        if (r.error) { this.error = `Couldn't turn Specs on: ${r.error}`; return; }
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

  // Open a pull request… for a decision accepted on its own branch: ws-changes' dialog, filled from it.
  openPr(d) {
    const text = this.shows[keyOf(d)]?.text ?? "";
    openOverlay({ mod: "ws-changes", kind: "dialog", width: 640, height: 620, modal: true, props: prProps(d, text, this.workspace) });
  }

  // --- drawing ---

  render(cx) {
    if (this.dialog) return renderDialog(this, props(), cx);
    const t = theme();
    const shell = v_flex().id("specs").size_full().min_h(0).bg(t.canvas).text_size(13).text_color(t.foreground)
      .on_size_change((size, cx) => { const w = size.width / (Number(settings().zoom) > 0 ? Number(settings().zoom) : 1); if (w !== this.width) { this.width = w; cx.notify(); } })
      .when(this.follow, (el) => el.track_focus(this.handle));
    if (this.beside) return shell.child(this.besidePane(t));
    if (this.follow && (shared("workspaces.active") ?? null) !== this.workspace) return shell;
    const def = defOf(this.workspace);
    if (!def) return shell.items_center().justify_center().text_color(t.dim)
      .child(this.workspace ? "This workspace is gone." : "Specs belong to a workspace: choose one in the switcher to see its decisions.");
    if (!featureOn("specs")) return shell.items_center().justify_center().text_color(t.dim).child("Specs is off in Settings > Features.");
    const st = this.status;
    // herdr-ws-spec can't be read (no Node, a timeout): say so, with Try again; never the off screen.
    // Whatever the last status said: an off screen mustn't stay up as if it had just been read.
    if (this.loadError) return shell.items_center().justify_center().gap(10).px(24)
      .child(div().text_size(14).font_medium().child("Specs can't be read"))
      .child(div().max_w(560).text_center().text_size(12.5).text_color(t.muted).child(`herdr-ws-spec answered: ${this.loadError}. It needs Node 20 or newer on the PATH.`))
      .child(this.button(t, "specs-retry", "Try again", (cx) => { this.loadError = null; this.offCount = null; this.load(cx, { scan: true }); cx.notify(); }));
    if (!st) return shell.items_center().justify_center().text_color(t.dim).child("Reading…");
    if (!st.on) return shell.child(this.offScreen(t, def)).child(this.statusBar(t));
    const narrow = this.width > 0 && this.width < NARROW;
    return shell
      // A drop asked once goes on any other click or key (the pair's own presses stop here).
      .on_mouse_down("left", (_e, cx) => this.disarm(cx))
      .on_key_down((e, cx) => { if (!this.armed) return; this.disarm(cx); if (e.key === "escape") cx.stop_propagation(); })
      .child(h_flex().flex_1().min_h(0).items_stretch()
        .when(!narrow || !this.sel, (el) => el.child(this.listPane(t, narrow)))
        .when(!narrow || Boolean(this.sel), (el) => el.child(this.detailPane(t, def, narrow))))
      .child(this.statusBar(t));
  }

  statusBar(t) {
    return h_flex().h(26).flex_none().px(12).gap(8).items_center().border_t(1).border_color(t.border).bg(t.chrome).text_size(11.5).text_color(t.dim)
      .child(div().flex_1().min_w(0).truncate().child(statusLine(this.status, this.decisions)))
      .when(Boolean(this.scanning), (el) => el.child(div().flex_none().child("Looking at the worktrees…")));
  }

  // A button: plain (bordered), quiet (no border), solid (the one filled), danger tone.
  button(t, id, text, action, { solid = false, quiet = false, tip = null, off = false, tone = null } = {}) {
    const el = h_flex().id(id).h(28).px(11).gap(6).flex_none().items_center().rounded(7).text_size(12)
      .when(!off, (el) => el.cursor_pointer())
      .when(solid, (el) => el.bg(t.solid).text_color(t.solid_foreground).font_medium().when(!off, (x) => x.hover((s) => s.opacity(0.88))))
      .when(!solid && !quiet, (el) => el.border_1().border_color(t.input).text_color(tone ? t[tone] : t.foreground).when(!off, (x) => x.hover((s) => s.bg(t.hover))))
      .when(quiet, (el) => el.text_color(t.muted).when(!off, (x) => x.hover((s) => s.bg(t.hover).text_color(t.foreground))))
      .when(off, (el) => el.opacity(0.5))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => { if (!off) action(cx); })
      .child(text);
    el.estW = 24 + Math.ceil(String(text).length * 7); // its rough width, for strip() and head()
    return el;
  }

  // The list: Filter and + New, the Decisions tab, the groups.
  listPane(t, narrow) {
    const alert = shared("workspaces.specs.alert")?.[this.workspace] ?? null;
    const ctx = this.rowCtx();
    const groups = groupsOf(this.decisions, { q: this.query.value(), open: this.opened, sel: this.sel, ctx });
    const rows = [];
    for (const g of groups) {
      rows.push(h_flex().h(30).flex_none().px(8).pt(8).items_center().text_size(11.5).text_color(t.dim)
        .child(div().flex_1().child(g.title)).child(div().flex_none().child(String(g.total))));
      for (const d of g.rows) rows.push(this.row(t, d, ctx));
      if (g.more) rows.push(div().id(`specs-more-${g.key}`).flex_none().px(8).py(4).text_size(11.5).text_color(t.dim).cursor_pointer()
        .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.opened.add(g.key); cx.notify(); }).child(`${g.more} more`));
    }
    if (!groups.length) rows.push(div().px(8).py(10).text_size(12).text_color(t.dim)
      .child(this.query.value().trim() ? "No decisions like that." : "No decisions yet"));
    const search = h_flex().id("specs-filter").flex_1().min_w(0).h(28).px(9).gap(7).items_center().rounded(7).border_1().border_color(t.input).bg(t.background)
      .on_key_down((e, cx) => { if (e.key === "escape" && this.query.value()) { this.query.set_value(""); cx.stop_propagation(); cx.notify(); } })
      .child(svg("mods/workspace-chrome/search.svg").size(12).flex_none().text_color(t.dim))
      .child(Input.new(this.query).flex_1().min_w(0).text_size(12).text_color(t.foreground));
    return v_flex().flex_none().min_h(0).border_r(1).border_color(t.border).bg(t.canvas)
      .when(!narrow, (el) => el.w(290)).when(narrow, (el) => el.flex_1())
      .child(h_flex().flex_none().px(10).pt(10).pb(6).gap(8).items_center()
        .child(search)
        .when(!this.follow, (el) => el.child(this.refreshButton(t)))
        .child(this.button(t, "specs-new", "+ New", (cx) => this.openDialog("record"), { tip: "Record a decision: describe it, an agent writes it as Proposed" })))
      .child(h_flex().flex_none().px(10).pb(4).gap(4).items_center()
        // Build 1 has one tab; Specs, Docs and Maps come with later builds.
        .child(h_flex().id("specs-tab-decisions").h(26).px(10).gap(6).items_center().rounded(7).bg(t.raised).border_1().border_color(t.border)
          .text_size(12.5).font_medium().child("Decisions")
          .when(Number(alert?.against) > 0, (el) => el.child(div().size(6).rounded(3).bg(t.blocked)))))
      .child(v_flex().id("specs-list").flex_1().min_h(0).overflow_y_scrollbar().px(6).pb(10).gap(1).children(rows));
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
    const key = keyOf(d), on = key === this.sel;
    const r = rowOf(d, ctx);
    const dot = { ok: green(t), work: t.working, err: t.blocked, idle: t.idle }[r.tone] ?? t.idle;
    return v_flex().id(`specs-row-${key}`).flex_none().px(9).py(7).gap(2).rounded(7).cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => this.select(key, cx))
      .child(h_flex().gap(7).items_center()
        .child(div().size(7).flex_none().rounded(4).bg(dot))
        .child(div().flex_1().min_w(0).truncate().font_medium().child(d.title || key)))
      .child(h_flex().pl(14).gap(5).min_w(0).text_size(11.5).text_color(t.dim)
        .child(div().flex_none().font_family(mono()).text_size(11).child(r.line))
        .child(div().flex_none().child("·"))
        .child(div().flex_1().min_w(0).truncate().tooltip(r.meta).child(r.meta)));
  }

  // --- the detail ---

  // Inside the detail's scroll area a row has no definite width of its own, so a strip and the head
  // get the pane's (this.dw, from its size): the words take what the buttons leave, and the buttons
  // go under the words when that would be under 340 px (stacked: est is their rough width).
  strip(t, tone, id, title, body, buttons = []) {
    const c = t[tone] ?? t.accent;
    const est = estWidth(buttons);
    const stack = buttons.length > 0 && this.dw > 0 && this.dw - 30 - est < 340;
    const words = div().min_w(0)
      .child(div().font_semibold().text_size(13).child(title))
      .when(Boolean(body), (el) => el.child(div().pt(3).text_size(12.5).line_height("18px").text_color(t.muted).child(body)));
    const box = (stack ? v_flex().items_start() : h_flex().items_center()).id(id).flex_none().px(14).py(11).gap(stack ? 10 : 14).rounded(8).border_1().border_color(alpha(c, "66")).bg(alpha(c, "14"))
      .when(this.dw > 0, (el) => el.w(this.dw));
    return box.child(stack || !(this.dw > 0) ? words.when(!stack, (el) => el.flex_1()) : words.w(Math.max(200, this.dw - 30 - 14 - est)))
      .when(buttons.length > 0, (el) => el.child(h_flex().flex_none().gap(8).children(buttons)));
  }

  // A section: its title with words (or a quiet button) at the right, then its rows.
  section(t, title, right, content) {
    return v_flex().flex_none().pt(14).mt(14).gap(8).border_t(1).border_color(t.border)
      .child(h_flex().gap(8).items_center().text_size(11.5).text_color(t.dim)
        .child(div().flex_1().child(title)).when(Boolean(right), (el) => el.child(typeof right === "string" ? div().flex_none().child(right) : right)))
      .children(content);
  }

  chip(t, text) {
    return div().flex_none().px(6).py(1).rounded(5).border_1().border_color(t.border).bg(t.background).font_family(mono()).text_size(12).child(text);
  }

  quiet(t, text) { return div().text_size(12).line_height("18px").text_color(t.dim).child(text); }

  detailPane(t, def, narrow) {
    // The pane's inner width, for strips and the head (22px padding each side).
    this.dw = this.width > 0 ? Math.max(0, this.width - (narrow ? 0 : 290) - 44) : 0;
    const body = [];
    if (this.error) body.push(h_flex().flex_none().mb(12).px(12).py(8).gap(10).items_center().rounded(8).border_1().border_color(t.blocked).bg(t.surface).text_size(12)
      .child(div().flex_1().min_w(0).child(this.error))
      .child(this.button(t, "specs-error-ok", "OK", (cx) => { this.error = null; cx.notify(); })));
    if (this.status?.configError) body.push(this.strip(t, "working", "specs-config", `${def.name}'s decisions block has a mistake`,
      `${this.status.configError}. Specs works with the defaults until it's fixed.`,
      [this.button(t, "specs-config-open", "Open workspace.jsonc", (cx) => this.openFile(`${def.dir}/workspace.jsonc`, cx))]));
    for (const h of this.list?.herdrJsonError ?? []) body.push(this.strip(t, "working", `specs-hj-${h.file}`, `${tilde(h.file)} can't be read`,
      `${h.why}. No paths from it are used, and nothing writes to it until it's fixed.`, [this.button(t, `specs-hj-open-${h.file}`, "Open file", (cx) => this.openFile(h.file, cx))]));
    if (this.notice) body.push(div().flex_none().mb(10).text_size(12).text_color(t.muted).child(this.notice));
    const d = this.selected();
    if (narrow && d) body.push(div().id("specs-back").flex_none().mb(10).text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { this.sel = null; this.picked = true; this.listOnly = true; this.armed = null; cx.notify(); }).child("← Decisions"));
    if (!d) body.push(this.screen === "found" ? this.foundScreen(t, def) : this.screen === "first" ? this.firstScreen(t, def) : this.quiet(t, "Choose a decision on the left."));
    else body.push(...this.detail(t, def, d));
    return v_flex().id(`specs-detail-${this.sel ?? "none"}`).flex_1().min_w(0).min_h(0).overflow_y_scrollbar().px(22).py(18).children(body);
  }

  // The head: title, sub line, plain buttons at the right.
  head(t, title, sub, buttons) {
    const est = estWidth(buttons);
    // The buttons go under the title rather than squeeze it below 260 px (est: their rough width).
    const stack = buttons.length > 0 && this.dw > 0 && this.dw - 14 - est < 260;
    const titleW = this.dw > 0 && !stack ? Math.max(200, this.dw - 14 - est) : 0;
    return (stack ? v_flex().items_start() : h_flex().items_start()).flex_none().gap(stack ? 10 : 14)
      .when(this.dw > 0, (el) => el.w(this.dw))
      .child(v_flex().min_w(0).gap(4).when(titleW > 0, (el) => el.w(titleW)).when(!titleW, (el) => el.flex_1())
        .child(div().text_size(17).font_semibold().child(title))
        // The id in mono, then the rest in words ("api/ADR-0003 · In force since 20 Nov · accepted by you").
        .child(h_flex().gap(5).items_start().text_size(12).text_color(t.muted)
          .child(div().flex_none().font_family(mono()).child(String(sub).split(" · ")[0]))
          .when(String(sub).includes(" · "), (el) => el.child(div().flex_1().min_w(0).child(`· ${String(sub).split(" · ").slice(1).join(" · ")}`)))))
      .child(h_flex().flex_none().gap(8).children(buttons));
  }

  detail(t, def, d) {
    const s = this.shows[keyOf(d)] ?? null;
    const key = keyOf(d);
    const B = (id, text, fn, o) => this.button(t, `specs-${id}-${key}`, this.busy === id ? `${text}…` : text, this.guarded(fn), o);
    const openFile = () => this.button(t, `specs-open-${key}`, "Open file", (cx) => this.openFile(d.file, cx), { quiet: true, tip: tilde(d.file) });
    const out = [];

    if (d.group === "unreadable") {
      out.push(this.strip(t, "working", "specs-bad", "This file can't be read as a decision",
        `${d.why ?? "It doesn't parse"}. Agents aren't given it and reviews don't check it until it's fixed.`,
        [this.button(t, `specs-bad-open-${key}`, "Open file", (cx) => this.openFile(d.file, cx), { solid: true })]));
      out.push(div().h(14));
      out.push(this.head(t, d.title, filePlace(d.file, this.status?.repos ?? [], home()), []));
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

    // The strip that says what's wrong or left to do holds the one filled button.
    // Who made the change: the agent of the card the review names (its agent: line, else its terminal's).
    const card = a?.card ? this.cards[a.card] : null;
    const sendTo = card?.agent ? whoName(card.agent) : card?.terminal ? whoName(terminals().find((x) => x.address === card.terminal)?.app ?? null) : null;
    if (a) {
      const w = againstStrip(a, d);
      strips.push(this.strip(t, "blocked", "specs-against", w.title, `${w.body} ${w.tail}`, [
        this.button(t, `specs-replace-${key}`, "Propose a replacement…", () => this.openDialog("replace", d)),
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
      const proposed = real.filter((x) => (x.proposedCovers ?? []).length || (x.covers ?? []).length).length;
      const waiting = real.filter((x) => x.group === "paths").length;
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

    // The head's own buttons: plain, unless nothing above holds the one filled button.
    const filled = strips.length === 0 || (d.group === "paths" && !a && !gone) || d.group === "agent";
    switch (d.group) {
      case "paths": {
        // Leave it uncovered drops the agent's proposals, which can't be put back: the first press
        // turns the pair into Cancel and "Drop N paths" (filled in blocked).
        const n = (d.proposedCovers ?? []).length;
        const armed = this.armed?.kind === "uncover" && this.armed.key === key;
        const pair = (id, text, fn, el) => el.id(`specs-${id}-${key}`).h(28).px(11).flex_none().items_center().rounded(7).text_size(12).cursor_pointer()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          // The second half of a double-click lands here: not an answer.
          .on_click((_e, cx) => { if (!this.busy && !tooSoon(this.armed?.at)) fn(cx); }).child(text);
        if (armed) buttons.push(openFile(),
          pair("drop-cancel", "Cancel", (cx) => { this.armed = null; cx.notify(); }, h_flex().border_1().border_color(t.input).text_color(t.muted).hover((x) => x.bg(t.hover).text_color(t.foreground))),
          pair("drop-yes", this.busy === "drop" ? "Dropping…" : dropWords(n), (cx) => this.dropAll(d, cx), h_flex().bg(t.blocked).text_color(t.solid_foreground).font_medium().hover((x) => x.opacity(0.88))));
        else buttons.push(openFile(),
          this.button(t, `specs-drop-${key}`, "Leave it uncovered", this.guarded((cx) => { this.armed = { kind: "uncover", key, at: Date.now() }; cx.notify(); }), { tip: "Drop every path proposed for it" }),
          B("accept-paths", "Accept these paths", (cx) => this.act("accept-paths", d, cx), { solid: true }));
        break;
      }
      case "agent":
        buttons.push(openFile(), B("reopen", "Reopen", (cx) => this.act("reopen", d, cx), { tip: "Back to Proposed" }),
          B("keep", "Keep it", (cx) => this.act("keep", d, cx), { solid: filled }));
        break;
      case "waiting":
        buttons.push(B("decline", "Decline", (cx) => this.act("decline", d, cx), { quiet: true }),
          this.button(t, `specs-ask-${key}`, "Ask for changes", () => this.openDialog("ask", d), { tip: `Keeps it Proposed; ${whoName(d.proposed_by) ?? "its agent"} is told what to change` }),
          B("accept", "Accept decision", (cx) => this.act("accept", d, cx), { solid: filled && !revising && !gone }));
        break;
      case "branch":
        buttons.push(openFile(), B("reopen", "Reopen", (cx) => this.act("reopen", d, cx)));
        break;
      case "inForce": case "deferred":
        buttons.push(openFile());
        if (!a) buttons.push(this.button(t, `specs-replace-${key}`, "Replace…", () => this.openDialog("replace", d)));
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
    out.push(this.head(t, d.title, subLine(d), buttons));

    // The told line (states 22, 23): what was answered and where it went.
    if (told.length) {
      const first = told[0];
      const asks = told.filter((x) => x.what === "changes" && x.said);
      const st = toldState(lastTold);
      const verb = lastTold.what === "reopen" ? "You reopened it" : lastTold.what === "against" ? "You sent the change back" : "You asked for changes";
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
        ? `In ${def.name} the agent may accept a new decision that replaces nothing. Reopen puts it back to Proposed.`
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

    // Covers, or the proposed paths (state 20).
    if (d.group === "paths") {
      const by = d.proposedCovers?.[0] ?? null;
      out.push(this.section(t, `Proposed paths${d.repo ? `, in ${d.repo}` : ""}`, by ? `${whoName(by.by) ?? "an agent"} · ${ago(by.at)}` : null, [
        ...(d.proposedCovers ?? []).map((p) => {
          // A path's × asks once too: it becomes "Drop" (blocked) until another press or key.
          const on = this.armed?.kind === "path" && this.armed.key === key && this.armed.glob === p.glob;
          return h_flex().flex_none().gap(10).items_center()
            .child(this.chip(t, p.glob))
            .child(div().flex_1().min_w(0).text_size(12).text_color(t.muted).truncate().tooltip(p.why ?? "").child(p.why ?? ""))
            .child(on
              ? div().id(`specs-dropone-${key}-${p.glob}`).flex_none().px(8).py(2).rounded(5).bg(t.blocked).text_color(t.solid_foreground).text_size(11.5).cursor_pointer()
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click((_e, cx) => { if (!this.busy && !tooSoon(this.armed?.at)) this.act("drop-one", d, cx, ["covers", "--drop", d.id, p.glob, ...(d.file ? ["--at", d.file] : [])]); })
                .child(this.busy === "drop-one" ? "Dropping…" : "Drop")
              : div().id(`specs-drop-${key}-${p.glob}`).flex_none().px(6).rounded(5).text_color(t.dim).cursor_pointer().hover((x) => x.bg(t.hover).text_color(t.foreground))
                .tooltip("Drop this path").on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click(this.guarded((cx) => { this.armed = { kind: "path", key, glob: p.glob, at: Date.now() }; cx.notify(); })).child("×"));
        }),
        this.quiet(t, "Agents changing these files will be shown this decision, and reviews will check changes to them against it."),
      ]));
      const nothing = this.decisions.filter((x) => x.group === "nothing");
      if (nothing.length) out.push(this.section(t, "A decision that covers nothing", null, [this.quiet(t,
        `Its title still reaches every agent, and an agent can still be pointed at it by a card. No check names it and no review checks against it. ${nothing[0].id} is one: the agent found no code for it.`)]));
    } else if ((d.covers ?? []).length || (d.proposedCovers ?? []).length) {
      const globs = (d.covers ?? []).length ? d.covers : d.proposedCovers.map((p) => p.glob);
      out.push(this.section(t, coversTitle(d), d.status === "accepted" && d.group !== "branch" ? "Agents changing these files are shown this decision" : null,
        [h_flex().flex_wrap().gap(6).children(globs.map((g) => this.chip(t, g)))]));
    } else if (d.group === "inForce" || d.group === "nothing") {
      out.push(this.section(t, "Covers", null, [this.quiet(t, "Nothing yet. Its title reaches every agent, but no check names it and no review checks a change against it.")]));
    }

    // Checked in reviews, and what nobody reviewed yet.
    const nr = [...(s?.notReviewed ?? []), ...(this.scanned ?? []).filter((x) => x.id === d.id)];
    const seenNr = new Set();
    const notReviewed = nr.filter((x) => { const k = `${x.branch}|${x.worktree}`; if (seenNr.has(k)) return false; seenNr.add(k); return true; });
    if (reviews.length || notReviewed.length) {
      const { earlier } = latestReviews(reviews);
      out.push(this.section(t, "Checked in reviews", reviewCount(reviews), [
        ...reviews.map((r, i) => v_flex().flex_none().gap(3).when(earlier.has(r), (el) => el.opacity(0.6))
          .child(h_flex().gap(10).items_center()
            .child(div().flex_none().px(6).py(1).rounded(5).border_1().text_size(11.5)
              .border_color(alpha(r.verdict === "against" ? t.blocked : green(t), "88")).text_color(r.verdict === "against" ? t.blocked : green(t))
              .child(r.verdict === "against" ? "Goes against" : "Follows"))
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).child([r.pr != null ? `PR #${r.pr}` : r.branch ?? "", r.card ? `${r.card}${this.cards[r.card]?.title ? ` ${this.cards[r.card].title}` : ""}` : ""].filter(Boolean).join(" · ")))
            .child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${whoName(r.by) ?? r.by ?? ""} · ${when(r.at)}${earlier.has(r) ? " · earlier" : ""}`)))
          .when(Boolean(r.said), (el) => el.child(div().pl(2).text_size(12).text_color(t.muted).child(`“${r.said}”`)))),
        ...notReviewed.map((x) => this.quiet(t, `Not reviewed yet: ${x.branch}${x.card ? ` (${x.card})` : ""} changes ${listWords((x.files ?? []).slice(0, 3))}${(x.files ?? []).length > 3 ? ` and ${x.files.length - 3} more` : ""}.`)),
      ]));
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
    const replaced = d.replaces ? this.decisions.find((x) => x.id === d.replaces) : null;
    if (cards.length || (replaced && d.status !== "proposed")) {
      out.push(this.section(t, d.group === "agent" ? "Already built on it" : "Built on it", d.group === "agent" ? "Reopening does not undo this" : null, [
        ...(cards.length ? [this.fact(t, cards.length === 1 ? "Card" : "Cards", cards.map((c) => `${c.id}${cards.length === 1 && c.title ? ` ${c.title}` : ""}${cards.length === 1 && c.status ? ` · ${c.status}` : ""}`).join(", "))] : []),
        ...(replaced && d.status !== "proposed" ? [this.fact(t, "Replaced", `${replaced.id} ${replaced.title}`)] : []),
      ]));
    }
    return out;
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
        .child(this.button(t, "specs-find", this.busy === "find" ? "Starting…" : "Find the decisions already made", (cx) => this.startStep("find", cx), { solid: true, off: Boolean(this.busy) }))
        .child(this.pickerButton(t)))
      .child(this.quiet(t, startLine("find", this.status)))
      .child(this.whereSection(t, def))
      .child(h_flex().pt(12).child(this.button(t, "specs-record", "Record a decision…", () => this.openDialog("record"))));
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
        .child(this.button(t, "specs-covers", this.busy === "covers" ? "Starting…" : "Work out what each covers", (cx) => this.startStep("covers", cx), { solid: true, off: Boolean(this.busy) }))
        .child(this.pickerButton(t)))
      .child(this.quiet(t, startLine("covers", this.status, this.decisions)))
      .child(this.whereSection(t, def));
  }

  // States 18 and 28: Specs is off for this workspace.
  offScreen(t, def) {
    const st = this.status;
    this.dw = this.width > 0 ? Math.min(600, this.width - 48) : 0;
    if (st?.why === "master") return v_flex().flex_1().items_center().justify_center().text_color(t.dim).child("Specs is off in Settings > Features.");
    const already = alreadyLine(this.offCount);
    const keep = this.keep ?? "in";
    const chip = (id, label, on, fn) => h_flex().id(id).h(26).px(11).flex_none().items_center().rounded(13).text_size(12).cursor_pointer()
      .border_1().border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_color(on ? t.foreground : t.muted)
      .on_click((_e, cx) => { fn(); cx.notify(); }).child(label);
    const tick = h_flex().id("specs-review-box").size(16).flex_none().items_center().justify_center().rounded(4).border_1().cursor_pointer()
      .border_color(this.review ? t.accent : t.input).bg(this.review ? t.accent : t.background).text_color(t.accent_foreground).text_size(11)
      .on_click((_e, cx) => { this.review = !this.review; cx.notify(); }).child(this.review ? "✓" : "");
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
              .child(chip("specs-keep-in", "In the repos", keep === "in", () => { this.keep = "in"; }))
              .child(chip("specs-keep-out", `Out, in ${def.name}'s folder`, keep === "out", () => { this.keep = "out"; }))))
          .child(div().pl(152).child(this.quiet(t, keepLine(keep, def.name)))))
        .child(st?.reviewedBy
          ? this.quiet(t, `Pull requests in ${def.name} are already reviewed against decisions by its automation ${st.reviewedBy}, so no second review is added.`)
          : h_flex().gap(10).items_start().px(12).py(10).rounded(8).border_1().border_color(t.border).bg(t.surface)
            .child(tick)
            .child(v_flex().flex_1().min_w(0).gap(4)
              .child(div().id("specs-review-label").font_semibold().text_size(12.5).cursor_pointer().on_click((_e, cx) => { this.review = !this.review; cx.notify(); })
                .child("Also review each new pull request against the decisions"))
              .child(this.quiet(t, `Adds the automation decisions-review to ${def.name}'s Automations, where it can be switched off. It costs one reviewer run for each pull request that changes files a decision covers; one that touches none starts nothing.`))
              .child(this.quiet(t, featureOn("automations")
                ? "Herdr asks you to allow its check once it's added. Until you do, it doesn't run."
                : "Automations are off in Settings > Features, so it won't run until they're on; Herdr then asks you to allow its check."))))
        .child(h_flex().child(this.button(t, "specs-turn-on", this.busy === "on" ? "Turning on…" : `Turn on for ${def.name}`, this.guarded((cx) => this.turnOn(cx)), { solid: true, off: Boolean(this.busy) })))
        .child(this.quiet(t, `It adds a decisions block to ${def.name}'s workspace.jsonc. Settings > Features turns Specs off in every workspace.`)));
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
    else if (this.check.on === false) body.push(this.quiet(t, "Specs is off for this workspace."));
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
        .child(div().id("specs-all").flex_none().text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => this.viaSwitcher(() => run(`ws-switcher.show/specs/${this.workspace}`, {}), cx)).child("All decisions")))
      .when(Boolean(this.notice), (el) => el.child(div().flex_none().px(12).pt(8).text_size(12).text_color(t.muted).child(this.notice)))
      .child(v_flex().id("specs-beside").flex_1().min_h(0).overflow_y_scrollbar().px(10).py(10).gap(1).children(body));
  }
}
