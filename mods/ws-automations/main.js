// Automations: what a workspace runs by itself. A dialog that the sidebar
// footer's Automations row opens, with props { workspace }. Each row has a switch
// that turns the automation on or off at once; a run that's working or waiting
// on you shows in its row, and its Stop (two clicks) closes the run's tab.
//
// An automation is ~/.herdr/workspaces/<id>/automations/<name>.md: front matter
// (description, when, agent, model, effort, folder, check, card, enabled), then
// its prompt. One for every workspace is ~/.herdr/automations/<name>.md, the same
// file plus `off:` (the workspaces it's off in); the list shows the workspace's
// own first, then those, as agent presets are shown. A workspace's own of the same
// name replaces a global one there. This screen writes the files. The switcher's runner
// (mods/ws-switcher/automations.js) reads them, starts the runs, and publishes
// both in shared "workspaces.automations" and "workspaces.automation.runs". Run
// now asks it through "workspaces.automation.run", because a dialog's tasks end
// when it closes.
//
// Describe it: you say what you want in words, and an agent's CLI drafts every field
// (drafter.js: claude, codex, agy or pi, as Settings > Automations' Drafter says, with no
// tools and a fixed answer shape). The draft fills the editor unsaved, and you read it before
// Create or Save. On a saved automation the same box changes it ("make it hourly"). The fields
// themselves are folded under Details.
//
// It runs an agent with a prompt, or (run: shell) a script with no agent: the body is then a
// script, run by bash, zsh or sh in its folder, with what set it off as $HERDR_… variables.
// Try it beside the script runs it here and now; Preview runs only the check and shows what a
// run would get (the prompt filled in, or the script and its variables), starting nothing.
// With secret_env (as the runner read the saved file), both run the check or script under
// herdr-ws-secret as the runner does (check.js), so it gets its variables and what it prints comes
// back redacted; Preview lists each such variable by its secret's name, never a value.
//
// A check (check.js) is a shell command the runner runs first: nothing starts
// unless it prints something. It's shown in "What it does" whenever there is one,
// since Herdr runs it by itself, and Try it under Details runs it here and now.
// The runner runs only a check and a script you've allowed. Create and Save allow what they
// write (shared "workspaces.automation.allow" { workspace, name, check, script }, set before
// the file is written); one that came another way shows Allow this check (or script). A toast
// about one automation opens the screen on it (props.pick, from the switcher); opened with no
// props (a toast about several, a key), it goes to an automation that's waiting to be allowed.
// Pause, in the header, holds everything this workspace's automations would start by themselves: for an hour,
// until the morning or until Resume, which takes its place with the pause's end. It writes the workspace's pause
// file (pausefacts.js) and no automation's, so each switch stays as it is; Run now still starts one.
// A shell run's Log opens History on it (through the bell's "open" ask, which the switcher drains).
//
// Account (Details, an agent run whose agent is Claude, Codex or Antigravity with more than one account in
// Settings > Accounts, or one already chosen): Default (its preset's account, else the agent's default), then
// each account (herdr-ws-account list --cached, read when the screen opens); writes `account:` (pinfacts.js).
// A chosen account that's gone shows marked "not in Settings > Accounts"; a signed-out one says so. It's a
// field like Model: Save writes it and allows only what Save always allows. A run held because its account
// needs a sign-in shows "needs sign-in" with Open Accounts (Settings > Accounts, through the bell's "open" ask).

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, TextareaState, Textarea, Popup, ScrollHandle } from "gpui-base";
import { theme, shared, setShared, props, closeOverlay, home, appHome, checking, readTextFile, writeTextFile, notify, agents, terminals, run, knownAgents, window } from "herdr";
import { exec } from "./posix.js";
import { parseWhen, describe, nextAt, shortTime } from "./when.js";
import { KNOBS, words, programOf, knobsIn, configModels, listable, keptModels, listModels, shownModels, knobsText, SHORT_LIST, typeahead, markSegments } from "./knobs.js";
import { runCheck, runShellScript, checkEnv } from "./check.js";
import { LOG_FILE, readState, seenLines, withLines, write as writeSeen } from "./putawayfacts.js";
import { runWord, splitFront, fieldValue, withFrontFields, switched, normCheck, normScript, parseDuration, formatDuration, effectiveTimeout, effectiveNotify, SHELLS, canOnce } from "./autofacts.js";
import { DRAFTER_NAMES, DRAFT_MODEL, DRAFT_TIMEOUT, SCHEMA, GUIDE, buildDraftCommand, parseDraftOutput, pickDrafters } from "./drafter.js";
import { automationSetting, parseSettings, SETTINGS_FILE, platformWords, featureOn } from "./settingsfacts.js";
import { accountAgent, accountValue, accountChoices, showAccounts } from "./pinfacts.js";
import { lookWord, soonAfter, tryLimit, scriptStops, followersLine, allowAsk, allowParts, carrySource, staleParts } from "./lookfacts.js";
import * as fs from "fs/promises";
import { moreLine, earlierLine, pressMore, pressEarlier } from "./longlistfacts.js";
import { autosDraw, autoKey } from "./autolistfacts.js";
import { modelsDraw } from "./modellistfacts.js";
import { PAUSE_FILE, readPause, pauseText, pausedNow, inPause, pauseTo, resumeNow, lookFrom, pauseChoices, endTime, pausedWords } from "./pausefacts.js";
// The system's trash by its name: the Recycle Bin on Windows, the Trash elsewhere.
const trashName = () => (window()?.platform === "windows" ? "Recycle Bin" : "Trash");

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
// The first Esc or × with something typed or changed and not saved says this (in `working`); a second Esc or × closes.
const LEAVE_ASK = { esc: "Press Esc again to close and drop what you typed.", x: "Click × again to close and drop what you typed." };
// The same question before a run's Go to or Log leaves the screen (leaveAsk "go:<run id>" or "log:<run id>").
const GO_ASK = "Click again to go there and drop what you typed.";
// Delete's and Stop's question: a press on its pair this soon after the one that asked is the
// rest of a double-click, so it's ignored (the second click lands on Cancel or Keep running).
const SECOND_PRESS_MS = 500;
// Thrown when the file a rename would move changed on disk since it was opened: Save's "changed" case.
const CHANGED = new Error("it changed on disk");
// The switcher's sidebar copy says it's there every 5 s; missing or older than 15 s, it's away, and an ask
// for it (Log's "open") would wait for nobody.
const switcherHere = () => Date.now() - (shared("workspaces.switcher.alive")?.at ?? 0) < 15000;
const AWAY = "Show the sidebar to do this";
// The runner reads an agent's Outcome line only while Notifications are on (lookfacts.js).
const notificationsOn = () => featureOn(shared("workspaces.settings"), "notifications");
const MODEL_WORD = /^[A-Za-z0-9._:/@-]+$/;
const COLUMNS = ["backlog", "todo", "doing", "review", "done"];
// Moves a file to the Trash ($1), or into $2 where there's no Trash command. Prints where.
const TRASH = `
if command -v trash >/dev/null 2>&1; then trash "$1" && echo Trash && exit 0; fi
if command -v gio >/dev/null 2>&1; then gio trash "$1" && echo Trash && exit 0; fi
mkdir -p "$2" && mv "$1" "$2/" && echo "$2"`;

const globalDir = () => `${home()}/.herdr/automations`;
const scopeOf = (a) => a?.scope ?? "workspace";
const namesIn = (v) => String(v ?? "").split(",").map((w) => w.trim()).filter(Boolean);
const tilde = (p) => (p === home() ? "~" : p.startsWith(home() + "/") ? "~" + p.slice(home().length) : p);
const message = (e) => String(e?.message ?? e);
const oneLine = (s) => String(s ?? "").replace(/\s*\n\s*/g, " ").trim();
const label = (c) => c.charAt(0).toUpperCase() + c.slice(1).replace(/[-_]+/g, " ");
const pad = (n) => String(n).padStart(2, "0");
const defOf = (id) => (shared("workspaces.defs") ?? []).find((d) => d.id === id) ?? null;
// With no workspace shown, the screen is about the automations for every workspace
// alone: this stands in for the workspace, so the editor has something to ask.
const nowhere = () => ({ none: true, id: "", name: "", root: home(), dir: "", folders: [], children: [], board: {} });
const columnsOf = (def) => (Array.isArray(def?.board?.columns) && def.board.columns.length ? def.board.columns : COLUMNS).map((c) => String(c).toLowerCase());
const rel = (def, path) => (path === def.root ? "" : path.startsWith(def.root + "/") ? path.slice(def.root.length + 1) : tilde(path));
const folderChoices = (def) => (def.folders.length ? def.folders : def.children.map((c) => `${def.root}/${c}`)).map((f) => rel(def, f));
const boardAgentOf = (def) => String(def?.board?.agent || "claude");
// The agents Herdr can start: what knownAgents() said when the screen opened, else the
// + menu's last list (ws-new-menu publishes it). installedAgents(): those installed here.
let agentsSeen = null;
const agentList = () => agentsSeen ?? shared("new-menu.agents")?.[""] ?? [];
const installedAgents = () => agentList().filter((a) => a.installed && Array.isArray(a.run));

// What sets it off, as the When chips group it. A schedule is every, at, cron or once.
const kindOf = (w) => (w.kind === "every" || w.kind === "at" || w.kind === "cron" || w.kind === "once" ? "schedule" : w.kind);
const isSchedule = (w) => kindOf(w) === "schedule";
// "once <tomorrow's date> 09:00", on this computer's clock.
const onceTomorrow = () => {
  const d = new Date(Date.now() + 86400e3);
  return `once ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} 09:00`;
};
const KINDS = [["schedule", "Schedule"], ["github", "GitHub"], ["board", "Board"], ["agent", "Agent"], ["files", "Files"], ["chain", "After run"], ["lifecycle", "Startup / Wake"], ["link", "By hand"]];
const SCHEDULES = ["every 30m", "every 1h", "daily 09:00", "weekdays 09:00", "mon 09:00", "0 9 * * 1-5"];
// The {{…}} a prompt can use, by kind.
const FILLS = {
  schedule: null,
  board: "{{task}} (its ID, title, notes and file), {{task.id}} {{task.title}} {{task.file}}",
  agent: "{{agent}} (its tab) {{terminal}} {{space}}",
  files: "{{files}} (one per line) {{file}}",
  github: "{{pr}} or {{issue}} (number, title, author, link and description), {{number}} {{title}} {{url}} {{author}} {{repo}} {{labels}}",
  link: "{{text}} (what herdr-ws-run was given)",
  chain: "{{output}} (what the run before said) {{upstream}} {{outcome}}",
  lifecycle: null,
};

// --- Describe it: the drafter (drafter.js) ---

// Which installed CLIs draft, in turn: Settings > Automations' Drafter ("auto": the installed ones in order).
const drafterSetting = (fileSettings) => automationSetting(shared("workspaces.settings") ?? fileSettings, "drafter");

// Where a CLI is: on Herdr's PATH (its name is enough), else the path your login shell gives
// (only a line starting with "/" is taken, so whatever else a shell prints can't get in), as
// ws-status finds an agent's program. Kept for the screen's life; "" when it's on the PATH or nowhere.
const bins = new Map();
async function programBin(name) {
  if (bins.has(name)) return bins.get(name);
  let bin = "";
  const onPath = await exec("sh", ["-c", 'command -v "$1"', "sh", name], { timeout: 5000 }).catch(() => null);
  if (!String(onPath?.stdout ?? "").trim()) {
    for (const flags of ["-lc", "-lic"]) {
      const found = await exec("sh", ["-c", 'exec "${SHELL:-/bin/sh}" "$1" "command -v $2"', "sh", flags, name], { timeout: 15000 }).catch(() => null);
      bin = String(found?.stdout ?? "").split("\n").map((l) => l.trim()).filter((l) => l.startsWith("/")).pop() ?? "";
      if (bin) break;
    }
  }
  bins.set(name, bin);
  return bin;
}

// When one that turned itself off ran: "today at 14:40", "on Mon 14:40", "on 3 Dec 14:40".
const ranAt = (ms) => (new Date(ms).toDateString() === new Date().toDateString() ? `today at ${shortTime(ms)}` : `on ${shortTime(ms)}`);

// --- the file: front matter (autofacts.js: `key: value` lines and `key: |` blocks, others kept), then the body ---

function split(text) {
  const { entries, body } = splitFront(text ?? "");
  return { entries, body };
}
const field = (entries, key) => fieldValue(entries, key);
const yes = (v) => /^(true|yes|on|1)$/i.test(String(v ?? "").trim());
const no = (v) => /^(false|no|off|0)$/i.test(String(v ?? "").trim());
// One-line values on one line; check may span lines (a `check: |` block).
function automationText(old, fields, body) {
  const set = {};
  // true/false as they are (written plain: keep: true), the rest as text.
  for (const [k, v] of Object.entries(fields)) set[k] = v === null || v === "" ? null : typeof v === "boolean" ? v : k === "check" ? normCheck(v) : oneLine(v);
  return withFrontFields(old ?? "", set, body);
}
// The new keys as a file has them (lower case, "" when unset), and the fields as the editor shows them.
const low = (v) => String(v ?? "").trim().toLowerCase();
function snapOf(entries) {
  const mode = low(field(entries, "run")) === "shell" ? "shell" : "agent";
  return {
    run: mode, shell: mode === "shell" ? (SHELLS.includes(low(field(entries, "shell"))) ? low(field(entries, "shell")) : "bash") : "bash",
    terminal: mode === "shell" && yes(field(entries, "terminal")),
    timeout: String(field(entries, "timeout") ?? "").trim(), notify: low(field(entries, "notify")),
    missed: low(field(entries, "missed")), dedupe: low(field(entries, "dedupe")),
    account: accountValue(field(entries, "account")),
    // A value that isn't yes or no is its error; Save then writes what whoever wrote the line most likely meant.
    once: field(entries, "once") !== null && !no(field(entries, "once")),
  };
}
// The keys snapOf reads, as a new one has them (account: an agent run's, though it rides along here).
const SHELL_DEFAULTS = { run: "agent", shell: "bash", terminal: false, timeout: "", notify: "", missed: "", dedupe: "", account: "", once: false };
const NOTIFY_WORDS = { problems: "notifies on problems only", results: "notifies on results", all: "notifies on everything", none: "silent" };
const TIMEOUTS = [["", "Default"], ["none", "None"], ["2m", "2m"], ["5m", "5m"], ["20m", "20m"], ["1h", "1h"]];
const NOTIFIES = [["problems", "Problems only"], ["results", "Results"], ["all", "Everything"], ["none", "Silent"]];
const MISSES = [["run", "Run within 12h"], ["skip", "Skip"], ["always", "Always catch up"]];
// The $HERDR_… variables a script or a check gets, by what sets it off.
const VARS = {
  schedule: [], board: ["TASK_ID", "TASK_TITLE", "TASK_FILE"], agent: ["AGENT", "TERMINAL", "SPACE"], files: ["FILES", "FILE"],
  github: ["NUMBER", "TITLE", "REPO", "URL", "AUTHOR", "LABELS"], link: ["TEXT"], chain: ["OUTPUT", "UPSTREAM", "OUTCOME", "EXIT_CODE"], lifecycle: [],
};
// An example of each fill-in, for Preview: what a run of that kind would get.
const SAMPLES = {
  task: "T-12: An example task", "task.id": "T-12", "task.title": "An example task", "task.file": "tasks/T-12.md",
  agent: "claude", terminal: "t1", space: "Automations", files: "src/example.ts", file: "src/example.ts",
  pr: "#42 An example pull request", issue: "#42 An example issue", number: "42", title: "An example title", url: "https://github.com/owner/name/pull/42",
  author: "someone", repo: "owner/name", labels: "example", workflow: "CI", text: "(the text you'd pass)",
  output: "(what the automation before it printed)", upstream: "(the automation before it)", outcome: "done", exit_code: "0",
};
const fillIn = (text, vars) => String(text ?? "").replace(/\{\{\s*([\w.]+)\s*\}\}/g, (all, k) => (vars[k] ?? all));

// A run's state now, in the screen's words (autofacts.js runWord): its agent's status, else whether its terminal is still open.
function runState(r, ag, tm) {
  if (!r) return null;
  const a = r.terminal ? ag.find((x) => x.address === r.terminal) : null;
  const { state, also } = runWord(r, { agent: a?.status ?? null, live: tm.some((x) => x.address === r.terminal && x.state === "live"), notifications: notificationsOn() });
  return state === "check" ? "failed" : also; // its row says which: the note begins with "Its check failed"
}

// A run's Stop is offered while its tab is open and it works, needs you, or is a program still open.
function stoppableRun(r, ag, tm) {
  const state = runState(r, ag, tm);
  const live = state !== "closed" && !r.closed && r.status === "started" && r.tab;
  return Boolean(live) && (state === "working" || state === "needs you" || state === "open");
}

// shared "workspaces.automations" with one changed or (null) gone, until the runner confirms it.
function updateShared(ws, name, record) {
  const all = JSON.parse(JSON.stringify(shared("workspaces.automations") ?? {}));
  const list = (all[ws] ??= []);
  const i = list.findIndex((x) => x.name === name);
  if (i >= 0) list.splice(i, 1);
  if (record) { list.push(record); list.sort((a, b) => a.name.localeCompare(b.name)); }
  setShared("workspaces.automations", all);
}

// shared "workspaces.automations.global" the same way: the global ones as their files have them.
function updateGlobal(name, record) {
  const list = JSON.parse(JSON.stringify(shared("workspaces.automations.global") ?? []));
  const i = list.findIndex((x) => x.name === name);
  if (i >= 0) list.splice(i, 1);
  if (record) { list.push(record); list.sort((a, b) => a.name.localeCompare(b.name)); }
  setShared("workspaces.automations.global", list);
}

function presetsFor(id) {
  const p = shared("workspaces.presets") ?? {};
  const own = (id && p.workspaces?.[id]) || [];
  return [...own, ...(p.global ?? []).filter((g) => !own.some((o) => o.name === g.name))].filter((x) => !x.error);
}

// The command an agent choice runs ("" is the board's agent): a preset's, an installed agent's, or the name.
function commandOf(def, agent) {
  const name = agent || boardAgentOf(def);
  const preset = presetsFor(def.id).find((p) => p.name === name);
  if (preset) return { name, preset, argv: words(preset.command ?? "") };
  const known = agentList().find((a) => a.key === name);
  return { name, preset: null, argv: known?.run ?? [name] };
}

export default class Automations extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    // From the footer, the shown workspace; opened on its own (a missed-runs toast), the same.
    this.workspace = props()?.workspace ?? shared("workspaces.active") ?? null;
    // From a toast about one automation: that one ({ scope, name }, which the switcher looked up).
    // With no props: to a check that's waiting to be allowed, in the shown workspace first.
    let waiting = props()?.pick ?? null;
    if (!props()?.workspace) {
      const all = shared("workspaces.automations") ?? {};
      const ws = [this.workspace, ...Object.keys(all)].find((id) => id && (all[id] ?? []).some((a) => a.allowed === false));
      if (ws) { this.workspace = ws; const a = all[ws].find((x) => x.allowed === false); waiting = { scope: scopeOf(a), name: a.name }; }
    }
    this.nameIn = InputState.new({ value: "", placeholder: "daily-review" });
    this.descIn = InputState.new({ value: "", placeholder: "What it does, in one line" });
    this.whenIn = InputState.new({ value: "", placeholder: "weekdays 09:00" });
    this.checkIn = TextareaState.new({ value: "", rows: 3, placeholder: "Optional shell check before starting (one or more lines)" });
    this.bodyIn = TextareaState.new({ value: "", rows: 8, placeholder: "The agent's task: what to do and how to report back." });
    // Describe it: one box for a new automation, one for a change to what's there.
    this.askIn = TextareaState.new({ value: "", rows: 3, placeholder: "For example: every weekday at 9, list yesterday's merged PRs in api that still need docs" });
    this.changeIn = InputState.new({ value: "", placeholder: "Change it in words: make it hourly, only on Mondays, use opus, run it as a script…" });
    // Run now on a `link` one: the optional {{text}} for that run, Enter starts it.
    this.textIn = InputState.new({ value: "", placeholder: "Optional {{text}} for this run…" });
    this.textIn.on("submit", (_e, cx) => this.runNow(cx, true));
    this.modelIn = InputState.new({ value: "", placeholder: "another model, then Enter" });
    this.modelIn.on("submit", (_e, cx) => {
      const model = this.modelIn.value().trim();
      if (MODEL_WORD.test(model)) this.choice.model = model;
      this.modelIn.set_value("");
      cx.notify();
    });
    // The model box for a long list (more than SHORT_LIST): what's typed lists the matches
    // under it; findHi is the highlighted row (arrows move it, Enter picks it). findModels is
    // the list the editor last drew, so the keys pick from what's on screen.
    this.findIn = InputState.new({ value: "", placeholder: "Type part of a model's name" });
    this.findHi = 0;
    this.findModels = [];
    this.findScroll = ScrollHandle.new();
    this.formScroll = ScrollHandle.new(); // the editor's form: a new one per automation opened, and for Preview (freshForm)
    this.findIn.on("change", (_e, cx) => { this.findHi = 0; this.findScroll.scroll_to_item(0); cx.notify(); });
    this.findIn.on("submit", (_e, cx) => { this.findSubmit(); cx.notify(); });
    for (const input of [this.askIn, this.changeIn]) input.on("submit", (e, cx) => { if (!e.shift) this.draft(cx); });
    // The editor follows the fields as you type; the one being typed in has the accent border.
    this.focusedIn = null;
    for (const input of [this.nameIn, this.descIn, this.whenIn, this.checkIn, this.bodyIn, this.askIn, this.changeIn, this.modelIn, this.textIn, this.findIn]) {
      input.on("change", (_e, cx) => { this.calm(); cx.notify(); });
      input.on("focus", (_e, cx) => { this.focusedIn = input; this.leaveAsk = null; cx.notify(); });
      input.on("blur", (_e, cx) => {
        if (this.focusedIn === input) this.focusedIn = null;
        // The model box closes empty: what was half typed isn't a choice.
        if (input === this.findIn) this.findSet("");
        cx.notify();
      });
    }
    this.pauseOpen = false;   // Pause's menu is open
    this.pausing = false;     // the pause is being written
    this.pauseFailed = null;  // why it couldn't be, until the next press on it
    // A pause ends by the clock: the header and the rows are drawn again when it does.
    this.runsSeen = null; // what was looked at in Needs you's file (putawayfacts.js), once it was read
    if (!checking()) cx.timer.every(2000, (cx) => this.looked(cx));
    if (!checking()) cx.timer.every(5000, (cx) => { if (this.drewPaused !== undefined && this.drewPaused !== pausedNow(this.pause(), Date.now())) cx.notify(); });
    // One that turns itself off after its first run did so while it's open here: its page follows.
    if (!checking()) cx.timer.every(1000, (cx) => this.turnedOff(cx));
    this.sel = null;  // { scope: "workspace" | "global", name, isNew }
    this.snap = null; // what was loaded: { text, file, name, description, when, agent, model, effort, folder, check, card, enabled, off, offHere, body }
    // enabled: as its file says. offHere (a global one): off in this workspace, by its file's `off:` line.
    this.choice = { agent: "", model: "", effort: "", folder: "", card: false, keep: false, remote: false, enabled: true, offHere: false, ...SHELL_DEFAULTS };
    this.details = false; // the fields shown, not just the summary
    this.manual = false;  // a new one being filled in by hand, before any draft
    this.drafting = null; // the selection a draft is for, while Claude works
    this.draftJob = 0;    // counts drafts asked; Cancel moves it on, so a late answer (or the next CLI's) is dropped
    this.drafted = false; // the editor holds a draft not saved yet
    this.draftNote = null;
    this.draftError = null;
    this.trying = false; // Try it is running the check
    this.tried = null;   // { cmd, out } or { cmd, error }: what the check last said here
    this.tryingScript = false; // the script's Try it is running it
    this.triedScript = null;   // { script, folder, code, timedOut, durationMs, combined }: what it did here
    this.preview = null;       // Preview's panel: { sel, loading, check: { out } | { error } | null, text, vars, folder }
    this.askText = false;      // Run now on a `link` one: the {{text}} strip is open
    this.copiedCmd = null;     // the command "Copy" put on the clipboard: the button reads "Copied" for 2 s
    this.renaming = false;     // Rename…: the Name box shows under Details, and Save moves the file to the new name
    this.conflict = false;     // Save found the file changed on disk: Overwrite / Reload from disk in the footer
    this.overwriting = false;  // Overwrite asked: Cancel and "Overwrite “name”" in its place
    this.conflictKeep = false; // the save the file refused was an On / Off or a 10-minute fix: Overwrite keeps too
    this.dropAsk = null;       // Discard ("discard") or Reload from disk ("reload") asked: it reads "Discard changes?"
    this.dropAt = 0;           // when it asked: a press under 500 ms after doesn't count
    this.ranNow = null;        // { key, at }: the last Run now asked here; the same one again within SECOND_PRESS_MS is a double click
    // The settings file as read when the screen opened, for the Drafter when Settings hasn't shared it.
    this.fileSettings = null;
    cx.spawn(async () => {
      const text = await readTextFile(`${home()}/${SETTINGS_FILE}`).catch(() => null);
      if (text !== null) { const p = parseSettings(text); if (!p.error) this.fileSettings = p; }
    });
    // The workspace's folders with a GitHub remote, for the GitHub chips and the drafter.
    this.ghRepos = [];
    // Codex's models, from its config.
    this.codexModels = [];
    // Settings > Accounts' accounts, per agent (herdr-ws-account list --cached: no CLI is asked), for the Account row.
    // Not while Herdr checks the mod, and not without an accounts file (nothing to pick then), as ws-agents' lookAccounts.
    this.accounts = null;
    if (!checking()) cx.spawn(async (cx) => {
      if ((await readTextFile(`${home()}/.herdr/accounts.json`).catch(() => null)) === null) return;
      const r = await exec(`${appHome()}/mods/ws-switcher/bin/herdr-ws-account`, ["list", "--cached"], { timeout: 15000 }).catch(() => null);
      try { this.accounts = r?.code === 0 ? JSON.parse(r.stdout).agents ?? null : null; } catch { this.accounts = null; }
      cx.notify();
    });
    cx.spawn(async (cx) => {
      this.codexModels = configModels(await readTextFile(`${home()}/.codex/config.toml`).catch(() => null));
      cx.notify();
    });
    // The models each agent lists (knobs.js): what was kept at once, then asked again
    // when that's a day old. Each lookup is its own task, so a slow CLI holds up nothing.
    this.listed = {}; // program -> models
    cx.spawn(async (cx) => {
      const all = await knownAgents().catch(() => null);
      if (Array.isArray(all) && all.length) { agentsSeen = all; cx.notify(); }
    });
    const io = { exec, readTextFile, writeTextFile, home };
    for (const program of listable()) {
      cx.spawn(async (cx) => {
        this.listed[program] = (await keptModels(io, program).catch(() => null))?.models ?? [];
        cx.notify();
        this.listed[program] = await listModels(io, program).catch(() => this.listed[program]);
        cx.notify();
      });
    }
    // The ready-made ones that come with this mod (starters/*.md): listed under the
    // others until one of that name exists, and opened as a new automation, filled in.
    this.starters = [];
    cx.spawn(async (cx) => {
      const dir = `${appHome()}/mods/ws-automations/starters`;
      let names = [];
      try { names = (await fs.readdir(dir)).filter((n) => n.endsWith(".md") && !n.startsWith(".")).sort(); } catch {}
      for (const n of names) {
        const text = await readTextFile(`${dir}/${n}`).catch(() => null);
        if (text === null) continue;
        const { entries, body } = split(text);
        const when = oneLine(field(entries, "when") ?? "");
        const trigger = parseWhen(when);
        if (!NAME.test(n.slice(0, -3)) || trigger.kind === "error") continue;
        this.starters.push({
          name: n.slice(0, -3), description: field(entries, "description") ?? "", when, summary: describe(trigger),
          agent: field(entries, "agent") ?? "", model: field(entries, "model") ?? "", effort: field(entries, "effort") ?? "",
          check: normCheck(field(entries, "check")), card: yes(field(entries, "card")), keep: yes(field(entries, "keep")), remote: yes(field(entries, "remote_control")), body: body.trim(),
          enabled: !no(field(entries, "enabled")), // one that says `enabled: false` opens with Off picked
          ...snapOf(entries),
        });
      }
      cx.notify();
    });
    const def = defOf(this.workspace);
    if (def && waiting) this.pick({ ...waiting, isNew: false }, null, cx);
    if (def) cx.spawn(async (cx) => {
      for (const f of folderChoices(def)) {
        const path = f.startsWith("/") || f.startsWith("~") ? f.replace(/^~/, home()) : `${def.root}/${f}`;
        const r = await exec("git", ["-C", path, "remote", "get-url", "origin"]).catch(() => null);
        const m = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(r?.stdout?.trim() ?? "");
        if (m) this.ghRepos.push({ folder: f, repo: m[1] });
      }
      cx.notify();
    });
  }

  def() { return defOf(this.workspace) ?? nowhere(); }
  // While this screen is in front, the runs of its workspace count as looked at: one line in Needs you's file each time one ended since
  // the last (putawayfacts.js seenLines). The bell and phones go by the same mark.
  looked(cx) {
    const ws = this.workspace;
    if (this.seeing || window()?.visible === false || window()?.active === false || !defOf(ws)) return;
    this.seeing = true;
    cx.spawn(async () => {
      try {
        const file = `${home()}/${LOG_FILE}`, runs = shared("workspaces.automation.runs") ?? [], now = Date.now();
        if (this.runsSeen && !seenLines(this.runsSeen, runs, [ws], now).length) return;
        this.runsSeen = await readState({ readTextFile, exec, file }); // a phone may have looked meanwhile
        const lines = seenLines(this.runsSeen, runs, [ws], now);
        if (lines.length && (await writeSeen({ exec, setShared, file }, lines, this.runsSeen)).ok) this.runsSeen = withLines(this.runsSeen, lines);
      } finally { this.seeing = false; }
    });
  }
  none() { return !defOf(this.workspace); }
  // This workspace's pause (pausefacts.js), the one going on or the last one.
  pause() { return defOf(this.workspace)?.paused ?? null; }

  // Paused until `until` (null: until Resume), or resumed (undefined). The file as it is now is what's changed; the
  // def follows at once here, and from the file everywhere else.
  setPause(until, cx) {
    const def = this.def();
    this.pauseOpen = false;
    if (def.none || this.pausing) { cx.notify(); return; }
    this.calm();
    this.pausing = true; this.pauseFailed = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const file = `${def.dir}/${PAUSE_FILE}`, old = await readTextFile(file), now = Date.now(), was = readPause(old);
        const next = until === undefined ? resumeNow(was, now) : pauseTo(was, until, now);
        if (next && next !== was) await writeTextFile(file, pauseText(next), old);
        setShared("workspaces.defs", (shared("workspaces.defs") ?? []).map((d) => (d.id === def.id ? { ...d, paused: next } : d)));
      } catch (e) { this.pauseFailed = `Couldn't ${until === undefined ? "resume" : "pause"}: ${message(e)}`; }
      this.pausing = false;
      cx.notify();
    });
  }
  // The header's right end: Pause with its menu, or the pause's end and Resume. Nothing with no workspace shown, or
  // with no automation to pause.
  pauseBar(t, def, any) {
    if (def.none) return null;
    const now = Date.now(), p = this.pause(), paused = pausedNow(p, now);
    if (!paused && !any && !this.pauseFailed) return null;
    const button = (id, press) => h_flex().id(id).h(28).px(11).gap(6).flex_none().items_center().rounded(7).border_1().border_color(t.input).text_size(12.5)
      .cursor_pointer().hover((s) => s.bg(t.hover)).when(this.pausing, (el) => el.opacity(0.5))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => press(cx));
    const icon = (color) => svg("mods/ws-agents/pause.svg").size(13).flex_none().text_color(color);
    const failed = this.pauseFailed && div().id("a-pause-failed").min_w(0).truncate().text_size(12).text_color(t.blocked).tooltip(this.pauseFailed).child(this.pauseFailed);
    if (paused) return h_flex().min_w(0).gap(8).items_center()
      .when(Boolean(failed), (el) => el.child(failed))
      .child(h_flex().id("a-paused").flex_none().gap(7).items_center().text_size(12.5).text_color(t.working)
        .tooltip(`Nothing here starts by itself${p.until === null ? "" : ` until ${endTime(p.until, now)}`}. Run now still works, and each switch stays as it is.`)
        .child(icon(t.working)).child(pausedWords(p, now)))
      .child(button("a-resume", (cx) => this.setPause(undefined, cx)).tooltip("They carry on from now. What came due meanwhile doesn't run late").child("Resume"));
    const menu = v_flex().id("a-pause-menu").w(262).mt(4).p(5).rounded(9).shadow_md().border_1().border_color(t.input).bg(t.popover).text_color(t.foreground).text_size(13)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .children(pauseChoices(now).map((c) => h_flex().id(`a-pause-${c.id}`).h(32).px(9).gap(10).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.setPause(c.until, cx))
        .child(div().flex_1().child(c.label))
        .when(c.until !== null, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(endTime(c.until, now))))));
    return h_flex().min_w(0).gap(8).items_center()
      .when(Boolean(failed), (el) => el.child(failed))
      .child(Popup.new("a-pause-popup", button("a-pause", (cx) => { this.pauseOpen = !this.pauseOpen; this.pauseFailed = null; cx.notify(); })
        .when(!this.pauseOpen, (el) => el.tooltip("Pause everything that starts by itself here"))
        .child(icon(t.muted)).child("Pause").child(svg("mods/workspace-chrome/chevron-down.svg").size(12).text_color(t.muted)))
        .anchor("top_right").when(this.pauseOpen, (el) => el.content(menu)));
  }
  // A new one shows only the Describe box until it's drafted or you choose to fill it in.
  blank() { return Boolean(this.sel?.isNew && !this.drafted && !this.manual); }
  askState() { return this.blank() ? this.askIn : this.changeIn; }
  // This workspace's: its own, then the global ones it doesn't replace. With no
  // workspace, the global ones as their files have them.
  list() {
    if (this.none()) return this.globals().map((g) => ({ ...g, everywhere: g.enabled }));
    return (shared("workspaces.automations") ?? {})[this.workspace] ?? [];
  }
  globals() { return shared("workspaces.automations.global") ?? []; }
  // The saved one the selection names. A global one this workspace replaces isn't in
  // its list: that comes as its file has it, marked `replaced`.
  lookup(sel) {
    if (!sel || sel.isNew) return null;
    const a = this.list().find((x) => x.name === sel.name && scopeOf(x) === sel.scope);
    if (a || sel.scope !== "global") return a ?? null;
    const g = this.globals().find((x) => x.name === sel.name);
    return g ? { ...g, replaced: true, everywhere: g.enabled, enabled: false, next: null, warning: null } : null;
  }
  same(a) { return Boolean(this.sel && !this.sel.isNew && this.sel.name === a.name && this.sel.scope === scopeOf(a)); }
  taken(scope) { return new Set((scope === "global" ? this.globals() : this.list().filter((a) => scopeOf(a) === "workspace")).map((a) => a.name)); }
  dirOf(scope) { return scope === "global" ? globalDir() : `${this.def()?.dir}/automations`; }
  globalPresets() { return (shared("workspaces.presets")?.global ?? []).filter((x) => !x.error); }

  dirty() {
    const s = this.snap, c = this.choice;
    if (!s) return false;
    return ((this.sel?.isNew || this.renaming) && this.nameIn.value().trim() !== s.name)
      || this.descIn.value() !== s.description || this.whenIn.value() !== s.when || this.bodyIn.value().trim() !== s.body
      || normCheck(this.checkIn.value()) !== s.check
      || c.agent !== s.agent || c.model !== s.model || c.effort !== s.effort || c.folder !== s.folder || c.card !== s.card || c.keep !== s.keep || c.remote !== (s.remote ?? false) || c.enabled !== s.enabled
      || c.offHere !== (s.offHere ?? false)
      || Object.keys(SHELL_DEFAULTS).some((k) => c[k] !== (s[k] ?? SHELL_DEFAULTS[k]));
  }

  // Anything typed or changed here that closing would drop: unsaved edits, a draft being
  // written or just arrived, words in the Describe, Change it or Run now text box.
  unsaved() {
    if (!this.sel) return false;
    return this.dirty() || Boolean(this.drafting) || [this.askIn, this.changeIn, this.textIn].some((i) => i.value().trim());
  }

  // Typing or pressing anything else: Delete (unless keep is "delete") and Stop (unless "stop")
  // aren't armed any more, and Esc asks again before it closes.
  // While it deletes, the question ("Deleting…") stays.
  calm(keep = null) {
    if (keep !== "delete" && !this.busy) this.confirming = false;
    if (keep !== "stop") this.stopping = null;
    if (keep !== "overwrite") this.overwriting = false;
    if (keep !== "drop") this.dropAsk = null;
    this.leaveAsk = null;
    this.awayNote = null;
  }

  // The run Stop asks about can still be stopped (its pair is drawn).
  stopAsks() {
    const r = (shared("workspaces.automation.runs") ?? []).find((x) => x.id === this.stopping);
    return Boolean(r) && (stoppableRun(r, agents(), terminals()) || r.status === "queued");
  }

  // Delete or Stop asked (armedAt is when) and a press on its pair came too soon after: ignored.
  tooSoon() { return soonAfter(this.armedAt, Date.now(), SECOND_PRESS_MS); }

  // Esc and Cmd/Ctrl+W, as Herdr sends them to a dialog (overlay.close, tab.close, pane.close; never
  // as keys): with the model list open, Esc closes the list and the dialog stays; otherwise leave().
  closeAction(action, cx) {
    cx.stop_propagation();
    if (action === "overlay.close" && this.focusedIn === this.findIn) {
      this.findSet("");
      this.findIn.blur();
      this.handle.focus();
      cx.notify();
      return;
    }
    if (this.pauseOpen) { this.pauseOpen = false; cx.notify(); return; }
    // Stop asking about a run that has ended by itself: its pair isn't drawn, so there's no question left.
    if (this.stopping && !this.stopAsks()) this.stopping = null;
    // Delete, Stop or Overwrite asking: Esc, or Cmd/Ctrl+W, takes the question back and the dialog stays.
    if (!this.busy && (this.confirming || this.stopping || this.overwriting || this.dropAsk)) {
      this.confirming = false;
      this.stopping = null; this.overwriting = false; this.dropAsk = null;
      cx.notify();
      return;
    }
    this.leave(cx, "esc");
  }

  // Esc (how "esc") and the header's × ("x"): with something unsaved, the first asks and a second
  // Esc or × closes. Nothing while it's saving or deleting, which mustn't stop half way.
  leave(cx, how) {
    if (this.busy) return;
    this.confirming = false;
    this.stopping = null; this.overwriting = false; this.dropAsk = null;
    if (this.unsaved() && this.leaveAsk !== "esc" && this.leaveAsk !== "x") {
      this.leaveAsk = how;
      cx.notify();
      return;
    }
    closeOverlay(props().overlay);
  }

  // A run's Go to (kind "go") and Log ("log") leave the screen: nothing while it saves or deletes,
  // and with something unsaved the first click asks (GO_ASK) and a second on the same one goes.
  // Log needs the switcher (it opens History): away, the footer line says so (in muted) and nothing is posted.
  leaveFor(kind, r, cx) {
    if (this.busy) return;
    // Like any other press, it takes back Delete's and Stop's question (not this one's, so a second click goes).
    this.confirming = false;
    this.stopping = null; this.overwriting = false; this.dropAsk = null;
    if ((kind === "log" || kind === "accounts") && !switcherHere()) { this.awayNote = AWAY; cx.notify(); return; }
    const key = `${kind}:${r.id}`;
    if (this.unsaved() && this.leaveAsk !== key) { this.leaveAsk = key; cx.notify(); return; }
    if (kind === "log") this.openLog(r); else if (kind === "accounts") this.openAt({ kind: "action", name: "ws-switcher.settings/accounts", args: {} }); else this.goTo(r);
  }

  // Opens an automation (or a new one) in the editor; unsaved edits ask for a second click.
  pick(sel, fill, cx) {
    this.calm();
    const discarded = Boolean(this.discarding);
    this.discarding = false;
    const key = JSON.stringify(sel);
    if (this.dirty() && this.pending !== key) {
      this.pending = key;
      this.error = "This automation has unsaved changes. Click again to discard them.";
      cx.notify();
      return;
    }
    this.pending = null;
    this.error = null;
    this.notice = null;
    this.conflict = false; this.conflictKeep = false;
    this.renaming = false;
    this.confirming = false;
    this.stopping = null; this.overwriting = false; this.dropAsk = null;
    this.leaveAsk = null;
    this.drafting = null;
    this.draftStale = null;
    this.drafted = false;
    this.draftNote = null;
    this.draftError = null;
    this.manual = false;
    this.tried = null;
    this.triedScript = null;
    this.preview = null;
    this.askText = false;
    this.textIn.set_value("");
    this.askIn.set_value("");
    this.changeIn.set_value("");
    // `cx` is passed in: the click's own is gone by the time the file has been read.
    const load = (snap, cx) => {
      this.sel = sel;
      this.snap = snap;
      this.nameIn.set_value(snap.name);
      this.descIn.set_value(snap.description);
      this.whenIn.set_value(snap.when);
      this.checkIn.set_value(snap.check);
      this.bodyIn.set_value(snap.body);
      if (discarded) this.slidAt = Date.now();
      else this.freshForm(); // opened: at its top (Discard keeps the place)
      this.choice = { agent: snap.agent, model: snap.model, effort: snap.effort, folder: snap.folder, card: snap.card, keep: snap.keep ?? false, remote: snap.remote ?? false, enabled: snap.enabled, offHere: snap.offHere ?? false,
        ...Object.fromEntries(Object.keys(SHELL_DEFAULTS).map((k) => [k, snap[k] ?? SHELL_DEFAULTS[k]])) };
      cx.notify();
    };
    if (fill) return load({ text: null, file: null, off: [], offHere: false, ...SHELL_DEFAULTS, ...fill }, cx);
    const file = `${this.dirOf(sel.scope)}/${sel.name}.md`;
    cx.spawn(async (cx) => {
      const text = await readTextFile(file);
      if (text === null) { this.error = `${tilde(file)} is gone.`; cx.notify(); return; }
      const { entries, body } = split(text);
      const off = sel.scope === "global" ? namesIn(field(entries, "off")) : [];
      load({
        off, offHere: off.includes(this.workspace),
        text, file, name: sel.name, description: field(entries, "description") ?? "", when: field(entries, "when") ?? "",
        agent: field(entries, "agent") ?? "", model: field(entries, "model") ?? "", effort: field(entries, "effort") ?? "", folder: field(entries, "folder") ?? "",
        check: normCheck(field(entries, "check")),
        card: yes(field(entries, "card")), keep: yes(field(entries, "keep")), remote: yes(field(entries, "remote_control")), enabled: !no(field(entries, "enabled")),
        ...snapOf(entries),
        body: body.trim(),
      }, cx);
    });
  }

  // On or off changed outside this page, for one that turns itself off: it ran, or its start failed and it's on again,
  // or, one for every workspace, it ran in another one. The chips follow once the file says so too, and with nothing
  // edited what's here is the file as it is now. Unsaved edits stay, and Save then says the file changed.
  turnedOff(cx) {
    const sel = this.sel, s = this.snap;
    if (!s || !sel || sel.isNew || this.busy) return;
    const a = this.lookup(sel);
    if (!a?.once) return;
    const global = sel.scope === "global", names = (list) => [...(list ?? [])].sort().join();
    const turned = a.enabled !== (s.enabled && !s.offHere);
    if (!turned && !(global && names(a.off) !== names(s.off))) return;
    const bare = (t) => automationText(t, { enabled: null, off: null }, undefined);
    cx.spawn(async (cx) => {
      const text = await readTextFile(s.file).catch(() => null);
      if (text === null || this.snap !== s || this.busy) return; // saved, switched or another one opened meanwhile
      const now = this.switchIn(text), clean = !this.dirty() && bare(text) === bare(s.text);
      // The list can be a moment behind the file, either way: then there's nothing to follow yet.
      if (clean ? text === s.text : !turned || a.enabled !== (now.enabled && !now.offHere)) return;
      this.snap = { ...s, ...now, ...(clean ? { text } : {}) };
      this.choice.enabled = now.enabled; this.choice.offHere = now.offHere;
      cx.notify();
    });
  }
  // On or off as a file has it: { enabled, off, offHere }.
  switchIn(text) {
    const { entries } = split(text), off = this.sel.scope === "global" ? namesIn(field(entries, "off")) : [];
    return { enabled: !no(field(entries, "enabled")), off, offHere: off.includes(this.workspace) };
  }

  fresh(cx) {
    const names = new Set([...this.list(), ...this.globals()].map((a) => a.name));
    let n = 1;
    while (names.has(`automation-${n}`)) n++;
    this.pick({ scope: this.none() ? "global" : "workspace", name: "", isNew: true }, {
      name: `automation-${n}`, description: "", when: "weekdays 09:00", agent: "", model: "", effort: "", folder: "", check: "", card: false, keep: false, remote: false, enabled: true, body: "",
    }, cx);
    this.askIn.focus();
  }

  // A ready-made one, as a new automation with its fields filled in. Nothing is
  // written until Create. An agent this workspace doesn't have is left out (the board's agent).
  useStarter(s, cx) {
    const def = this.def();
    const known = !s.agent || presetsFor(def.id).some((p) => p.name === s.agent) || installedAgents().some((a) => a.key === s.agent);
    this.pick({ scope: this.none() ? "global" : "workspace", name: "", isNew: true, starter: s.name }, {
      name: s.name, description: s.description, when: s.when, agent: known ? s.agent : "", model: known ? s.model : "", effort: known ? s.effort : "",
      folder: "", check: s.check, card: s.card, keep: s.keep ?? false, remote: s.remote ?? false, enabled: s.enabled, body: s.body,
      ...Object.fromEntries(Object.keys(SHELL_DEFAULTS).map((k) => [k, s[k] ?? SHELL_DEFAULTS[k]])),
    }, cx);
    // Unsaved changes elsewhere asked for a second click first.
    if (this.sel?.starter !== s.name) return;
    this.manual = true;
    if (!known) this.notice = `It names the "${s.agent}" preset, which isn't here, so it starts the board's agent. Details has the agents you can pick.`;
  }

  // --- Describe it ---

  // What the drafter is told: the workspace, what it offers, the time, the automation so far, and the ask.
  request(def, ask, current, retry) {
    const presets = presetsFor(def.id);
    const d = new Date();
    const lines = [
      ...(def.none ? ["No workspace is shown, so this one is for every workspace: its scope is global. It runs in each workspace's root, or in a folder named from that root."] : [
        `Workspace: ${def.name} (id ${def.id}). Root: ${def.root}`,
        `Folders, from the root: ${folderChoices(def).join(", ") || "none"}`,
        `GitHub repos: ${this.ghRepos.map((g) => `${g.folder} is ${g.repo}`).join("; ") || "none found"}`,
      ]),
      `Board columns: ${columnsOf(def).join(", ")}. The board's agent: ${boardAgentOf(def)}`,
      `Presets: ${presets.map((p) => `${p.name} (${p.scope === "global" ? "global" : "this workspace's"}; runs: ${p.command ?? "?"})${p.description ? `: ${p.description}` : ""}`).join("; ") || "none"}`,
      `Installed agents: ${installedAgents().map((a) => (programOf(a.run) === a.key ? a.key : `${a.key} (runs ${programOf(a.run)})`)).join(", ") || "claude"}`,
      `Models and effort, by program:\n${knobsText(this.listed)}`,
      `Names taken: ${[...new Set([...this.list(), ...this.globals()].map((a) => a.name))].join(", ") || "none"}`,
      `Scope now: ${this.sel.scope} (${this.sel.scope === "global" ? "every workspace" : "this workspace only"})${this.sel.isNew ? "" : ". It's saved, so the scope stays as it is"}`,
      `Automations here (for automation done|failed <name>): ${[...new Set(this.list().map((a) => a.name))].join(", ") || "none"}`,
      `Now: ${d.toLocaleDateString("en-GB", { weekday: "short" })} ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}, this computer's clock`,
    ];
    if (current) lines.push("", "The current automation (change only what's asked):", JSON.stringify(current, null, 2));
    lines.push("", "What the person wants:", ask);
    if (retry) lines.push("", `Your last draft's when line "${retry.when}" can't be read: ${retry.problem} Answer again, with one that can.`);
    return lines.join("\n");
  }

  // The CLIs that may draft, in turn: Settings > Automations' Drafter, else the installed ones in order.
  drafters() {
    return pickDrafters(drafterSetting(this.fileSettings), installedAgents().map((a) => a.key));
  }

  // One CLI's draft. Its program as Herdr knows it, else where your shell finds it (programBin):
  // Herdr's own PATH often lacks ~/.bun/bin and the like. codex reads the answer's shape from a
  // file, written next to the runner's.
  async askDrafter(cli, text) {
    const known = agentList().find((a) => a.key === cli);
    const prog = Array.isArray(known?.run) ? String(known.run[0] ?? "") : "";
    const bin = prog.split("/").pop() === cli && prog.includes("/") ? prog : await programBin(cli);
    let schemaPath = "";
    if (cli === "codex") {
      schemaPath = `${home()}/.herdr/runner/drafter-schema.json`;
      const w = await exec("sh", ["-c", 'mkdir -p "$(dirname "$1")" && printf %s "$2" > "$1"', "sh", schemaPath, JSON.stringify(SCHEMA)]).catch((e) => ({ code: 1, stderr: message(e) }));
      if (w.code !== 0) throw new Error(`couldn't write the answer's shape for codex (${String(w.stderr ?? "").trim()})`);
    }
    const c = buildDraftCommand(cli, { prompt: text, guide: GUIDE, schemaPath, bin });
    const r = await exec(c.bin, c.args, { cwd: "/tmp", timeout: DRAFT_TIMEOUT })
      .catch((e) => (/no such file|not found|os error 2/i.test(message(e)) ? { code: 127, stdout: "", stderr: `${cli} isn't installed where Herdr or your shell can find it` } : Promise.reject(e)));
    return parseDraftOutput(cli, r);
  }

  // A draft from the first CLI that gives one; when none does, the first one's reason.
  async askDraft(text, cx, job) {
    let first = null;
    for (const cli of this.drafters()) {
      if (job !== this.draftJob) throw new Error("cancelled"); // Cancel: no next CLI
      this.drafter = cli;
      cx?.notify(); // the busy line names the one asked now
      try { return await this.askDrafter(cli, text); }
      catch (e) { first ??= `${DRAFTER_NAMES[cli] ?? cli}: ${message(e)}`; }
    }
    throw new Error(first ?? "no agent CLI to draft with");
  }

  // The fields as they are in the editor, for a change in words.
  current() {
    const c = this.choice;
    return {
      scope: this.sel.scope, name: this.sel.isNew ? this.nameIn.value().trim() : this.sel.name, description: this.descIn.value(), when: this.whenIn.value(),
      run: c.run, shell: c.shell, terminal: c.terminal,
      agent: c.agent, model: c.model, effort: c.effort, folder: c.folder, check: normCheck(this.checkIn.value()), dedupe: c.dedupe,
      timeout: c.timeout, notify: c.notify, missed: c.missed, once: c.once, card: c.card, keep: c.keep, prompt: this.bodyIn.value().trim(),
    };
  }

  draft(cx) {
    const def = this.def(), sel = this.sel;
    const input = this.askState();
    const ask = input.value().trim();
    if (!def || !sel || !ask || this.drafting) return;
    this.calm();
    // A new one starts from nothing until it has been drafted or filled in; after that, a draft changes it.
    const current = this.blank() ? null : this.current();
    // The fields as they were when it asked: changed meanwhile, the draft isn't used (it'd overwrite them).
    const before = JSON.stringify(this.current());
    this.drafting = sel;
    const job = ++this.draftJob;
    this.draftError = null;
    this.draftNote = null;
    this.draftStale = null;
    this.error = null;
    this.notice = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        let d = await this.askDraft(this.request(def, ask, current, null), cx, job);
        const w = parseWhen(oneLine(d.when));
        if (w.kind === "error" && job === this.draftJob) d = await this.askDraft(this.request(def, ask, current, { when: d.when, problem: w.error }), cx, job);
        // Cancelled, or opened another one meanwhile: this draft was for the one before.
        if (job !== this.draftJob || this.sel !== sel) return;
        if (JSON.stringify(this.current()) !== before) {
          this.draftStale = "You changed it while the draft was being written, so the draft wasn't used. Ask again.";
          return;
        }
        this.apply(def, d);
        this.drafted = true;
        this.draftNote = oneLine(d.note) || null;
        input.set_value("");
      } catch (e) {
        if (job === this.draftJob && this.sel === sel) this.draftError = `Couldn't draft it: ${message(e)}`;
      } finally {
        if (job === this.draftJob && this.drafting === sel) this.drafting = null;
        cx.notify();
      }
    });
  }

  // Cancel in the drafting line: stops waiting. What was typed stays in the box; the CLI asked
  // finishes in the background (an exec can't be stopped) and its answer is dropped.
  cancelDraft(cx) {
    if (!this.drafting) return;
    this.draftJob++;
    this.drafting = null;
    cx.notify();
  }

  // A draft into the editor, kept to what this workspace has: anything else stays as it was.
  apply(def, d) {
    const s = (v) => (typeof v === "string" ? v.trim() : "");
    // In place: the draft belongs to this selection object.
    if (this.sel.isNew && (d.scope === "global" || d.scope === "workspace")) this.sel.scope = def.none ? "global" : d.scope;
    const global = this.sel.scope === "global";
    if (this.sel.isNew) {
      const base = s(d.name).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[-._]+|[-._]+$/g, "").slice(0, 60);
      if (NAME.test(base)) {
        const taken = new Set([...this.list(), ...this.globals()].map((a) => a.name));
        let name = base, n = 2;
        while (taken.has(name)) name = `${base}-${n++}`;
        this.nameIn.set_value(name);
      }
    }
    this.descIn.set_value(oneLine(d.description));
    if (s(d.when)) this.whenIn.set_value(oneLine(d.when));
    if (s(d.prompt)) this.bodyIn.set_value(s(d.prompt));
    // A draft's check is what Herdr will run by itself: "What it does" shows it before any save.
    this.checkIn.set_value(normCheck(d.check).slice(0, 2000));
    this.tried = null;
    this.triedScript = null;
    this.preview = null;
    const c = this.choice;
    const agent = s(d.agent);
    // A global one runs in every workspace: only what they all have (global presets, a folder from the root).
    const okAgent = !agent || (global ? this.globalPresets() : presetsFor(def.id)).some((p) => p.name === agent) || installedAgents().some((a) => a.key === agent) ? agent : global ? "" : c.agent;
    const folder = s(d.folder);
    const okFolder = global ? (/^[/~]/.test(folder) ? "" : folder) : !folder || folderChoices(def).includes(folder) ? folder : c.folder;
    const knobs = KNOBS[programOf(commandOf(def, okAgent).argv)];
    const model = knobs && MODEL_WORD.test(s(d.model)) ? s(d.model) : "";
    const effort = knobs?.effort && knobs.effort.levels.includes(s(d.effort)) ? s(d.effort) : "";
    // A script: no agent, model, effort or card. Each new key only as one of its values, else as it was.
    const shell = s(d.run) === "shell";
    const one = (v, list, was) => (list.includes(s(v).toLowerCase()) ? s(v).toLowerCase() : was);
    const timeout = s(d.timeout) && parseDuration(s(d.timeout)) !== null ? s(d.timeout) : s(d.timeout) ? c.timeout : "";
    this.choice = {
      ...c, agent: shell ? "" : okAgent, model: shell ? "" : model, effort: shell ? "" : effort, folder: okFolder, card: !shell && d.card === true, keep: d.keep === true,
      run: shell ? "shell" : "agent", shell: shell ? one(d.shell, SHELLS, "bash") : "bash", terminal: shell && d.terminal === true,
      timeout, notify: one(d.notify, ["", "problems", "results", "all", "none"], c.notify),
      missed: one(d.missed, ["", "run", "skip", "always"], c.missed), dedupe: one(d.dedupe, ["", "changed", "always"], c.dedupe), once: d.once === true,
      // The drafter doesn't choose accounts: the one chosen stays while the draft runs the same agent program.
      account: !shell && programOf(commandOf(def, okAgent).argv) === programOf(commandOf(def, c.agent).argv) ? c.account : "",
    };
  }

  // force: Overwrite, after a save found the file changed on disk: written over what's there now.
  // keepAllow: the On / Off chips and the 10-minute fixes: written, but nothing becomes allowed (allowAsk).
  save(cx, force = false, keepAllow = false) {
    const sel = this.sel, def = this.def();
    if (!sel || !def || this.busy) return;
    this.calm();
    this.draftStale = null;
    const name = sel.isNew || this.renaming ? this.nameIn.value().trim() : sel.name;
    // Rename… with a new name: written as a new file, and the old one goes to the Trash.
    const renamed = !sel.isNew && this.renaming && name !== sel.name;
    // Only its case changes: on a caseless disk that's the same file, so it's moved, not written anew.
    const recased = renamed && name.toLowerCase() === sel.name.toLowerCase();
    const when = oneLine(this.whenIn.value());
    const trigger = parseWhen(when);
    const showDetails = (why) => { this.error = why; this.details = true; cx.notify(); };
    if (!NAME.test(name)) return showDetails("A name is letters, digits, dots, dashes or underscores, starting with a letter or digit.");
    const scope = sel.scope, global = scope === "global";
    if ((sel.isNew || renamed) && this.taken(scope).has(name)) return showDetails(`There's already an automation called "${name}"${global ? " for every workspace" : ` in ${def.name}`}.`);
    if (trigger.kind === "error") return showDetails(trigger.error);
    const c = this.choice;
    const shell = c.run === "shell";
    const file = `${this.dirOf(scope)}/${name}.md`;
    const body = this.bodyIn.value();
    const check = normCheck(this.checkIn.value());
    const script = shell ? normScript(body) : null;
    if (shell && !script) return showDetails("A shell automation runs its script: write it in the Script box.");
    // The Prompt box is above Details, so this one doesn't open them. (herdr-ws-run --add refuses it too.)
    if (!shell && !body.replace(/<!--[\s\S]*?-->/g, "").trim()) { this.error = "Write the agent's task in the Prompt box."; cx.notify(); return; }
    if (c.timeout && parseDuration(c.timeout) === null) return showDetails(`"${c.timeout}" isn't a length of time: 30s, 2m, 1h or none.`);
    // A global one's `off:` line: the other workspaces as they were, and this one as chosen.
    const off = global ? [...(this.snap.off ?? []).filter((w) => w !== def.id), ...(c.offHere ? [def.id] : [])] : [];
    // A script has no agent, model, effort or card: those lines go. Remote Control is Claude's only:
    // its line goes too when the agent isn't Claude.
    // By hand and a one-time date have no "After it runs": that line goes too.
    const once = c.once && canOnce(trigger.kind);
    const remoteOn = !shell && c.remote && programOf(commandOf(def, c.agent).argv) === "claude";
    // A duplicate starts from its original's text (`base`), so lines this screen doesn't edit (secret_env) come along.
    const text = automationText(sel.isNew ? (this.snap?.base ?? null) : this.snap.text, {
      description: this.descIn.value(), when, run: shell ? "shell" : null, shell: shell ? c.shell : null, terminal: shell && c.terminal ? true : null,
      agent: shell ? null : c.agent, model: shell ? null : c.model, effort: shell ? null : c.effort, account: shell ? null : c.account || null, folder: c.folder,
      once: once ? true : null, check, dedupe: c.dedupe, timeout: c.timeout, notify: c.notify, missed: c.missed,
      card: !shell && c.card ? true : null, keep: c.keep ? true : null, remote_control: remoteOn ? true : null, enabled: c.enabled ? null : false, ...(global ? { off: off.join(", ") } : {}),
      // The agent that added it (herdr-ws-run --add) is told when you allow it: not about a copy or a new name.
      ...(sel.isNew || renamed ? { added_by: null, added_at: null } : {}),
    }, body);
    // How many secrets it hands over, read before a rename takes the old record out of the list.
    const before = this.lookup(sel);
    const secretsBefore = (before?.secretEnv ?? []).length;
    // What becomes allowed (lookfacts.js allowAsk): a rename or a duplicate carries its source's allowance.
    const how = renamed || this.snap?.source ? "carry" : keepAllow ? "keep" : "save";
    // No record (its file gone meanwhile): carrySource answers not allowed for every part, so nothing carries.
    const source = this.snap?.source ?? carrySource(before, this.snap ?? {}, normScript);
    const ask = allowAsk(how, { check: check || "", script: script || "" }, source);
    // What the screen's record says: a part asked is allowed; under keep, an untouched part keeps what the
    // record vouched for its text; any other part waits.
    const partOk = (text, asked, ok) => !text || asked !== null || (how === "keep" && ok === true);
    const checkFlag = partOk(check, ask.check, source.checkOk), scriptFlag = partOk(script, ask.script, source.scriptOk);
    const flags = { allowed: checkFlag && scriptFlag, checkAllowed: checkFlag, scriptAllowed: scriptFlag };
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        // You've read it here and saved it: that check and script may run (only what allowAsk says). Said
        // first, so the runner knows when it reads the file.
        if (ask.check || ask.script) setShared("workspaces.automation.allow", { workspace: global ? "*" : def.id, name, check: ask.check, script: ask.script, at: Date.now() });
        // Renamed: the old file must still be what was opened (as Save checks), unless it's Overwrite.
        if (renamed && !force && (await readTextFile(this.snap.file)) !== this.snap.text) throw CHANGED;
        let oldLeft = null;
        if (recased) {
          // Moved to the new case through a name of its own, then written there. On a disk that tells case
          // apart the new name can be another automation's file: the step refuses a target that isn't this file.
          const was = force ? await readTextFile(this.snap.file) : this.snap.text;
          const r = await exec("sh", ["-c", 'if [ -e "$2" ] && ! [ "$1" -ef "$2" ]; then echo "${2##*/} is already there" >&2; exit 3; fi; mv -- "$1" "$2.renaming" && mv -- "$2.renaming" "$2"', "sh", this.snap.file, file]);
          if (r.code !== 0) throw new Error(r.stderr.trim() || `exit ${r.code}`);
          await writeTextFile(file, text, was);
        } else await writeTextFile(file, text, sel.isNew || renamed ? null : force ? await readTextFile(file) : this.snap.text);
        // Renamed: the old file to the Trash and its record out of the list. A Trash that fails leaves both
        // files, so both would run: said in the footer, and the old record stays listed.
        if (renamed && !recased) {
          try {
            const r = await exec("sh", ["-c", TRASH, "sh", this.snap.file, `${home()}/.herdr/workspaces/.trash`]);
            if (r.code !== 0) oldLeft = r.stderr.trim() || `exit ${r.code}`;
          } catch (e) { oldLeft = message(e); }
        }
        if (renamed && !oldLeft) {
          if (global) {
            updateGlobal(sel.name, null);
            if (!def.none && !this.taken("workspace").has(sel.name)) updateShared(def.id, sel.name, null);
          } else updateShared(def.id, sel.name, null);
        }
        const record = {
          name, file, scope, description: oneLine(this.descIn.value()), when, trigger, summary: describe(trigger),
          agent: shell ? null : c.agent || null, model: shell ? null : c.model || null, effort: shell ? null : c.effort || null, account: shell ? null : c.account || null, folder: c.folder || null, check: check || null,
          card: !shell && c.card, keep: c.keep, remote: remoteOn, enabled: c.enabled, once, ...(once && before?.ranOnce && !before.enabled ? { ranOnce: before.ranOnce } : {}),
          run: c.run, shell: shell ? c.shell : null, terminal: shell && c.terminal, timeout: c.timeout || null, notify: c.notify || null, missed: c.missed || "run", dedupe: c.dedupe || "changed",
          body: normScript(body), error: null, next: null, warning: null, ...flags,
        };
        record.timeoutMs = effectiveTimeout(record);
        record.notifyLevel = effectiveNotify(record);
        if (global) {
          updateGlobal(name, { ...record, off });
          // Not where this workspace has its own of that name: that one runs here.
          if (!def.none && !this.taken("workspace").has(name)) updateShared(def.id, name, { ...record, off, everywhere: c.enabled, enabled: c.enabled && !c.offHere });
        } else updateShared(def.id, name, record);
        this.sel = { scope, name, isNew: false };
        this.snap = { text, file, name, description: this.descIn.value(), when: this.whenIn.value(), ...c, off, check, body: body.trim() };
        this.preview = null;
        this.drafted = false;
        this.draftNote = null;
        this.error = null;
        this.conflict = false; this.conflictKeep = false;
        this.renaming = false;
        const others = off.filter((w) => w !== def.id).map((w) => defOf(w)?.name ?? w);
        this.notice = !c.enabled ? `Saved. It's off${global ? " in every workspace" : ""}: only Run now and herdr-ws-run start it.`
          : !global ? "Saved. It's on."
          : c.offHere ? `Saved. It's off in ${def.name}, and on in the other workspaces${others.length ? ` but ${others.join(", ")}` : ""}.`
          : `Saved. It's on in every workspace${others.length ? ` but ${others.join(", ")}` : ""}.`;
        if (renamed) {
          // Nothing silent: the ones that run after it wait on the old name, and a Protected secret's grant is by name.
          const pool = global ? [...Object.values(shared("workspaces.automations") ?? {}).flat(), ...this.globals()] : this.list();
          const followers = pool.filter((a) => a && a.name !== sel.name && a.trigger?.kind === "chain" && a.trigger.target === sel.name).map((a) => a.name);
          const line = followersLine(followers, sel.name, name);
          const after = line ? ` ${line}` : "";
          const secrets = secretsBefore ? " If it uses a Protected secret, macOS asks again on its next run, and Secrets lists that grant under the old name." : "";
          this.notice = `Renamed to "${name}". Its earlier runs keep the name "${sel.name}".${after}${secrets}`;
          if (oldLeft) this.error = `Saved as "${name}", but its old file is still there, so both run: ${oldLeft}. Move ${tilde(this.dirOf(scope))}/${sel.name}.md to the ${trashName()}.${after}`;
        }
      } catch (e) {
        // Changed on disk since it was opened (a run turning a one-time one off, herdr-ws-run --off, an
        // agent): what you typed stays, and the footer offers Overwrite or Reload from disk.
        const disk = sel.isNew || renamed ? null : await readTextFile(file).catch(() => null);
        if (e === CHANGED || (!sel.isNew && !renamed && disk !== this.snap.text)) { this.conflict = true; this.conflictKeep = keepAllow; this.error = null; }
        else this.error = sel.isNew || renamed
          ? `Couldn't save: an automation called "${name}" may already be there (${message(e)}).`
          : `Couldn't save: ${message(e)}`;
      }
      this.busy = false;
      cx.notify();
    });
  }

  remove(cx) {
    const sel = this.sel;
    if (!sel || sel.isNew || this.busy) return;
    if (!this.confirming) { this.confirming = true; this.armedAt = Date.now(); cx.notify(); return; }
    if (this.tooSoon()) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", TRASH, "sh", this.snap.file, `${home()}/.herdr/workspaces/.trash`]);
        if (r.code !== 0) throw new Error(r.stderr.trim() || `exit ${r.code}`);
        if (sel.scope === "global") updateGlobal(sel.name, null);
        if (!this.none() && (sel.scope !== "global" || !this.taken("workspace").has(sel.name))) updateShared(this.workspace, sel.name, null);
        notify({ title: `Deleted the ${sel.name} automation${sel.scope === "global" ? " from every workspace" : ""}`, body: r.stdout.trim() === "Trash" ? `Its file is in the ${trashName()}.` : `Its file is in ${tilde(r.stdout.trim())}.`, level: "success" });
        this.sel = null;
        this.snap = null;
      } catch (e) {
        this.error = `Couldn't delete it: ${message(e)}`;
      }
      this.busy = false;
      this.confirming = false;
      cx.notify();
    });
  }

  // Discard, beside Save while there are unsaved edits: the saved automation again, as picking
  // it does, with no question (what it drops is on screen).
  discard(cx) {
    if (!this.sel || this.sel.isNew || this.busy) return;
    const s = { scope: this.sel.scope, name: this.sel.name, isNew: false };
    this.pending = JSON.stringify(s);
    this.discarding = true;
    this.pick(s, null, cx);
  }

  // Overwrite (after Save found the file changed on disk): the first press asks in its place, Cancel and
  // "Overwrite “name”"; that press, not too soon after, writes what you typed over what's there now.
  overwrite(cx) {
    if (!this.conflict || this.busy) return;
    if (!this.overwriting) { this.calm(); this.overwriting = true; this.armedAt = Date.now(); cx.notify(); return; }
    if (this.tooSoon()) return;
    this.overwriting = false;
    const go = (cx) => this.save(cx, true, this.conflictKeep); // after a refused On / Off or 10-minute fix it allows nothing either
    const s = this.snap, c = this.choice;
    if (!c.once || c.enabled !== s.enabled || c.offHere !== (s.offHere ?? false)) { go(cx); return; }
    // One that turns itself off may have done so since it was opened: unless On or Off was pressed here, what you
    // typed goes over the file and its switch stays as the file has it.
    cx.spawn(async (cx) => {
      const text = await readTextFile(s.file).catch(() => null);
      if (this.snap !== s || this.busy || !this.conflict) return;
      if (text !== null) { const now = this.switchIn(text); this.snap = { ...s, ...now }; c.enabled = now.enabled; c.offHere = now.offHere; }
      go(cx);
    });
  }

  // Reload from disk: the file as it is now, dropping what you typed (Discard's way, so Run now and
  // Preview, which may move under the pointer, wait their half second).
  reloadDisk(cx) {
    if (!this.conflict || this.busy || !this.dropPress("reload", cx)) return;
    this.conflict = false; this.conflictKeep = false;
    this.discard(cx);
  }

  // Reload from disk beside "changed on disk since you opened it": the file again; with unsaved edits it
  // asks "Discard changes?" first, as Discard does.
  reloadStale(cx) {
    if (this.busy || !this.sel || this.sel.isNew) return;
    if (this.dirty() && !this.dropPress("stale", cx)) return;
    this.dropAsk = null;
    this.discard(cx);
  }

  // Discard, and Reload from disk, drop what you typed: the first press asks ("Discard changes?" in
  // the button), and a press 500 ms or more later drops it. Any key, typing, a press elsewhere, Esc,
  // Save or opening another one takes the question back (calm and the root's handlers).
  dropPress(which, cx) {
    if (this.dropAsk !== which) { this.calm(); this.dropAsk = which; this.dropAt = Date.now(); cx.notify(); return false; }
    if (soonAfter(this.dropAt, Date.now(), SECOND_PRESS_MS)) return false;
    this.dropAsk = null;
    return true;
  }

  // Discard leaves the row once the saved one is back, and Run now or Preview slides under the
  // pointer: a press on them that soon after is the rest of a double-click, so it's ignored.
  // The form's scroll position lives in its handle: a new handle starts at the very top (pt included,
  // which scroll_to_item(0) leaves out). The kit keeps its own copy while it draws, so releasing is safe.
  freshForm() { this.formScroll.release(); this.formScroll = ScrollHandle.new(); }

  justSlid() { return soonAfter(this.slidAt, Date.now(), SECOND_PRESS_MS); }

  // Cancel, beside Create on a new one: it isn't made, and the editor goes back to its first words.
  cancelNew(cx) {
    if (!this.sel?.isNew || this.busy) return;
    this.calm();
    this.sel = null;
    this.snap = null;
    this.pending = null;
    this.error = null;
    this.notice = null;
    this.drafting = null;
    this.draftStale = null;
    this.preview = null;
    this.askText = false;
    for (const i of [this.askIn, this.changeIn, this.textIn]) i.set_value("");
    cx.notify();
  }

  // A row's switch: turns it on or off at once, rewriting only its `enabled` line.
  // A global one's row is about this workspace: it rewrites the `off:` line. One that's
  // off everywhere, turned on here, comes on here alone (off in each other workspace).
  // With no workspace shown, a global one's row is about them all: its `enabled` line.
  toggle(a, cx) {
    this.calm();
    const open = this.same(a);
    if (open && this.dirty()) { this.error = "Save or discard this automation's changes first."; cx.notify(); return; }
    const none = this.none();
    const on = !a.enabled, ws = this.workspace, global = scopeOf(a) === "global" && !none;
    const { everywhere: _e, ...asFiled } = a;
    // By hand from here: not "it ran and turned itself off" any more.
    const { ranOnce: _r, ...byHand } = a;
    const show = (enabled) => (none ? updateGlobal(a.name, { ...asFiled, enabled })
      : updateShared(ws, a.name, enabled === a.enabled ? a : { ...byHand, enabled, next: enabled ? a.next : null, ...(global && enabled ? { everywhere: true } : {}) }));
    show(on);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const old = await readTextFile(a.file);
        if (old === null) throw new Error(`${tilde(a.file)} is gone.`);
        // Its other lines and its body as they are.
        const text = switched(old, { on, ws: none ? null : ws, every: global, all: (shared("workspaces.defs") ?? []).map((d) => d.id) });
        const off = global ? namesIn(field(split(text).entries, "off")) : [];
        await writeTextFile(a.file, text, old);
        if (this.same(a) && this.snap) {
          this.snap = global ? { ...this.snap, text, enabled: true, off, offHere: !on } : { ...this.snap, text, enabled: on };
          if (global) { this.choice.enabled = true; this.choice.offHere = !on; } else this.choice.enabled = on;
        }
      } catch (e) {
        show(a.enabled);
        notify({ title: `Couldn't turn ${a.name} ${on ? "on" : "off"}`, body: message(e), level: "error" });
      }
      cx.notify();
    });
  }

  // Stops a run that's working, waiting on you or (a program) still open, by closing its tab; the first click asks.
  // The 10-minute cap on a script without a tab: run it in a tab, or say 10 minutes. Saves at once
  // unless the form already had other unsaved edits (then it only sets the field, and Save is yours).
  fixCap(how, cx) {
    const c = this.choice, had = this.dirty();
    if (how === "tab") { c.terminal = true; c.keep = false; } else c.timeout = "10m";
    if (had) cx.notify(); else this.save(cx, false, true); // allows nothing: Allow this script stays yours
  }

  // The first press asks (Keep running / Stop it in the row); Stop it, not too soon after, closes the tab.
  stop(r, cx) {
    if (this.stopping !== r.id) { this.calm(); this.stopping = r.id; this.armedAt = Date.now(); cx.notify(); return; }
    if (this.tooSoon()) return;
    this.stopping = null; this.overwriting = false; this.dropAsk = null;
    // A queued run: the switcher passes the ask to the runner, which takes it out of its queue and notes it
    // as skipped (with the sidebar hidden nobody would read it: said, as Log says it). Otherwise its tab closes.
    if (r.status === "queued" && !switcherHere()) { this.awayNote = AWAY; cx.notify(); return; }
    if (r.status === "queued") setShared("workspaces.automation.cancel", { workspace: r.ws, name: r.name, id: r.id, at: Date.now() });
    else run("tab.close", { id: r.tab, confirmed: true });
    cx.notify();
  }

  // Allows the saved check and script as they're shown: the runner may run them from now on.
  allow(cx) {
    const def = this.def(), sel = this.sel;
    const saved = this.lookup(sel);
    if (!def || !saved) return;
    // Exactly what the strip names: a waiting part the editor shows as the record has it (allowParts).
    const { check, script } = allowParts(saved, { check: normCheck(this.checkIn.value()), script: normScript(this.bodyIn.value()), shell: this.choice.run === "shell" });
    if (!check && !script) return;
    const global = scopeOf(saved) === "global";
    setShared("workspaces.automation.allow", { workspace: global ? "*" : def.id, name: saved.name, check, script, at: Date.now() });
    // Only what was allowed changes; a part that still waits keeps waiting.
    const checkOk = check ? true : !(saved.checkAllowed === false || (saved.allowed === false && saved.checkAllowed === undefined && Boolean(saved.check)));
    const scriptOk = script ? true : saved.scriptAllowed !== false;
    const ok = { allowed: checkOk && scriptOk, checkAllowed: checkOk, scriptAllowed: scriptOk };
    if (!saved.replaced && !def.none) updateShared(def.id, saved.name, { ...saved, ...ok, ...(ok.allowed ? { warning: null } : {}) });
    if (global) { const g = this.globals().find((x) => x.name === saved.name); if (g) updateGlobal(g.name, { ...g, ...ok }); }
    this.error = null;
    this.notice = script && check ? "Allowed. Its check and its script run from now on." : script ? "Allowed. Its script runs from now on." : "Allowed. Its check runs before each start from now on.";
    cx.notify();
  }

  // The folder a run would use: its own, else (github) the repo's, else the root.
  folderNow(def) {
    const w = parseWhen(this.whenIn.value());
    const repo = w.kind === "github" ? (w.repo === "*" ? this.ghRepos[0] : this.ghRepos.find((g) => g.folder === w.repo || g.repo === w.repo))?.folder : null;
    const f = this.choice.folder || repo || "";
    return !f ? def.root : f.startsWith("/") || f.startsWith("~") ? f.replace(/^~/, home()) : `${def.root}/${f}`;
  }

  // The fill-ins a run gets, as the runner makes them; with samples, examples of what sets it off.
  runVars(def, sel, folder, event, samples) {
    const d = new Date();
    const w = parseWhen(this.whenIn.value());
    const kind = w.kind === "error" ? null : kindOf(w);
    const own = !samples || !kind ? {} : Object.fromEntries(Object.entries(SAMPLES).filter(([k]) => {
      const key = k === "exit_code" ? "EXIT_CODE" : k.replace(".", "_").toUpperCase();
      return (VARS[kind] ?? []).includes(key) || (kind === "github" && (k === "pr" || k === "issue" ? k === w.what : k === "workflow" && w.what === "ci"));
    }));
    return {
      workspace: def.name, automation: sel.isNew ? this.nameIn.value().trim() : sel.name, folder: tilde(folder), event,
      date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}`, ...own,
    };
  }

  // The saved automation's secret_env, as the runner hands it over (check.js: runCheck, runShellScript):
  // null without any. A new one has none until it's saved (the field is only in its file).
  secretOf(def, sel) {
    const pairs = this.lookup(sel)?.secretEnv ?? [];
    return pairs.length ? { cli: `${appHome()}/mods/ws-switcher/bin/herdr-ws-secret`, pairs, workspace: def.id, automation: `${def.id}/${sel.name}` } : null;
  }

  // Runs the check as written in the box, here and now, in the folder a run would
  // use. Nothing is set off, so the variables for what did (a PR's number) are empty.
  tryCheck(cx) {
    const def = this.def(), sel = this.sel;
    const cmd = normCheck(this.checkIn.value());
    if (!def || !sel || !cmd || this.trying) return;
    const folder = this.folderNow(def);
    this.trying = true;
    this.tried = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const res = await runCheck(exec, cmd, folder, { ...this.runVars(def, sel, folder, "Tried from the Automations screen", false), folder, workspace_id: def.id }, this.secretOf(def, sel));
      this.trying = false;
      if (this.sel === sel) this.tried = { cmd, folder, ...res };
      cx.notify();
    });
  }

  // Try it beside a script: runs the script as written in the box, here and now, with its shell,
  // folder and timeout, and shows how it ended and the start of what it printed. It's your click on
  // what you can read, so it runs whether or not it has been allowed.
  tryScript(cx) {
    const def = this.def(), sel = this.sel, c = this.choice;
    const script = normScript(this.bodyIn.value());
    if (!def || !sel || !script || this.tryingScript) return;
    const folder = this.folderNow(def);
    this.tryingScript = true;
    this.triedScript = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const vars = { ...this.runVars(def, sel, folder, "Tried from the Automations screen", false), folder, workspace_id: def.id };
      const res = await runShellScript(exec, { shell: c.shell, script, folder, vars, timeoutMs: tryLimit(effectiveTimeout({ run: "shell", timeout: c.timeout })), secret: this.secretOf(def, sel) });
      this.tryingScript = false;
      if (this.sel === sel) this.triedScript = { script, folder, ...res };
      cx.notify();
    });
  }

  // Preview: what a run would get, with nothing started. Runs the check (unless it waits to be
  // allowed), then fills in the prompt as the runner would, or lists the script's variables.
  previewRun(cx) {
    const def = this.def(), sel = this.sel, c = this.choice;
    if (!def || !sel || def.none) return;
    this.calm();
    this.freshForm(); // its panel is near the top
    const saved = this.lookup(sel);
    const check = normCheck(this.checkIn.value());
    const waits = Boolean(check) && saved?.checkAllowed === false && check === saved.check;
    const folder = this.folderNow(def);
    const w = parseWhen(this.whenIn.value());
    const event = isSchedule(w) ? "A preview from the Automations screen" : "A preview from the Automations screen, with example values for what sets it off";
    const vars = this.runVars(def, sel, folder, event, true);
    const shell = c.run === "shell";
    const body = shell ? normScript(this.bodyIn.value()) : this.bodyIn.value().replace(/<!--[\s\S]*?-->/g, "").trim();
    const show = (res) => {
      const all = { ...vars, ...(res?.out !== undefined ? { check: res.out } : {}) };
      let text = body;
      if (!shell) {
        text = fillIn(body, all);
        // As the runner does: what set it off at the end, then the check's output, unless the prompt places them.
        // (Startup, wake and a Run now with no text don't get it: nothing is said to have set them off.)
        if (!isSchedule(w) && w.kind !== "error" && w.kind !== "lifecycle" && w.kind !== "link" && !/\{\{\s*(event|text|task|task\.\w+|files?|agent|terminal|space|pr|issue|number|title|url|author|repo|labels|output|upstream|workflow)\s*\}\}/.test(body)) text = [text, event].filter(Boolean).join("\n\n");
        if (all.check && !/\{\{\s*check\s*\}\}/.test(body)) text = [text, `Before you were started, Herdr ran this automation's check (\`${check}\`). It printed:\n${all.check}`].filter(Boolean).join("\n\n");
      }
      return { sel, loading: false, shell, check: !check ? null : waits ? { waits: true } : res, text, env: shell ? checkEnv({ ...all, folder, workspace_id: def.id }) : [], folder, secrets: this.secretOf(def, sel)?.pairs ?? [] };
    };
    if (!check || waits) { this.preview = show(null); cx.notify(); return; }
    this.preview = { sel, loading: true };
    cx.notify();
    cx.spawn(async (cx) => {
      const res = await runCheck(exec, check, folder, { ...vars, folder, workspace_id: def.id }, this.secretOf(def, sel));
      if (this.sel === sel && this.preview?.sel === sel) this.preview = show(res);
      cx.notify();
    });
  }

  // Opens History on a run (the bell's "open" ask: the switcher opens History and shows the run).
  openLog(r) { this.openAt({ kind: "history", ws: r.ws, runId: r.id }); }
  // Asks the switcher to open a bell target (History on a run, Settings > Accounts), and closes.
  openAt(target) {
    const now = Date.now(), q = shared("workspaces.notifications.act");
    const ask = { action: "open", target, id: `${now}-automations-${Math.random().toString(36).slice(2, 7)}`, at: now };
    setShared("workspaces.notifications.act", [...(Array.isArray(q) ? q : []).filter((a) => a && typeof a === "object" && now - (a.at ?? 0) < 15000), ask].slice(-32));
    closeOverlay(props().overlay);
  }

  // Rename…: the Name box under Details, with the name in it; Save writes the new file and trashes the old.
  rename(cx) {
    if (!this.sel || this.sel.isNew || this.busy) return;
    this.renaming = true;
    this.details = true;
    this.nameIn.focus();
    cx.notify();
  }

  // Duplicate: a new one filled in from the saved one, in the same place, named "<name>-copy"
  // (then -copy-2, …). Nothing is written until Create.
  duplicate(cx) {
    const s = this.snap, sel = this.sel;
    if (!s || !sel || sel.isNew || this.busy || this.dirty()) return;
    const taken = this.taken(sel.scope);
    let name = `${s.name}-copy`;
    for (let i = 2; taken.has(name); i++) name = `${s.name}-copy-${i}`;
    this.pick({ scope: sel.scope, name: "", isNew: true }, {
      name, description: s.description, when: s.when, agent: s.agent, model: s.model, effort: s.effort, folder: s.folder,
      check: s.check, card: s.card, keep: s.keep ?? false, remote: s.remote ?? false, enabled: s.enabled, body: s.body, off: s.off ?? [], offHere: s.offHere ?? false, base: s.text,
      // What was allowed of the original: a copy doesn't allow what the original still waits for.
      source: carrySource(this.lookup(sel), s, normScript),
      ...Object.fromEntries(Object.keys(SHELL_DEFAULTS).map((k) => [k, s[k] ?? SHELL_DEFAULTS[k]])),
    }, cx);
    this.manual = true;
  }

  // A global one, as a new one of the same name for this workspace only: saved, it
  // replaces the global one here.
  copyHere(cx) {
    const s = this.snap;
    if (!s || !this.sel || this.sel.scope !== "global") return;
    this.pick({ scope: "workspace", name: "", isNew: true }, {
      name: s.name, description: s.description, when: s.when, agent: s.agent, model: s.model, effort: s.effort, folder: s.folder,
      check: s.check, card: s.card, keep: s.keep ?? false, remote: s.remote ?? false, enabled: true, body: s.body,
      ...Object.fromEntries(Object.keys(SHELL_DEFAULTS).map((k) => [k, s[k] ?? SHELL_DEFAULTS[k]])),
      // As Duplicate: this workspace's copy doesn't allow what the global one still waits for.
      source: carrySource(this.lookup(this.sel), s, normScript),
    }, cx);
    this.manual = true;
  }

  // The switcher's sidebar copy starts it: this dialog's tasks end when it closes.
  // go: from the {{text}} strip (a `link` one), which the first click opens.
  runNow(cx, go = false) {
    if (!this.sel || this.sel.isNew || this.none()) return;
    this.calm();
    if (this.dirty()) { this.error = "Save it first: Run now starts what's saved."; cx.notify(); return; }
    const saved = this.lookup(this.sel);
    if (saved?.replaced) { this.error = `${this.def()?.name ?? "This workspace"} has its own "${saved.name}", which is the one that runs here. Open that one to run it.`; cx.notify(); return; }
    const stale = staleParts(saved, this.snap, normScript);
    if (saved?.allowed === false && (stale.check || stale.script)) { this.error = "It changed on disk since you opened it: Reload from disk, then allow it."; cx.notify(); return; }
    if (saved?.allowed === false) { this.error = `Allow its ${saved.scriptAllowed === false ? "script" : "check"} first: it doesn't start until then.`; cx.notify(); return; }
    if (saved?.trigger?.kind === "link" && !go) { this.askText = true; this.textIn.focus(); cx.notify(); return; }
    const text = go ? this.textIn.value().trim() : "";
    const key = `${this.workspace}/${this.sel.scope}/${this.sel.name}\n${text}`, now = Date.now();
    if (this.ranNow?.key === key && soonAfter(this.ranNow.at, now, SECOND_PRESS_MS)) return;
    this.ranNow = { key, at: now };
    setShared("workspaces.automation.run", { workspace: this.workspace, name: this.sel.name, ...(text ? { text } : {}), at: Date.now() });
    this.askText = false;
    this.textIn.set_value("");
    this.error = null;
    const shell = saved?.run === "shell";
    this.notice = shell ? (saved.terminal ? "Running its script in a tab in the Automations space…" : "Running its script now. Recent runs and History show how it went.")
      : this.snap?.check ? "Starting it as a tab in the Automations space, whatever its check says…" : "Starting it as a tab in the Automations space…";
    cx.notify();
  }

  goTo(r) {
    closeOverlay(props().overlay);
    run("space.select", { id: r.space });
    run("tab.select", { id: r.tab });
  }


  // A row picked in the model box: a provider narrows the box to its models; a model, or
  // what was typed (when it's a model-like word), is set and the box closes.
  findPick(r) {
    if (r.kind === "provider") return this.findSet(`${r.provider}/`);
    const model = r.kind === "model" ? r.id : r.text;
    if (MODEL_WORD.test(model)) this.choice.model = model;
    this.findSet("");
    this.findIn.blur();
  }
  // The model box's text set from here (set_value fires no change): the cursor at its
  // end and the highlight back on the first row.
  findSet(text) {
    this.findIn.set_value(text);
    this.findIn.set_selected_range({ start: text.length, end: text.length });
    this.findHi = 0;
    this.findScroll.scroll_to_item(0);
  }
  // Enter in the model box: the highlighted row.
  findSubmit() {
    const { rows } = typeahead(this.findModels, this.findIn.value());
    const r = rows[Math.min(this.findHi, rows.length - 1)];
    if (r) this.findPick(r);
  }
  // Keys while the model box is open: arrows move the highlight, Tab fills in the
  // highlighted name. Enter is the box's submit. Esc never arrives here: Herdr sends it to the
  // dialog as overlay.close, and closeAction() closes the list first (the dialog stays).
  findKey(e, cx) {
    if (this.focusedIn !== this.findIn) return;
    const { rows } = typeahead(this.findModels, this.findIn.value());
    const r = rows[Math.min(this.findHi, rows.length - 1)];
    if (e.key === "down" || e.key === "up") {
      this.findHi = Math.max(0, Math.min(rows.length - 1, Math.min(this.findHi, rows.length - 1) + (e.key === "down" ? 1 : -1)));
      this.findScroll.scroll_to_item(modelsDraw(rows, this.findHi).at);
    } else if (e.key === "tab" && r && r.kind !== "typed") {
      this.findSet(r.kind === "provider" ? `${r.provider}/` : r.id);
    } else return;
    cx.stop_propagation();
    cx.notify();
  }
  // The model box (knobs.js typeahead): the model set shows in it, lit like a chosen chip,
  // with × back to Default. Clicking it or typing opens the list under it: the providers
  // while nothing is typed, then the models with every word typed, the provider on the
  // right; one row to use what was typed when nothing matches. `who` names the agent.
  modelFind(t, id, models, model, who, clear) {
    const open = this.focusedIn === this.findIn;
    const typed = this.findIn.value();
    const { rows, words: marks, matches } = typeahead(models, typed);
    // At most MODELS_CEILING rows (modellistfacts.js), the highlighted one always; ↑ ↓ walk every one.
    const d = modelsDraw(rows, this.findHi, typed), hi = d.hi;
    const W = 360;
    const box = h_flex().id(`${id}-find`).w(W).h(26).relative()
      .on_key_down((e, cx) => this.findKey(e, cx))
      .child(Input.new(this.findIn).w_full().h(26).px(10).rounded(13).border_1().border_color(open ? t.accent : t.input).bg(t.background)
        .text_size(12).text_color(t.foreground))
      // Set and closed: the model over the box; a click opens it (the box takes the keyboard).
      // (The theme's selected color lets what's under it show, so it sits on the box's own.)
      .when(!open && Boolean(model), (el) => el.child(div().id(`${id}-find-set`).absolute().inset_0().rounded(13).bg(t.background).cursor_text()
        .on_click((_e, cx) => { this.findIn.focus(); cx.notify(); })
        .child(h_flex().size_full().px(10).gap(6).items_center().rounded(13).border_1().border_color(t.accent).bg(t.selected)
          .text_size(12).text_color(t.foreground)
          .child(div().id(`${id}-find-model`).flex_1().min_w(0).truncate().tooltip(model).child(model))
          .child(div().id(`${id}-find-clear`).size(18).flex_none().flex().items_center().justify_center().rounded(9).text_color(t.dim).cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Back to Default")
            .on_click((_e, cx) => { cx.stop_propagation(); clear(); cx.notify(); }).child("×")))));
    const row = (r, i) => h_flex().id(`${id}-find-${i}`).h(28).flex_none().px(8).gap(10).items_center().rounded(6).cursor_pointer()
      .when(i === hi, (el) => el.bg(t.hover))
      .text_size(12).text_color(i === hi || r.kind !== "model" ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.findPick(r); cx.notify(); })
      .when(r.kind === "provider", (el) => el
        .child(div().flex_1().min_w(0).truncate().child(`${r.provider}/`))
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${r.count} models`)))
      .when(r.kind === "typed", (el) => el
        .child(div().id(`${id}-find-typed-${i}`).flex_1().min_w(0).truncate().tooltip(r.text).child(`Use “${r.text}” as typed`))
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(`not in ${who}'s list`)))
      .when(r.kind === "model", (el) => el
        .child(div().w(12).flex_none().text_size(11).text_color(t.accent).child(r.id === model ? "✓" : ""))
        .child(h_flex().flex_1().min_w(0).overflow_hidden()
          .children(markSegments(r.name, marks).map((g) => div().flex_none().when(g.on, (d) => d.text_color(t.foreground).font_semibold()).child(g.text))))
        .when(Boolean(r.provider), (d) => d.child(div().flex_none().text_size(11.5).text_color(t.dim).child(r.provider))));
    const providers = rows.filter((r) => r.kind === "provider").length;
    const count = !typed.trim() ? (providers ? `${models.length} models from ${providers} providers` : `${models.length} models`)
      : matches ? `${matches} match${matches === 1 ? "" : "es"}` : "No match";
    const list = v_flex().id(`${id}-find-list`).w(W).mt(6).rounded(8).shadow_md().border_1().border_color(t.input).bg(t.popover).text_color(t.foreground)
      .on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .child(v_flex().id(`${id}-find-rows`).max_h(8 * 28 + 8).overflow_y_scrollbar().track_scroll(this.findScroll).p(4)
        .children(d.rows.map(({ r, i }) => row(r, i)))
        .when(Boolean(d.more), (el) => el.child(h_flex().h(28).flex_none().px(8).items_center().text_size(12).text_color(t.dim).child(d.more))))
      .child(h_flex().h(24).flex_none().px(10).gap(12).items_center().border_t(1).border_color(t.border).text_size(11).text_color(t.dim)
        .child(div().flex_1().child(count))
        .child(div().flex_none().child("↑↓ move   ↵ pick   esc close")));
    return Popup.new(`${id}-find-popup`, box).when(open, (el) => el.content(list));
  }

  render() {
    const t = theme();
    const def = this.def();
    const bar = this.pauseBar(t, def, this.list().length > 0);
    const p = this.pause(), paused = !def.none && pausedNow(p, Date.now());
    this.drewPaused = paused;
    const shell = v_flex().id("automations").track_focus(this.handle).size_full().min_h(0).bg(t.popover).text_size(13).text_color(t.foreground)
      // A press anywhere takes the closing question back (the ×, Go to and Log keep theirs, so a second click goes),
      // and Delete's and Stop's (their pairs keep theirs). Not while deleting.
      .on_mouse_down("left", (_e, cx) => {
        const armed = !this.busy && (this.confirming || this.stopping || this.overwriting || this.dropAsk);
        if (!this.leaveAsk && !armed && !this.pauseOpen) return;
        this.leaveAsk = null;
        this.pauseOpen = false;
        if (armed) { this.confirming = false; this.stopping = null; this.overwriting = false; this.dropAsk = null; }
        cx.notify();
      })
      // Esc, and Cmd/Ctrl+W, reach a dialog as Herdr's actions, never as keys: claimed here, so the
      // dialog asks, waits or closes the model list first. (It's only ever opened as a dialog.)
      .on_action("overlay.close", (_e, cx) => this.closeAction("overlay.close", cx))
      .on_action("tab.close", (_e, cx) => this.closeAction("tab.close", cx))
      .on_action("pane.close", (_e, cx) => this.closeAction("pane.close", cx))
      .on_key_down((e, cx) => {
        const m = e.modifiers ?? {};
        // Any key typed takes Delete's and Stop's question back.
        if (!this.busy && (this.confirming || this.stopping || this.overwriting || this.dropAsk)) { this.confirming = false; this.stopping = null; this.overwriting = false; this.dropAsk = null; cx.notify(); }
        // No Esc branch: Herdr's Esc comes as overlay.close (above), never as a key here.
        // ⌘S (Ctrl+S elsewhere) is Save, or Create, when that button would take a click.
        if ((m.platform || m.control) && !m.shift && !m.alt && e.key === "s") {
          cx.stop_propagation();
          if (this.sel && !this.blank() && (this.sel.isNew || this.dirty())) this.save(cx);
        }
      })
      .child(h_flex().h(50).flex_none().px(18).gap(8).items_center().border_b(1).border_color(t.border)
        .child(svg("mods/ws-automations/automations.svg").size(16).text_color(t.muted))
        .child(div().text_size(15).font_semibold().child("Automations"))
        .child(div().text_size(12.5).text_color(t.dim).child(def.none ? "for every workspace" : `for ${def.name}`))
        .child(div().flex_1())
        .when(Boolean(bar), (el) => el.child(bar))
        // Close, the Files dialog's icon button: Esc's guarded close (unsaved edits ask first).
        .child(div().id("a-close").size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
          .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Close").on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => this.leave(cx, "x"))
          .child(svg("mods/workspace-chrome/x.svg").size(14))));
    const autos = this.list();
    const own = autos.filter((a) => scopeOf(a) === "workspace");
    // Those for every workspace: the ones that run here, then the ones this workspace replaces.
    const forAll = [...autos.filter((a) => scopeOf(a) === "global"),
      ...this.globals().filter((g) => own.some((o) => o.name === g.name)).map((g) => ({ ...g, replaced: true, everywhere: g.enabled, enabled: false, next: null }))];
    const runs = (shared("workspaces.automation.runs") ?? []).filter((r) => r.ws === def.id);
    const ag = agents(), tm = terminals();
    // On or off at a click: a track with its knob at the right when it's on, in a 36 by 30 box that
    // takes the click and the tooltip (the track alone is a small target in a row that opens it).
    // The box reaches 5px past the track on each side, so the track sits where it always did.
    const toggle = (a) => div().id(`a-sw-${scopeOf(a)}-${a.name}`).w(36).h(30).ml(-5).mr(-5).flex().flex_none().items_center().justify_center().cursor_pointer()
      .tooltip(def.none ? (a.enabled ? "On. Click to turn it off in every workspace" : "Off in every workspace. Click to turn it on")
        : scopeOf(a) !== "global" ? (a.enabled ? "On. Click to turn it off" : "Off. Click to turn it on")
        : a.enabled ? `On in ${def.name}. Click to turn it off here; the other workspaces keep it`
        : a.everywhere === false ? `Off in every workspace. Click to turn it on in ${def.name} only`
        : `Off in ${def.name}. Click to turn it on here`)
      .on_click((_e, cx) => { cx.stop_propagation(); this.toggle(a, cx); })
      .child(h_flex().w(26).h(15).p(2).rounded_full().items_center()
        .bg(a.enabled ? t.accent : t.input).when(a.enabled, (el) => el.justify_end()).when(paused && a.enabled, (el) => el.opacity(0.5))
        .child(div().size(11).rounded_full().bg(t.background)));
    const item = (a) => {
      const on = this.same(a);
      const dot = a.error || (a.allowed === false && a.enabled) ? t.blocked : a.enabled && !paused ? t.done : t.dim;
      // A script: a terminal icon in the dot's place, the same colours.
      const line = (x) => `${x.summary}${x.once ? " · once" : ""}`;
      const mark = a.run === "shell" ? svg("mods/workspace-chrome/terminal.svg").size(13).flex_none().text_color(dot) : div().size(7).flex_none().rounded_full().bg(dot);
      // Its newest run, while that's working, waiting on you, running or queued. (A replaced one doesn't run here.)
      const newest = a.replaced ? null : runs.find((r) => r.name === a.name);
      const now = a.replaced ? null : runState(runs.find((r) => r.name === a.name && (r.status === "started" || r.status === "running" || r.status === "queued")), ag, tm);
      const busy = now === "working" || now === "needs you" || now === "running" || now === "queued" ? now : null;
      // Missed while the Mac was off, and nothing has run since; or its last run hit its timeout.
      // Its newest run needs a look (lookfacts.js): failed, timed out, check failed, missed, no outcome.
      const look = lookWord(newest, notificationsOn());
      if (a.replaced) {
        return h_flex().id(`a-global-${a.name}`).h(46).mx(6).px(8).gap(9).rounded(7).items_center().cursor_pointer()
          .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
          .tooltip(`${a.name}: ${line(a)}. ${def.name} has its own "${a.name}", which is the one that runs here`)
          .on_click((_e, cx) => this.pick({ scope: "global", name: a.name, isNew: false }, null, cx))
          .child(div().size(7).flex_none().rounded_full().bg(t.dim))
          .child(v_flex().flex_1().min_w(0).gap(2)
            .child(div().truncate().text_color(t.muted).child(a.name))
            .child(div().truncate().text_size(11).text_color(t.dim).child(line(a))))
          .child(div().flex_none().text_size(11).text_color(t.dim).child("replaced here"));
      }
      return h_flex().id(`a-${scopeOf(a)}-${a.name}`).h(46).mx(6).px(8).gap(9).rounded(7).items_center().cursor_pointer()
        .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => this.pick({ scope: scopeOf(a), name: a.name, isNew: false }, null, cx))
        .child(mark)
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().id(`a-nm-${scopeOf(a)}-${a.name}`).truncate().text_color(a.enabled ? t.foreground : t.muted).tooltip(a.name).child(a.name))
          .child(div().id(`a-sm-${scopeOf(a)}-${a.name}`).truncate().text_size(11).text_color(a.error ? t.blocked : t.dim)
            .tooltip(a.error ? `Won't run: ${a.error}` : line(a))
            .child(a.error ? "Won't run: open it to see why" : line(a))))
        .child(div().flex_none().text_size(11).text_color(busy === "working" || busy === "running" ? t.working : busy === "queued" ? t.dim : busy || look || a.allowed === false ? t.blocked : t.dim)
          .child(busy ?? (a.allowed === false ? "allow?" : !a.enabled ? "off" : look ?? (a.next && !(paused && inPause(p, a.next)) ? shortTime(a.next) : ""))))
        .child(toggle(a));
    };
    // The ready-made ones nobody has made yet, here or for every workspace.
    const taken = new Set([...autos, ...this.globals()].map((a) => a.name));
    const ready = this.starters.filter((s) => !taken.has(s.name));
    const starter = (s) => {
      const on = Boolean(this.sel?.isNew && this.sel.starter === s.name);
      return h_flex().id(`a-ready-${s.name}`).h(46).mx(6).px(8).gap(9).rounded(7).items_center().cursor_pointer()
        .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((st) => st.bg(t.hover)))
        .tooltip(`${s.description}. Click to read it; nothing runs until you create it`)
        .on_click((_e, cx) => this.useStarter(s, cx))
        .child(div().size(7).flex_none().rounded_full().border_1().border_color(t.dim))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().truncate().text_color(t.muted).child(s.name))
          .child(div().truncate().text_size(11).text_color(t.dim).child(s.summary)))
        .child(div().flex_none().text_size(11).text_color(t.dim).child("add"));
    };
    // At most AUTOS_CEILING rows across both groups (autolistfacts.js), the open one always: "Show 20 earlier" above a
    // slid group, "N more · Show 20 more" under a cut one.
    const drawn = autosDraw(own, forAll, { paged: this.paged ?? null, pin: this.sel && !this.sel.isNew ? autoKey(this.sel.scope, this.sel.name) : null, scopeOf });
    const page = (p, cx) => { this.paged = p; cx.notify(); };
    const cut = (d) => {
      const earlier = earlierLine(d.w), more = moreLine(d.w);
      return [
        ...(earlier ? [h_flex().flex_none().px(14).py(4).items_center().text_size(12)
          .child(div().id(`a-earlier-${d.key}`).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8)).on_click((_e, cx) => page(pressEarlier(d.w), cx)).child(earlier))] : []),
        ...d.rows.map(item),
        ...(more ? [h_flex().flex_none().px(14).py(4).gap(4).items_center().text_size(12).text_color(t.dim).child(`${more.count} ·`)
          .child(div().id(`a-more-${d.key}`).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8)).on_click((_e, cx) => page(pressMore(d.w), cx)).child(more.action))] : []),
      ];
    };
    const group = (text) => div().id(`a-group-${text}`).px(14).pb(4).text_size(11).text_color(t.dim).truncate().tooltip(text).child(text);
    // A new one each time: an element can only be added once.
    const none = () => div().px(14).pb(2).text_size(12).text_color(t.dim).child("None yet.");
    const list = v_flex().w(260).flex_none().min_h(0).border_r(1).border_color(t.border).bg(t.chrome)
      .child(div().p(10).child(h_flex().id("a-new").h(30).px(12).gap(6).items_center().justify_center().rounded(8).cursor_pointer()
        .bg(t.solid).text_color(t.solid_foreground).text_size(12.5).font_medium().hover((s) => s.opacity(0.88))
        .on_click((_e, cx) => this.fresh(cx)).child(svg("mods/workspace-chrome/plus.svg").size(13)).child("New automation")))
      .child(v_flex().id("a-list").flex_1().min_h(0).pb(10).overflow_y_scrollbar()
        .when(!def.none, (el) => el
          .child(group(def.name))
          .children(cut(drawn[0]))
          .when(!own.length, (el) => el.child(none()))
          .child(div().h(12)))
        .child(group("Every workspace"))
        .children(cut(drawn[1]))
        .when(!forAll.length, (el) => el.child(none()))
        .when(Boolean(def.none), (el) => el.child(div().px(14).pt(12).text_size(11.5).text_color(t.dim).child("Show a workspace to see its own, and each one's runs.")))
        .when(ready.length > 0, (el) => el
          .child(div().h(12))
          .child(group("Ready-made"))
          .children(ready.map(starter))));
    return shell.child(h_flex().flex_1().min_h(0).items_stretch().child(list).child(this.editor(t, def)));
  }

  editor(t, def) {
    const pane = v_flex().flex_1().min_w(0).min_h(0);
    if (!this.sel) {
      const words = (s) => platformWords(s, window()?.platform ?? "macos");
      return pane.p(18).gap(10).text_color(t.muted).text_size(12.5)
        .child(div().text_size(14).font_semibold().text_color(t.foreground).child("Pick an automation, or make a new one."))
        .child(div().child(words(`An automation runs by itself: on a schedule, when a task enters a board column, when an agent finishes or needs you, when files change, on GitHub (a PR opened, merged or waiting for your review, CI failing, a label), after another automation, when Herdr starts or the Mac wakes, or when another app calls it.`)))
        .child(div().child(`It starts an agent with a prompt, or runs a shell script with no agent at all (fetching repos, running tests, a backup).`))
        .child(div().child(`New automation asks what it should do, in your words. An agent drafts it, and nothing is saved until you've read it.`))
        .child(div().child(`The ready-made ones under the list are a place to start: open one to read it, change what you like, and Create adds it${def.none ? " for every workspace" : ` to ${def.name} or to every workspace`}.`))
        .child(div().child(`An agent's run is a tab in ${def.none ? "its workspace" : def.name}'s Automations space, made the first time; a script runs unseen, and History keeps what it printed. Your view stays where it is.`))
        .child(div().child(`An automation can have a check: a command Herdr runs first, so nothing starts when there's nothing to do.`))
        .child(div().child(words(`They run while Herdr is open, or all the time with Keep running on, in Settings > Automations. A schedule missed while nothing was running or the Mac slept runs once when it can, if that's within 12 hours. A one-time schedule turns itself off after it runs.`)))
        .child(div().child(`One made for every workspace runs in each of them, as that workspace's own; a workspace's own automation of the same name replaces it there, and its switch in the list turns it off for that workspace alone.`))
        .child(div().child(def.none ? `No workspace is shown, so these are the ones for every workspace. Their files are in ${tilde(globalDir())}.`
          : `${def.name}'s files are in ${tilde(def.dir)}/automations, and the ones for every workspace in ${tilde(globalDir())}.`));
    }
    const sel = this.sel, c = this.choice;
    const global = sel.scope === "global";
    const shell = c.run === "shell";
    const saved = this.lookup(sel);
    const dirty = this.dirty();
    const w = parseWhen(this.whenIn.value());
    const kind = w.kind === "error" ? null : kindOf(w);
    const once = c.once && canOnce(w.kind); // it turns itself off after its first run
    // While paused, the first time after the pause (none while it has no end).
    const held = this.pause(), from = lookFrom(held, Date.now());
    const later = from === null ? null : w.kind === "every" ? (saved && !dirty ? saved.next : null) : nextAt(w, from);
    const next = later && pausedNow(held, Date.now()) && inPause(held, later) ? null : later;
    const drafting = this.drafting === sel;
    const blank = this.blank();
    const ask = this.askState();
    const label_ = (text) => div().pt(14).pb(6).text_size(11.5).text_color(t.dim).child(text);
    const box = (state, mono) => Input.new(state).h(34).px(10).rounded(8).border_1().border_color(this.focusedIn === state ? t.accent : t.input).bg(t.background)
      .text_size(12.8).text_color(t.foreground).when(mono, (el) => el.font_family("JetBrains Mono"));
    // A press on any of these disarms Delete and Stop and resets Esc's question (calm), Delete's own aside.
    // hint: its key, dim after the words (Save's ⌘S).
    // why: a greyed one's reason, in its tooltip.
    const button = (id, text, kind_, action, enabled = true, hint = null, why = null) => h_flex().id(id).h(32).px(13).gap(6).flex_none().items_center().rounded(8).border_1()
      .border_color(kind_ === "primary" ? t.solid : t.input).bg(kind_ === "primary" ? t.solid : t.raised)
      .text_color(kind_ === "primary" ? t.solid_foreground : kind_ === "danger" ? t.blocked : t.foreground)
      .text_size(12.5).font_medium().when(!enabled || this.busy, (el) => el.opacity(0.45))
      .when(enabled, (el) => el.cursor_pointer().hover((st) => st.opacity(0.88)).on_click((e, cx) => { this.calm(id === "a-delete" ? "delete" : null); action(e, cx); }))
      .when(!enabled && Boolean(why), (el) => el.tooltip(why))
      .child(text)
      .when(Boolean(hint), (el) => el.child(div().text_size(11).opacity(0.6).child(hint)));
    // A small quiet button beside a label (Try it, Close).
    const small = (id, text, action, enabled = true) => div().id(id).flex_none().px(9).h(24).flex().items_center().rounded(6).border_1().border_color(t.input)
      .text_size(11.5).text_color(t.muted).when(!enabled, (el) => el.opacity(0.45))
      .when(enabled, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground)).on_click((e, cx) => { this.calm(); action(e, cx); })).child(text);
    // Discard and Reload from disk: the first press reads "Discard changes?" (blocked) in the same
    // button, laid out at that width from the start so nothing beside it moves. `tiny`: the 24px kind.
    const dropButton = (id, text, which, tiny, act) => {
      const asked = this.dropAsk === which;
      return div().id(id).relative().flex_none().h(tiny ? 24 : 32).px(tiny ? 9 : 13).flex().items_center().rounded(tiny ? 6 : 8).border_1()
        .border_color(asked ? t.blocked : t.input).bg(tiny ? t.popover : t.raised).text_size(tiny ? 11.5 : 12.5).when(!tiny, (el) => el.font_medium())
        .when(this.busy, (el) => el.opacity(0.45))
        .when(!this.busy, (el) => el.cursor_pointer().hover((st) => st.opacity(0.88)))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { if (!this.busy) act(cx); })
        .child(div().opacity(0).child("Discard changes?"))
        .child(div().absolute().inset_0().flex().items_center().justify_center()
          .text_color(asked ? t.blocked : tiny ? t.muted : t.foreground).child(asked ? "Discard changes?" : text));
    };
    // A choice chip: highlighted when it's the one chosen.
    const pick = (id, text, on, action) => div().id(id).h(26).px(10).flex().items_center().rounded(13).border_1()
      .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(12)
      .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((st) => st.text_color(t.foreground))
      .on_click((_e, cx) => { this.calm(); action(cx); cx.notify(); }).child(text);
    // On / Off on a saved one: saved at once when nothing else is unsaved, like the list's switch
    // (with other edits it's one more edit, and Save is yours), as the 10-minute fix does.
    const onOff = (set) => (cx) => {
      const had = this.dirty();
      set();
      if (!had && !this.sel?.isNew && this.dirty()) this.save(cx, false, true); // writes on/off; allows nothing
    };
    const chips = (...kids) => h_flex().gap(6).flex_wrap().items_center().children(kids);
    // A label and its chips on one line (Safety & delivery).
    const row = (text, ...kids) => h_flex().pt(6).gap(8).items_center().child(div().w(96).flex_none().text_size(11.5).text_color(t.dim).child(text)).child(chips(...kids));
    // A line cut at the box's edge, with the whole of it in its tooltip.
    const cut = (id, line) => div().id(id).truncate().when(Boolean(line), (el) => el.tooltip(line)).child(line || " ");
    const mono = (id, lines, color) => v_flex().px(10).py(8).rounded(6).bg(t.raised).font_family("JetBrains Mono").text_size(11.5).text_color(color ?? t.muted)
      .children(lines.map((line, i) => cut(`${id}-${i}`, line)));
    // A command to read before it's allowed: every line whole, wrapped, in a box that scrolls when it's long.
    const whole = (id, lines, color) => v_flex().id(id).max_h(220).overflow_y_scrollbar().px(10).py(8).rounded(6).bg(t.raised).font_family("JetBrains Mono").text_size(11.5)
      .text_color(color ?? t.muted).children(lines.map((line) => div().w_full().child(line || " ")));
    const setWhen = (v) => this.whenIn.set_value(v);
    // The github line with one part changed, the rest kept. ev: opened, review-requested, merged, labeled, ci.
    const evNow = w.kind === "github" ? (w.what === "ci" ? "ci" : w.event ?? "opened") : null;
    const setGithub = (patch) => {
      const g = { repo: w.repo, what: w.what === "ci" ? "pr" : w.what, ev: evNow, others: w.others, label: w.label, ...patch };
      const lab = g.label ? ` label:${/\s/.test(g.label) ? JSON.stringify(g.label) : g.label}` : "";
      const by = g.others ? " by others" : "";
      setWhen(g.ev === "ci" ? `github ${g.repo} ci failed`
        : g.ev === "review-requested" ? `github ${g.repo} pr review-requested`
        : g.ev === "merged" ? `github ${g.repo} pr merged${by}${lab}`
        : g.ev === "labeled" && g.label ? `github ${g.repo} ${g.what} labeled:${/\s/.test(g.label) ? JSON.stringify(g.label) : g.label}`
        : `github ${g.repo} ${g.what} opened${by}${lab}`);
    };
    // The other automations here, for After run.
    const others = [...new Set(this.list().map((a) => a.name))].filter((n) => n !== (sel.isNew ? this.nameIn.value().trim() : sel.name));
    const setChain = (patch) => {
      const g = { target: w.target ?? others[0] ?? "name", on: w.on ?? "done", ...patch };
      setWhen(`automation ${g.on === "failed" ? "failed" : "done"} ${g.target}`);
    };
    const columns = columnsOf(def);
    const finish = String(def.board?.finish ?? "review").toLowerCase();
    const firstOf = {
      github: `github ${global ? "*" : this.ghRepos[0]?.folder ?? "owner/name"} pr opened`, schedule: "weekdays 09:00", board: `task enters ${columns.includes(finish) ? finish : columns[columns.length - 1]}`,
      agent: "agent done", files: `files ${folderChoices(def)[0] ?? "inbox"}`, chain: `automation done ${others[0] ?? "name"}`, lifecycle: "startup", link: "link",
    };
    const quick = kind === "schedule" ? [...SCHEDULES.map((x) => pick(`a-q-${x}`, x, this.whenIn.value().trim() === x, () => setWhen(x))),
      pick("a-q-once", "once tomorrow 09:00", w.kind === "once", () => setWhen(onceTomorrow()))]
      : kind === "board" ? columns.map((col) => pick(`a-q-${col}`, label(col), w.column === col, () => setWhen(`task enters ${col}`)))
      : kind === "agent" ? [pick("a-q-done", "Finishes", w.status === "done", () => setWhen("agent done")), pick("a-q-blocked", "Needs you", w.status === "blocked", () => setWhen("agent blocked"))]
      : kind === "files" ? (global ? [] : folderChoices(def)).map((f) => pick(`a-q-f-${f}`, f, w.folder === f, () => setWhen(`files ${f}`)))
      : kind === "github" ? [
        pick("a-q-gh-all", "Every repo", w.repo === "*", () => setGithub({ repo: "*" })),
        ...(global ? [] : this.ghRepos).map((g) => pick(`a-q-gh-${g.folder}`, g.folder, w.repo === g.folder || w.repo === g.repo, () => setGithub({ repo: g.folder }))),
        div().w(8),
        pick("a-q-gh-pr", "PR opened", evNow === "opened" && w.what === "pr", () => setGithub({ what: "pr", ev: "opened" })),
        pick("a-q-gh-review", "PR review requested", evNow === "review-requested", () => setGithub({ what: "pr", ev: "review-requested", others: false, label: null })),
        pick("a-q-gh-merged", "PR merged", evNow === "merged", () => setGithub({ what: "pr", ev: "merged" })),
        pick("a-q-gh-issue", "Issue opened", evNow === "opened" && w.what === "issue", () => setGithub({ what: "issue", ev: "opened" })),
        pick("a-q-gh-ci", "CI failed", evNow === "ci", () => setGithub({ ev: "ci", others: false, label: null })),
        ...(evNow === "labeled" ? [pick("a-q-gh-labeled", `Labeled ${w.label}`, true, () => {})] : []),
        ...(evNow === "opened" || evNow === "merged" ? [pick("a-q-gh-others", "By others only", w.others, () => setGithub({ others: !w.others }))] : []),
      ]
      : kind === "chain" ? [
        ...others.map((n) => pick(`a-q-ch-${n}`, n, w.target === n, () => setChain({ target: n }))),
        div().w(8),
        pick("a-q-ch-done", "When it finishes", w.on === "done", () => setChain({ on: "done" })),
        pick("a-q-ch-failed", "When it fails", w.on === "failed", () => setChain({ on: "failed" })),
      ]
      : kind === "lifecycle" ? [pick("a-q-startup", "On startup", w.event === "startup", () => setWhen("startup")), pick("a-q-wake", "On wake", w.event === "wake", () => setWhen("wake"))]
      : [];
    // A global one runs in every workspace: only the presets and folders they all have.
    const presets = global ? this.globalPresets() : presetsFor(def.id);
    const agentChoices = installedAgents().filter((a) => !presets.some((p) => p.name === a.key));
    // Another agent: a model or effort chosen for a different program doesn't carry over.
    const chooseAgent = (name) => {
      if (programOf(commandOf(def, name).argv) !== programOf(commandOf(def, c.agent).argv)) { c.model = ""; c.effort = ""; c.account = ""; }
      c.agent = name;
      this.modelIn.set_value("");
      this.findSet("");
    };
    const folders = global ? [] : folderChoices(def);
    const boardAgent = boardAgentOf(def);
    // The agent it starts, and the model and effort that will run: its own, else what its command sets.
    const cmd = commandOf(def, c.agent);
    const program = programOf(cmd.argv);
    const knobs = KNOBS[program] ?? null;
    const own = knobsIn(cmd.argv);
    const models = knobs ? [...new Set([...knobs.models, ...(program === "codex" ? this.codexModels : []), ...(this.listed[program] ?? []), ...(own.model ? [own.model] : []), ...(c.model ? [c.model] : [])])] : [];
    const { shown: shownList, more: moreModels } = shownModels(models, this.modelIn.value(), c.model || own.model);
    this.findModels = models;
    const model = c.model || own.model, effort = knobs?.effort ? c.effort || own.effort : null;
    // The account it starts on (pinfacts.js): its own, else its preset's, else the agent's default.
    const acctAgent = shell ? null : accountAgent(program);
    const acctListed = acctAgent ? this.accounts?.[acctAgent] ?? null : null;
    const acctChoices = acctAgent ? accountChoices(acctListed, acctAgent, c.account, { inherited: cmd.preset?.account ?? "" }) : [];
    const acctChosen = acctChoices.find((x) => x.on && x.id) ?? null;
    const acctShown = !shell && (Boolean(c.account) || (Boolean(acctAgent) && showAccounts(acctListed, c.account)));
    const who = `${c.agent || (global ? "each board's agent" : boardAgent)}${cmd.preset && program && program !== cmd.name ? ` (${program})` : ""}`;
    const knobText = [model && `on ${model}`, effort && `${effort} effort`].filter(Boolean).join(", ");
    const where = c.folder || (kind === "github" ? "its repo's folder" : global ? "each workspace's root" : "the root");
    // On a repeating time, only something else than last time starts it (not one that runs once: its first is its run).
    const news = kind === "schedule" && w.kind !== "once" && c.dedupe !== "always" && !once;
    const checkCmd = normCheck(this.checkIn.value());
    const checkLines = checkCmd ? checkCmd.split("\n") : [];
    const script = shell ? normScript(this.bodyIn.value()) : "";
    // Its limit as it would run: a script without a tab stops at 10 minutes whatever it says.
    const limitMs = effectiveTimeout({ run: c.run, timeout: c.timeout });
    const capped = shell && !c.terminal && (limitMs === 0 || limitMs > 600e3);
    const timeoutLabel = capped ? "10 min" : limitMs > 0 ? formatDuration(limitMs) : null;
    const notifyLabel = NOTIFY_WORDS[c.notify || (shell ? "problems" : "results")];
    const runsText = shell
      ? `Runs a ${c.shell || "bash"} script in ${where} (${c.terminal ? (c.keep ? "in a tab, kept open" : "in a tab") : "background"}${timeoutLabel ? `, ${timeoutLabel} timeout` : ""}) · ${notifyLabel}.`
      : `Starts ${who}${knobText ? ` ${knobText}` : ""}${acctChosen ? ` on ${acctChosen.label}` : ""} in ${where}${timeoutLabel ? ` · ${timeoutLabel} timeout` : ""} · ${notifyLabel}${c.card ? " · with a board card" : ""}${c.remote && program === "claude" ? " · shown in the Claude app" : ""}.`;
    const onceText = once ? " Turns itself off after its first run." : "";
    const noKnobs = !shell && ((!knobs && (c.model || c.effort)) || (Boolean(knobs) && !knobs.effort && c.effort));
    // Waiting to be allowed: the saved check or script, as it's still shown here.
    // What the strip names, and Allow allows (allowParts): a waiting part shown as the record has it. It's up
    // whatever else was edited (Save, like Allow, would allow what it names, so it mustn't be hidden).
    const named = allowParts(saved, { check: checkCmd, script, shell });
    const waitsCheck = Boolean(named.check);
    const waitsScript = Boolean(named.script);
    const waits = waitsCheck || waitsScript;
    const allowText = waitsCheck && waitsScript ? "Allow check and script" : waitsScript ? "Allow this script" : "Allow this check";
    // A waiting part that isn't what the editor opened: said, with Reload from disk.
    const stale = staleParts(saved, this.snap, normScript);

    // How another app or a script calls it (and what its Copy puts on the clipboard).
    const callCmd = saved ? `herdr-ws-run ${def.none ? "<workspace>" : def.id} ${saved.name} "optional text"` : "";
    const runs = saved && !saved.replaced ? (shared("workspaces.automation.runs") ?? []).filter((r) => r.ws === def.id && r.name === saved.name).slice(0, 4) : [];
    const ag = agents(), tm = terminals();
    const took = (ms) => (ms < 1000 ? `${ms} ms` : ms < 60e3 ? `${(ms / 1000).toFixed(ms < 10e3 ? 1 : 0)} s` : `${Math.round(ms / 60e3)} min`);
    const runRow = (r) => {
      const state = runState(r, ag, tm);
      const bad = state === "needs you" || state === "needs sign-in" || state === "failed" || state === "no outcome" || state === "missed" || state === "waiting" || state === "timed out" || /^exit [1-9]/.test(state ?? "");
      const color = state === "working" || state === "running" ? t.working : bad ? t.blocked : r.kind === "shell" && /^exit 0$/.test(state ?? "") ? t.done : t.dim;
      const live = state !== "closed" && !r.closed && r.status === "started" && r.tab;
      const text = r.note ? `${r.why}. ${r.note}` : r.kind === "shell" && r.durationMs != null ? `${r.why} · ${took(r.durationMs)}` : r.why;
      // A queued run has Cancel, asked the same way as Stop ("Keep waiting" / "Cancel it").
      const queued = r.status === "queued";
      const stoppable = stoppableRun(r, ag, tm) || queued;
      const asking = stoppable && this.stopping === r.id;
      // A script in the background can't be stopped from here: its row says when it stops by itself.
      const stateWords = state === "running" && r.kind === "shell" ? `running · stops at ${formatDuration(scriptStops(saved?.timeoutMs))}` : state;
      return h_flex().id(`a-run-${r.id}`).h(26).gap(10).items_center().text_size(12)
        .child(div().w(70).flex_none().text_color(t.dim).child(shortTime(r.at)))
        .child(div().id(`a-run-text-${r.id}`).flex_1().min_w(0).truncate().text_color(t.muted).tooltip(text).child(text))
        .child(div().flex_none().text_color(color).child(stateWords))
        .when(stoppable && !asking, (el) => el.child(div().id(`a-stop-${r.id}`).flex_none().px(8).h(22).flex().items_center()
          .rounded(6).border_1().border_color(t.input).text_size(11.5).text_color(queued ? t.foreground : t.blocked).cursor_pointer().hover((st) => st.bg(t.hover))
          .on_click((_e, cx) => this.stop(r, cx)).child(queued ? "Cancel" : "Stop")))
        // Stop asked: the row holds only the question ("Cancel" beside a running job would read as cancelling it).
        .when(stoppable && asking, (el) => el
          .child(div().id(`a-stop-keep-${r.id}`).flex_none().px(9).h(24).flex().items_center().rounded(6).border_1().border_color(t.input)
            .text_size(11.5).text_color(t.muted).cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { if (this.tooSoon()) return; this.stopping = null; this.overwriting = false; cx.notify(); }).child(queued ? "Keep waiting" : "Keep running"))
          .child(div().id(`a-stop-yes-${r.id}`).flex_none().px(9).h(24).flex().items_center().rounded(6).border_1().border_color(t.blocked)
            .text_size(11.5).text_color(t.blocked).cursor_pointer().hover((st) => st.bg(t.hover))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => this.stop(r, cx)).child(queued ? "Cancel it" : "Stop it")))
        .when(Boolean(live) && !asking, (el) => el.child(div().id(`a-go-${r.id}`).flex_none().px(8).h(22).flex().items_center().rounded(6).border_1().border_color(t.input)
          .text_size(11.5).cursor_pointer().hover((st) => st.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => this.leaveFor("go", r, cx)).child("Go to")))
        // Held because its account needs a sign-in: Settings > Accounts, where it's signed in again.
        .when(r.status === "needs_auth", (el) => el.child(div().id(`a-accounts-${r.id}`).flex_none().px(8).h(22).flex().items_center().rounded(6).border_1().border_color(t.input)
          .text_size(11.5).cursor_pointer().hover((st) => st.bg(t.hover))
          .when(!switcherHere(), (el) => el.opacity(0.45)).tooltip(!switcherHere() ? AWAY : `Sign ${r.accountLabel ?? "its account"} in again in Settings > Accounts`)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => this.leaveFor("accounts", r, cx)).child("Open Accounts")))
        // A run that ended (a script's or an agent's): what it printed, or its last message and outcome, is in History.
        .when((Boolean(r.closed) || state === "closed") && !live, (el) => el.child(div().id(`a-log-${r.id}`).flex_none().px(8).h(22).flex().items_center().rounded(6).border_1().border_color(t.input)
          .text_size(11.5).cursor_pointer().hover((st) => st.bg(t.hover))
          // The switcher away: still Log, dimmed, and a click says why in the footer line instead.
          .when(!switcherHere(), (el) => el.opacity(0.45)).tooltip(!switcherHere() ? AWAY : r.kind === "shell" ? "Open this run in History, with what it printed" : "Open this run in History, with its last message and outcome")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => this.leaveFor("log", r, cx)).child("Log")));
    };

    // Describe it: a box for a new one (Draft it), or one line to change what's there (Change it).
    const drafterName = DRAFTER_NAMES[this.drafter ?? this.drafters()[0]] ?? "An agent";
    const working = h_flex().gap(8).items_center()
      .child(svg("mods/workspace-chrome/spinner.svg").size(13).text_color(t.working).spin(900))
      .child(div().text_size(11.5).text_color(t.muted).child(`${drafterName}${(this.drafter ?? this.drafters()[0]) === "claude" ? ` (${DRAFT_MODEL})` : ""} is drafting it…`))
      .child(div().id("a-draft-cancel").flex_none().text_size(11.5).text_color(t.dim).cursor_pointer().hover((st) => st.text_color(t.foreground))
        .on_click((_e, cx) => { this.calm(); this.cancelDraft(cx); }).child("Cancel"));
    const canDraft = !drafting && Boolean(ask.value().trim());
    const askBox = blank
      ? v_flex().pt(4)
        .child(div().pb(8).text_size(12.5).text_color(t.muted).child(`Say what it should do and when, in your own words. ${drafterName} drafts it (an agent, or a shell script when no agent is needed), and you read the draft before it's saved. Enter drafts it; Shift+Enter starts a new line.`))
        .child(div().h(92).flex_none().child(Textarea.new(ask).size_full().p(10).rounded(8).border_1()
          .border_color(this.focusedIn === ask ? t.accent : t.input).bg(t.background).text_size(12.5).text_color(t.foreground)))
        .child(h_flex().pt(8).gap(8).items_center()
          .when(drafting, (el) => el.child(working))
          .when(!drafting, (el) => el.child(div().id("a-manual").text_size(11.5).text_color(t.dim).cursor_pointer().hover((st) => st.text_color(t.foreground))
            .on_click((_e, cx) => { this.calm(); this.manual = true; this.details = true; cx.notify(); }).child("Or fill it in yourself")))
          .child(div().flex_1())
          .child(button("a-draft", "Draft it", "primary", (_e, cx) => this.draft(cx), canDraft)))
      : v_flex().pt(12)
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).child(box(ask)))
          .child(button("a-draft", "Change it", "plain", (_e, cx) => this.draft(cx), canDraft)))
        .when(drafting, (el) => el.child(div().pt(8).child(working)));
    const askNotes = v_flex()
      .when(Boolean(this.draftError), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).child(this.draftError)))
      .when(Boolean(this.draftStale), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.working).child(this.draftStale)))
      .when(Boolean(this.draftNote), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.working).child(`Before you save: ${this.draftNote}`)));

    // What it does, in words: when, what it runs and where, then its check; and what waits for you.
    const summary = v_flex().gap(3)
      .child(div().text_size(13).text_color(w.kind === "error" ? t.blocked : t.foreground)
        .child(w.kind === "error" ? w.error : `${describe(w)}${next ? ` · next ${shortTime(next)}` : ""}${w.kind === "github" ? " · looks every 2 minutes, with your gh login" : ""}`))
      .child(div().text_size(12).text_color(t.muted).child(`${runsText}${onceText}`))
      .when(Boolean(once && saved?.ranOnce && !saved.enabled), (el) => el.child(div().id("a-ran-once").text_size(12).text_color(t.foreground)
        .child(`It ran ${ranAt(saved.ranOnce)} and turned itself off. Turn it on to wait again.`)))
      // Why the saved one won't run, as the runner said. A when line it can't read is the first line above, from the form.
      .when(Boolean(saved?.error) && saved?.trigger?.kind !== "error", (el) => el.child(div().text_size(12).text_color(t.blocked).child(`It won't run: ${saved.error}`)))
      .when(Boolean(checkCmd), (el) => el
        .child(div().pt(2).text_size(12).text_color(t.muted).child(`First, Herdr runs this in ${where}. Nothing ${shell ? "runs" : "starts"} unless it prints something${news ? " new" : ""}:`))
        // Waiting to be allowed (Allow, or Save with edits, allows it as shown): whole, since that's what
        // you're asked to read. Otherwise its first lines.
        .child(div().mt(2).child(waitsCheck ? whole("a-check-whole", checkLines, t.foreground)
          : mono("a-check-lines", [...checkLines.slice(0, 4), ...(checkLines.length > 4 ? [`… ${checkLines.length - 4} more lines`] : [])], t.foreground))))
      .when(Boolean(noKnobs), (el) => el.child(div().text_size(11.5).text_color(t.working).child(knobs ? `${who} doesn't take an effort, so it's left out when it runs.` : `${who} doesn't take a model or effort here, so they're left out when it runs.`)))
      // The cap, from the form as it is now, with its two fixes; the saved copy of that warning is left out.
      .when(capped && (!waits || dirty), (el) => el.child(v_flex().pt(2).gap(6)
        .child(div().text_size(11.5).text_color(t.working).child("Without a tab its script is stopped after 10 min, whatever its timeout says."))
        .child(h_flex().gap(6)
          .child(small("a-cap-tab", "Run in a tab", (_e, cx) => this.fixCap("tab", cx), !this.busy))
          .child(small("a-cap-10m", "Stop at 10 min", (_e, cx) => this.fixCap("10m", cx), !this.busy)))))
      .when((stale.check || stale.script) && !waits, (el) => el.child(v_flex().pt(4).gap(6)
        .child(div().text_size(12).text_color(t.working).child(`Its ${stale.check && stale.script ? "check and script" : stale.check ? "check" : "script"} changed on disk since you opened it, and ${stale.check && stale.script ? "wait" : "waits"} to be allowed. Reload from disk to read ${stale.check && stale.script ? "them" : "it"} here, then allow ${stale.check && stale.script ? "them" : "it"}.`))
        .child(h_flex().child(dropButton("a-reload-stale", "Reload from disk", "stale", true, (cx) => this.reloadStale(cx))))))
      .when(Boolean(saved?.warning) && !waits && !(stale.check || stale.script) && !String(saved?.warning).startsWith("Without a tab"), (el) => el.child(div().text_size(11.5).text_color(t.working).child(saved.warning)))
      // A check or script that came from outside this screen (an agent, the file): yours to allow, as it's saved.
      .when(waits, (el) => el
        .child(div().pt(4).text_size(12).text_color(t.working).child(waitsScript && waitsCheck ? "This script and its check were added outside this screen and haven't been allowed yet, so it won't run. Read them, then allow them."
          : waitsScript ? "This script was added outside this screen and hasn't been allowed yet, so it won't run. Read it below, then allow it."
          : "This check was added outside this screen and hasn't been allowed yet, so it won't start. Read the command above, then allow it."))
        .child(h_flex().pt(6).child(button("a-allow", allowText, "primary", (_e, cx) => this.allow(cx)))));

    // Preview: what a run would get, nothing started.
    const pv = this.preview?.sel === sel ? this.preview : null;
    const pvBadge = !pv || pv.loading ? null
      : !pv.check ? ["No check", t.dim]
      : pv.check.waits ? ["Check not run: allow it first", t.working]
      : pv.check.error ? ["Check failed", t.blocked]
      : pv.check.out ? [`Check passed · ${pv.check.out.split("\n").length === 1 ? "1 line" : `${pv.check.out.split("\n").length} lines`}`, t.done]
      : ["Check printed nothing · nothing would run", t.working];
    const pvLines = pv && !pv.loading ? String(pv.text ?? "").split("\n") : [];
    const previewPanel = !pv ? null : v_flex().mt(10).p(12).gap(8).rounded(8).border_1().border_color(t.accent).bg(t.background)
      .child(h_flex().gap(8).items_center()
        .child(div().text_size(12.5).font_semibold().child("Dry-run preview (nothing started)"))
        .when(Boolean(pvBadge), (el) => el.child(div().px(7).h(20).flex().items_center().rounded(10).bg(t.raised).text_size(11).text_color(pvBadge[1]).child(pvBadge[0])))
        .when(Boolean(pv.loading), (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900)).child(div().text_size(11.5).text_color(t.muted).child("Running the check…")))
        .child(div().flex_1())
        .child(small("a-pv-close", "Close", (_e, cx) => { this.preview = null; cx.notify(); })))
      .when(Boolean(pv.check?.error), (el) => el.child(div().text_size(11.5).text_color(t.blocked).child(pv.check.error)))
      .when(!pv.loading, (el) => el
        .child(div().text_size(11.5).text_color(t.dim).child(pv.shell ? `The ${c.shell} script, in ${tilde(pv.folder)}` : `The prompt, filled in for ${def.name} (${tilde(pv.folder)})`))
        .child(mono("a-pv-lines", [...pvLines.slice(0, 24), ...(pvLines.length > 24 ? [`… ${pvLines.length - 24} more lines`] : [])], t.foreground))
        .when(pv.shell, (el) => el
          .child(div().text_size(11.5).text_color(t.dim).child("With these variables (as data, never put into the script)"))
          .child(mono("a-pv-env", pv.env)))
        // secret_env: each variable by its secret's name; herdr-ws-secret hands the value over, never this screen.
        .when((pv.secrets ?? []).length > 0, (el) => el
          .child(div().text_size(11.5).text_color(t.dim).child(pv.shell ? "Secrets it gets as variables (their values never show here)"
            : "Secrets its check gets as variables; the agent itself isn't given them (their values never show here)"))
          .child(mono("a-pv-secrets", pv.secrets.map((p) => `${p.env}=[secret:${p.name}]`))))
        .when(!isSchedule(w), (el) => el.child(div().text_size(11).text_color(t.dim).child("What sets it off has example values here."))));

    // The body: the agent's prompt, or the script with its own Try it.
    const vars = ["WORKSPACE", "FOLDER", "DATE", "TIME", "EVENT", ...(checkCmd ? ["CHECK"] : []), ...(VARS[kind] ?? []), ...(kind === "github" && w.what === "ci" ? ["WORKFLOW"] : [])];
    const ts = this.triedScript && this.triedScript.script === script ? this.triedScript : null;
    const tsLines = ts ? String(ts.combined ?? "").split("\n").filter((l, i, all) => i < all.length - 1 || l) : [];
    const tsFailed = ts?.outcome === "failed";
    const bodyField = shell
      ? v_flex()
        .child(h_flex().pt(14).pb(6).items_center()
          .child(div().flex_1().text_size(11.5).text_color(t.dim).child(`Script (${c.shell || "bash"})`))
          .child(small("a-try-script", this.tryingScript ? "Running…" : "Try it", (_e, cx) => this.tryScript(cx), Boolean(script) && !this.tryingScript && !def.none)))
        .child(div().h(150).flex_none().child(Textarea.new(this.bodyIn).size_full().p(10).rounded(8).border_1().border_color(this.focusedIn === this.bodyIn ? t.accent : t.input)
          .bg(t.background).text_size(12.5).text_color(t.foreground).font_family("JetBrains Mono")))
        .child(div().pt(6).text_size(11.5).text_color(t.dim).child(`Variables: ${vars.map((v) => `$HERDR_${v}`).join(" ")} (never put into the script itself).`))
        // A check's Try it only reads; a script's is the whole job, done now.
        .when(!def.none, (el) => el.child(div().pt(2).text_size(11.5).text_color(t.muted).child(`Try it runs this script for real in ${tilde(this.folderNow(def))}, with what sets it off left empty, and stops it after ${formatDuration(tryLimit(limitMs))}.`)))
        .when(Boolean(ts), (el) => el.child(v_flex().mt(8).px(10).py(8).gap(4).rounded(6).bg(t.raised)
          .child(div().text_size(11.5).text_color(ts.outcome === "failed" ? t.blocked : t.done)
            .child(`Ran in ${tilde(ts.folder)} · ${ts.timedOut ? "timed out" : `exit ${ts.code ?? "?"}`} · ${took(ts.durationMs ?? 0)}${tsLines.length ? "" : " · it printed nothing"}`))
          // Failed: why, in its own words, then the last lines (stderr comes after stdout); otherwise the first.
          .when(tsFailed && Boolean(ts.summary), (el) => el.child(cut("a-ts-why", ts.summary)))
          .when(tsLines.length > 0, (el) => el.child(v_flex().font_family("JetBrains Mono").text_size(11.5).text_color(t.muted)
            .when(tsFailed && tsLines.length > 8, (el) => el.child(div().text_color(t.dim).child(`… ${tsLines.length - 8} lines before these`)))
            .children((tsFailed ? tsLines.slice(-8) : tsLines.slice(0, 8)).map((line, i) => cut(`a-ts-${i}`, line)))
            .when(!tsFailed && tsLines.length > 8, (el) => el.child(div().text_color(t.dim).child(`… and ${tsLines.length - 8} more lines`)))))))
      : v_flex()
        .child(label_("Prompt: the agent's task"))
        .child(div().h(150).flex_none().child(Textarea.new(this.bodyIn).size_full().p(10).rounded(8).border_1().border_color(this.focusedIn === this.bodyIn ? t.accent : t.input)
          .bg(t.background).text_size(12.5).text_color(t.foreground)))
        .child(div().pt(6).text_size(11.5).text_color(t.dim).child(`Fill-ins: ${[FILLS[kind], kind === "github" && w.what === "ci" && "{{workflow}}", checkCmd && "{{check}} (what the check printed)", "{{event}} {{workspace}} {{folder}} {{date}} {{time}}"].filter(Boolean).join(" · ")}.`))
        .when(kind !== null && kind !== "schedule" && kind !== "lifecycle", (el) => el.child(div().pt(2).text_size(11.5).text_color(t.dim)
          .child("What set it off is added at the end, unless the prompt uses {{event}} or one of the fill-ins above.")));

    // Try it: what the check says here and now.
    const tried = this.tried && this.tried.cmd === checkCmd ? this.tried : null;
    const triedLines = tried?.out ? tried.out.split("\n") : [];
    const starts = shell ? "The script runs" : "An agent starts";
    const triedText = !tried ? null
      : tried.error ? `It failed: ${tried.error}`
      : tried.out ? `It printed ${triedLines.length === 1 ? "one line" : `${triedLines.length} lines`}. ${news ? `${starts} when that differs from the last check, and gets` : `${shell ? "The script would run now" : "An agent would start now"} and get`}:`
      : `It printed nothing, so nothing would ${shell ? "run" : "start"} now.`;
    const checkField = v_flex()
      .child(label_("Check first: optional shell command before starting (one or more lines)"))
      .child(h_flex().gap(8).items_start()
        .child(div().flex_1().min_w(0).h(74).child(Textarea.new(this.checkIn).size_full().px(10).py(8).rounded(8).border_1().border_color(this.focusedIn === this.checkIn ? t.accent : t.input)
          .bg(t.background).text_size(12.5).text_color(t.foreground).font_family("JetBrains Mono")))
        .child(button("a-try", this.trying ? "Trying…" : "Try it", "plain", (_e, cx) => this.tryCheck(cx), Boolean(checkCmd) && !this.trying)))
      .when(kind === "schedule" && !once, (el) => el.child(h_flex().pt(8).gap(8).items_center()
        .child(div().text_size(11.5).text_color(t.dim).child("Same output as last time:"))
        .child(chips(pick("a-dd-skip", "Skip", c.dedupe !== "always", () => { c.dedupe = ""; }), pick("a-dd-always", "Run anyway", c.dedupe === "always", () => { c.dedupe = "always"; })))))
      .child(div().pt(6).text_size(11.5).text_color(t.dim).child(`Herdr runs it with sh in ${where}, as you, each time this is set off. Prints something: ${shell ? "the script runs, with it as $HERDR_CHECK" : "the agent starts and gets it as {{check}}"}. Prints nothing${news ? ", or the same as at the last check" : ""}: nothing ${shell ? "runs" : "starts"}. Empty: it always ${shell ? "runs" : "starts"}. Run now ${shell ? "runs" : "starts"} it either way. Create and Save allow it as it's written here; one that an agent or the file brought waits for Allow this check.`))
      .when(Boolean(checkCmd) && kind !== null && kind !== "schedule" && kind !== "link", (el) => el.child(div().pt(2).text_size(11.5).text_color(t.dim)
        .child("What set it off is in variables, not {{…}}: $HERDR_NUMBER, $HERDR_TITLE, $HERDR_TASK_ID, $HERDR_FILES, $HERDR_OUTPUT and so on. Try it runs with those empty.")))
      .when(Boolean(triedText), (el) => el.child(div().pt(6).text_size(11.5).text_color(tried.error ? t.blocked : tried.out ? t.done : t.muted).child(triedText)))
      .when(triedLines.length > 0, (el) => el.child(v_flex().mt(4).px(8).py(6).rounded(6).bg(t.raised).font_family("JetBrains Mono").text_size(11.5).text_color(t.muted)
        .children(triedLines.slice(0, 6).map((line, i) => cut(`a-tried-${i}`, line)))
        .when(triedLines.length > 6, (el) => el.child(div().text_color(t.dim).child(`… and ${triedLines.length - 6} more`)))));

    const detailsRow = h_flex().id("a-details").mt(16).h(30).gap(6).items_center().cursor_pointer().border_t(1).border_color(t.border).pt(12)
      .on_click((_e, cx) => { this.calm(); this.details = !this.details; cx.notify(); })
      .child(svg(`mods/workspace-chrome/chevron-${this.details ? "down" : "right"}.svg`).size(13).text_color(t.muted))
      .child(div().text_size(12.5).font_medium().child("Details"))
      .child(div().text_size(11.5).text_color(t.dim).child(`${sel.isNew ? "name, " : ""}runs as, when, ${shell ? "shell" : "agent, model"}, folder, check, timeout, notifications`));

    // Timeout, notifications and catch-up: the chip for the default stands for "unset", so the file stays short.
    const defTimeout = shell ? "2m" : "none";
    const sameTime = (a, b) => parseDuration(a) === parseDuration(b);
    const setTimeout_ = (v) => { c.timeout = sameTime(v, defTimeout) ? "" : v; };
    const nowTimeout = c.timeout || defTimeout;
    const timeouts = TIMEOUTS.filter(([v]) => v).map(([v, text]) => pick(`a-to-${v}`, text, sameTime(nowTimeout, v), () => setTimeout_(v)));
    const customTimeout = c.timeout && !TIMEOUTS.some(([v]) => v && sameTime(c.timeout, v)) ? [pick("a-to-custom", c.timeout, true, () => {})] : [];
    const defNotify = shell ? "problems" : "results";
    const notifies = NOTIFIES.map(([v, text]) => pick(`a-nt-${v}`, text, (c.notify || defNotify) === v, () => { c.notify = v === defNotify ? "" : v; }));
    const misses = MISSES.map(([v, text]) => pick(`a-ms-${v}`, text, (c.missed || "run") === v, () => { c.missed = v === "run" ? "" : v; }));

    const secretPairs = saved?.secretEnv ?? [];
    const secretWords = `Secrets: ${secretPairs.map((p) => `${p.env} from ${p.name}`).join(", ")}`;
    const details = v_flex()
      .when(sel.isNew || this.renaming, (el) => el.child(label_("Name: its file's name, and what herdr-ws-run calls it")).child(box(this.nameIn)))
      .child(label_("Description")).child(box(this.descIn))
      .child(label_("Runs as"))
      .child(chips(pick("a-run-agent", "Agent", !shell, () => { c.run = "agent"; c.terminal = false; }),
        pick("a-run-shell", "Shell script", shell, () => { c.run = "shell"; c.card = false; this.preview = null; })))
      .child(label_("When"))
      .child(chips(...KINDS.map(([k, text]) => pick(`a-k-${k}`, text, kind === k, () => { if (kind !== k) setWhen(firstOf[k]); }))))
      .child(div().pt(8).child(box(this.whenIn, true)))
      .when(quick.length > 0, (el) => el.child(div().pt(8).child(chips(...quick))))
      .when(w.kind === "error", (el) => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).child(w.error)))
      // By hand never starts by itself, and a one-time date turns itself off anyway.
      .when(w.kind !== "link" && w.kind !== "once", (el) => el.child(div().pt(2).child(row("After it runs",
        pick("a-once-no", "Stays on", !c.once, () => { c.once = false; }), pick("a-once-yes", "Turns itself off", c.once, () => { c.once = true; })))))
      .when(shell, (el) => el
        .child(label_("Shell"))
        .child(chips(...SHELLS.map((x) => pick(`a-sh-${x}`, x, c.shell === x, () => { c.shell = x; }))))
        .child(label_("Runs in"))
        .child(chips(pick("a-tm-bg", "Background", !c.terminal, () => { c.terminal = false; c.keep = false; }),
          pick("a-tm-tab", "In a tab", c.terminal && !c.keep, () => { c.terminal = true; c.keep = false; }),
          pick("a-tm-keep", "Keep tab open", c.terminal && c.keep, () => { c.terminal = true; c.keep = true; })))
        .child(div().pt(6).text_size(11.5).text_color(t.dim).child(c.terminal ? "A tab in the Automations space runs it, so you can watch; History keeps how it ended." : "It runs unseen; History keeps its exit code and what it printed. Without a tab it stops at 10 minutes.")))
      .when(!shell, (el) => el
        .child(label_(global ? "Agent: a preset for every workspace, or each board's agent" : "Agent: a preset, or the board's agent"))
        .child(chips(pick("a-ag-default", global ? "Each board's" : `Board's (${boardAgent})`, !c.agent, () => chooseAgent("")),
          ...presets.map((p) => pick(`a-ag-${p.name}`, p.name, c.agent === p.name, () => chooseAgent(p.name))),
          // The installed agents, as they come: picking one shows its own models and efforts.
          ...agentChoices.map((a) => pick(`a-ag-${a.key}`, a.name, c.agent === a.key, () => chooseAgent(a.key))),
          ...(c.agent && !presets.some((p) => p.name === c.agent) && !agentChoices.some((a) => a.key === c.agent) ? [pick("a-ag-other", c.agent, true, () => {})] : [])))
        .when(Boolean(knobs), (el) => el
          .child(label_(cmd.preset ? `Model: Default is what ${cmd.name} sets` : "Model"))
          // A long list: Default, then the box that suggests as you type.
          .when(models.length > SHORT_LIST, (el) => el.child(h_flex().gap(6).items_center()
            .child(pick("a-model-default", own.model ? `Default (${own.model})` : "Default", !c.model, () => { c.model = ""; }))
            .child(this.modelFind(t, "a", models, c.model || null, program, () => { c.model = ""; }))))
          .when(models.length <= SHORT_LIST, (el) => el.child(h_flex().gap(6).flex_wrap().items_center()
            .child(pick("a-model-default", own.model ? `Default (${own.model})` : program === "codex" && this.codexModels[0] ? `Default (${this.codexModels[0]})` : "Default", !c.model, () => { c.model = ""; }))
            .children(shownList.map((m) => pick(`a-model-${m}`, m, c.model === m, () => { c.model = m; this.modelIn.set_value(""); })))
            .child(div().w(190).child(Input.new(this.modelIn).h(26).px(8).rounded(13).border_1().border_color(this.focusedIn === this.modelIn ? t.accent : t.input).bg(t.background).text_size(11.5).text_color(t.foreground)))))
          .when(models.length <= SHORT_LIST && moreModels > 0, (el) => el.child(div().pt(6).text_size(11.5).text_color(t.dim)
            .child(this.modelIn.value().trim() ? `${moreModels} more like that: type more of the name.` : `${program} lists ${models.length} models: type part of a name to find one.`)))
          .when(Boolean(knobs.effort), (el) => el
            .child(label_("Effort"))
            .child(h_flex().gap(6).flex_wrap()
              .child(pick("a-effort-default", own.effort ? `Default (${own.effort})` : "Default", !c.effort, () => { c.effort = ""; }))
              .children((knobs.effort?.levels ?? []).map((l) => pick(`a-effort-${l}`, l, c.effort === l, () => { c.effort = l; }))))))
        // Account: which of Settings > Accounts' sign-ins it starts on. A gone one is marked, a signed-out one says so.
        .when(acctShown, (el) => el
          .child(label_(cmd.preset?.account ? `Account: Default is what ${cmd.name} sets` : "Account"))
          .child(chips(...(acctAgent ? acctChoices : [{ id: "", label: "Default", on: false }, { id: c.account, label: c.account, on: true, missing: false }])
            .map((x) => pick(`a-acct-${x.id || "default"}`, x.signedOut ? `${x.label} · signed out` : x.label, x.on, () => { c.account = x.id; }))))
          .when(!acctAgent && Boolean(c.account), (el) => el.child(div().pt(6).text_size(11.5).text_color(t.working).child(`${who} doesn't start on an account, so account: ${c.account} is left out when it runs.`)))
          .when(Boolean(acctAgent) && acctChoices.some((x) => x.on && x.missing), (el) => el.child(div().pt(6).text_size(11.5).text_color(t.blocked).child("That account isn't in Settings > Accounts any more: its runs won't start until you pick another or add it again.")))
          .when(Boolean(acctAgent) && acctChoices.some((x) => x.on && x.signedOut), (el) => el.child(div().pt(6).text_size(11.5).text_color(t.working).child("Signed out: its runs won't start until it's signed in again in Settings > Accounts.")))))
      .child(label_(global ? "Folder: where it runs, in each workspace" : "Folder: where it runs"))
      .child(chips(pick("a-fo-root", kind === "github" ? "Its repo's folder" : "Root", !c.folder, () => { c.folder = ""; }),
        ...folders.map((f) => pick(`a-fo-${f}`, f, c.folder === f, () => { c.folder = f; })),
        ...(c.folder && !folders.includes(c.folder) ? [pick("a-fo-other", c.folder, true, () => {})] : [])))
      .child(checkField)
      .child(label_("Safety & delivery"))
      .child(row("Timeout", ...timeouts, ...customTimeout))
      .when(capped && limitMs !== 120e3, (el) => el.child(div().pt(4).text_size(11.5).text_color(t.working).child("Without a tab a script stops at 10 minutes: choose In a tab for longer.")))
      .child(row("Notifications", ...notifies))
      .when(kind === "schedule" && w.kind !== "once", (el) => el.child(row("If missed", ...misses)))
      // The secrets its saved file hands over (secret_env), by name: read-only here.
      .when(secretPairs.length > 0, (el) => el.child(v_flex().pt(10).gap(2)
        .child(div().id("a-secrets").truncate().text_size(12).text_color(t.foreground).tooltip(secretWords).child(secretWords))
        .child(div().text_size(11.5).text_color(t.dim).child("Set with herdr-ws-run --add --secret-env VAR=name"))))
      .when(!shell, (el) => el
        .child(label_("Each run"))
        .child(chips(pick("a-card-no", "Just its tab", !c.card, () => { c.card = false; }), pick("a-card-yes", "A tab and a board card", c.card, () => { c.card = true; })))
        .child(label_("When it finishes"))
        .child(chips(pick("a-keep-no", "Close the tab", !c.keep, () => { c.keep = false; }), pick("a-keep-yes", "Keep it open", c.keep, () => { c.keep = true; })))
        .when(c.keep, (el) => el.child(div().pt(6).text_size(11.5).text_color(t.dim).child("Its newest three runs stay open. Right for one that asks you questions: an agent that ends its turn with a question looks finished.")))
        .when(!c.keep, (el) => el.child(div().pt(6).text_size(11.5).text_color(t.dim).child(c.card ? "With a board card, each run's tab stays open: when the card gets a pull request, its agent hears about checks and reviews there." : "The tab closes a few seconds after the agent is done, unless it's waiting on you, its helpers are still at work or you're looking at it. History lists the run, with Resume.")))
        // Remote Control (Claude only): off by default, so a run doesn't stay in the Claude app's
        // list; On starts each run with --remote-control <its name> (the launcher's --remote).
        .when(program === "claude", (el) => el
          .child(label_("Remote Control"))
          .child(chips(pick("a-rc-off", "Off", !c.remote, () => { c.remote = false; }), pick("a-rc-on", "On", c.remote, () => { c.remote = true; })))
          .child(div().pt(6).text_size(11.5).text_color(t.dim).child(c.remote
            ? `Each run shows in the Claude app and on claude.ai as "${(sel.isNew ? this.nameIn.value().trim() : sel.name) || "this automation"}", where you can watch it and answer it. It stays in that list after its tab closes, until you archive it there.`
            : "Runs don't show in the Claude app."))));

    // A global one: the other workspaces it's off in; whether this workspace's own replaces it;
    // and for a workspace's own, the global one of the same name it replaces.
    const offElsewhere = global ? (this.snap?.off ?? []).filter((x) => x !== def.id).map((x) => defOf(x)?.name ?? x) : [];
    const typed = sel.isNew ? this.nameIn.value().trim() : sel.name;
    const replacedHere = global && typed && this.taken("workspace").has(typed);
    const replacesGlobal = !global && !blank && typed && this.globals().some((g) => g.name === typed) ? typed : null;
    // Each opens at its top: the position is in formScroll, which freshForm() renews per automation opened.
    const title = sel.isNew ? (this.drafted || this.manual ? this.nameIn.value().trim() || "New automation" : "New automation") : sel.name;
    const form = v_flex().id(`a-form-${sel.isNew ? "+new" : `${sel.scope}-${sel.name}`}`).flex_1().min_h(0).px(18).pt(18).pb(8).overflow_y_scrollbar().track_scroll(this.formScroll)
      .child(h_flex().gap(10).items_center()
        .child(div().text_size(16).font_semibold().child(title))
        .when(!sel.isNew || Boolean(def.none), (el) => el.child(div().px(8).h(22).flex().flex_none().items_center().rounded(11).bg(t.raised).text_size(11.5).text_color(t.muted)
          .child(global ? "Every workspace" : `Only in ${def.name}`)))
        // A script: a quiet pill, so it reads as one before anything else.
        .when(shell && !blank, (el) => el.child(h_flex().px(8).h(22).gap(5).flex_none().items_center().rounded(11).bg(t.selected).text_size(11.5).text_color(t.accent)
          .child(svg("mods/workspace-chrome/terminal.svg").size(12).text_color(t.accent)).child("Shell")))
        .when(dirty && !blank, (el) => el.child(div().text_size(11.5).text_color(t.working).child(this.drafted ? "drafted, not saved" : "unsaved")))
        .child(div().flex_1())
        .when(!blank && !global, (el) => el.child(chips(pick("a-on", "On", c.enabled, onOff(() => { c.enabled = true; })), pick("a-off", "Off", !c.enabled, onOff(() => { c.enabled = false; }))))))
      // A new one: where it runs. Changing it keeps only what the other kind can have.
      .when(sel.isNew && !def.none, (el) => el.child(h_flex().pt(10).pb(6).gap(8).items_center()
        .child(div().text_size(11.5).text_color(t.dim).child("Runs in"))
        .child(chips(
          pick("a-scope-ws", `Only ${def.name}`, !global, () => { sel.scope = "workspace"; c.offHere = false; }),
          pick("a-scope-global", "Every workspace", global, () => {
            sel.scope = "global";
            if (c.agent && !this.globalPresets().some((x) => x.name === c.agent) && !installedAgents().some((a) => a.key === c.agent)) c.agent = "";
            if (/^[/~]/.test(c.folder)) c.folder = "";
          })))))
      // A global one: on, off here, or off everywhere.
      .when(global && !blank, (el) => el.child(h_flex().pt(10).gap(8).items_center()
        .child(chips(...[
          pick("a-on", "On", c.enabled && !c.offHere, onOff(() => { c.enabled = true; c.offHere = false; })),
          !def.none && pick("a-off-here", `Off in ${def.name}`, c.enabled && c.offHere, onOff(() => { c.enabled = true; c.offHere = true; })),
          pick("a-off", "Off everywhere", !c.enabled, onOff(() => { c.enabled = false; }))].filter(Boolean)))
        .when(c.enabled && offElsewhere.length > 0, (el) => el.child(div().id("a-off-elsewhere").min_w(0).truncate().text_size(11.5).text_color(t.dim)
          .tooltip(`${def.none ? "Off" : "Also off"} in ${offElsewhere.join(", ")}`).child(`${def.none ? "Off" : "Also off"} in ${offElsewhere.join(", ")}`)))))
      .when(Boolean(sel.isNew && sel.starter), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.dim)
        .child(this.starters.find((s) => s.name === sel.starter)?.enabled !== false ? "A ready-made automation. Nothing runs until you create it: read it, choose where it runs and change what you like."
          : c.enabled ? "A ready-made automation whose work can't be taken back. With On picked it starts by itself as soon as you create it."
          : "A ready-made automation that starts off, because what it does can't be taken back. Read it and create it: Run now starts it once, its switch turns it on.")))
      .when(Boolean(replacedHere), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.working)
        .child(`${def.name} has its own "${sel.name}", which is the one that runs here. This one runs in the other workspaces.`)))
      .when(Boolean(replacesGlobal), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.working)
        .child(`There's a "${replacesGlobal}" for every workspace. This one replaces it in ${def.name}.`)))
      .child(askBox)
      .child(askNotes)
      .when(!blank, (el) => el
        .child(label_("What it does"))
        .child(summary)
        .when(Boolean(previewPanel), (el) => el.child(previewPanel))
        .child(bodyField)
        .child(detailsRow)
        .when(this.details, (el) => el.child(details))
        .when(Boolean(saved), (el) => el
          .child(label_("Recent runs"))
          .when(!runs.length, (el) => el.child(div().text_size(12).text_color(t.dim).child(def.none ? "Each workspace lists its own runs of it." : "None yet.")))
          .children(runs.map(runRow))
          .child(label_("From another app or a script"))
          .child(h_flex().gap(8).items_center()
            .child(div().id("a-call").flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).font_family("JetBrains Mono").tooltip(callCmd).child(callCmd))
            // Copy, then "Copied" for a moment; wide enough for either, so nothing moves. Not with no
            // workspace shown: "<workspace>" pasted in a shell is a redirect.
            .when(!def.none, (el) => el.child(div().id("a-copy-call").flex_none().w(62).h(24).flex().items_center().justify_center().rounded(6).border_1().border_color(t.input)
              .text_size(11.5).text_color(t.muted).cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => {
                this.calm();
                cx.write_to_clipboard(callCmd);
                const at = Date.now();
                this.copiedCmd = { text: callCmd, at };
                cx.timer.after(2000, (cx) => { if (this.copiedCmd?.at === at) { this.copiedCmd = null; cx.notify(); } });
                cx.notify();
              })
              .child(this.copiedCmd?.text === callCmd ? "Copied" : "Copy"))))));
    // Run now waits while something waits to be allowed; Save stays for an edit (saving allows what's written).
    const canRun = !saved?.replaced && saved?.allowed !== false;
    // runNow()'s own words for why it waits.
    const runWhy = saved?.replaced ? `${def.name} has its own "${saved.name}", which is the one that runs here`
      : saved?.allowed === false && (stale.check || stale.script) ? "It changed on disk since you opened it: Reload from disk, then allow it"
      : saved?.allowed === false ? `Allow its ${saved.scriptAllowed === false ? "script" : "check"} first: it doesn't start until then` : null;
    // Log pressed while the switcher was away: said until the next press, typing, or the switcher's back.
    const away = this.awayNote && !switcherHere() ? this.awayNote : null;
    const fileLine = this.snap?.file ? tilde(this.snap.file) : sel.isNew && !blank ? `New · will save to ${tilde(`${this.dirOf(sel.scope)}/${typed || "…"}.md`)}` : "";
    const saveKey = window()?.platform === "macos" ? "⌘S" : "Ctrl+S";
    // Delete asked: the footer holds only the question. Cancel where Delete was, the delete itself
    // in the danger fill beside it (the name cut, with a tooltip, when long), and where it goes.
    const armed = this.confirming && !sel.isNew;
    const delWords = `Delete “${sel.name}”`;
    const askDelete = h_flex().gap(8).items_center()
      .child(h_flex().id("a-del-cancel").h(32).px(13).flex_none().items_center().rounded(8).border_1().border_color(t.input).bg(t.raised)
        .text_size(12.5).font_medium().text_color(t.foreground).when(this.busy, (el) => el.opacity(0.45))
        .when(!this.busy, (el) => el.cursor_pointer().hover((st) => st.opacity(0.88)))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { if (this.busy || this.tooSoon()) return; this.confirming = false; cx.notify(); }).child("Cancel"))
      .child(h_flex().id("a-del-yes").h(32).px(13).flex_none().max_w(300).items_center().rounded(8).border_1().border_color(t.blocked).bg(t.blocked)
        .text_size(12.5).font_medium().text_color(t.solid_foreground).when(this.busy, (el) => el.opacity(0.45))
        .when(!this.busy, (el) => el.cursor_pointer().hover((st) => st.opacity(0.88)))
        .when(!this.busy && sel.name.length > 30, (el) => el.tooltip(delWords))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => this.remove(cx)).child(div().min_w(0).truncate().child(this.busy ? "Deleting…" : delWords)))
      .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.muted).child(`${global ? "From every workspace. " : ""}It goes to the ${trashName()}.`));
    return pane
      .child(form)
      .child(v_flex().flex_none().px(18).pb(14).pt(8).border_t(1).border_color(t.border)
        .when(armed, (el) => el.child(askDelete))
        .when(!armed, (el) => el
        // Closing would drop something: the question, in place of any other line.
        .when(Boolean(this.leaveAsk), (el) => el.child(div().pb(8).text_size(11.5).text_color(t.working).child(LEAVE_ASK[this.leaveAsk] ?? GO_ASK)))
        .when(!this.leaveAsk && Boolean(away), (el) => el.child(div().pb(8).text_size(11.5).text_color(t.muted).child(away)))
        // Save found the file changed on disk: say so, with Overwrite and Reload from disk (Overwrite asks first).
        .when(!this.leaveAsk && !away && this.conflict && !sel.isNew, (el) => el.child(v_flex().pb(8).gap(6)
          .child(div().text_size(11.5).text_color(t.blocked).child("The file changed on disk while you were editing."))
          .child(h_flex().gap(8).items_center()
            .when(!this.overwriting, (el) => el
              .child(small("a-overwrite", "Overwrite", (_e, cx) => this.overwrite(cx), !this.busy))
              .child(dropButton("a-reload", "Reload from disk", "reload", true, (cx) => this.reloadDisk(cx))))
            .when(this.overwriting, (el) => el
              .child(div().id("a-overwrite-cancel").flex_none().px(9).h(24).flex().items_center().rounded(6).border_1().border_color(t.input)
                .text_size(11.5).text_color(t.muted).cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click((_e, cx) => { if (this.tooSoon()) return; this.overwriting = false; cx.notify(); }).child("Cancel"))
              .child(div().id("a-overwrite-yes").flex_none().min_w(0).max_w(300).px(9).h(24).flex().items_center().rounded(6).border_1().border_color(t.blocked)
                .text_size(11.5).text_color(t.blocked).cursor_pointer().hover((st) => st.bg(t.hover))
                .when(sel.name.length > 30, (el) => el.tooltip(`Overwrite “${sel.name}”`))
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click((_e, cx) => this.overwrite(cx)).child(div().min_w(0).truncate().child(`Overwrite “${sel.name}”`)))))))
        // Under the strip too: a question (picking another one over your edits) or Save's own reason must show.
        .when(!this.leaveAsk && !away && Boolean(this.error), (el) => el.child(div().pb(8).text_size(11.5).text_color(t.blocked).child(this.error)))
        .when(!this.leaveAsk && !away && !this.conflict && !this.error && Boolean(this.notice), (el) => el.child(div().pb(8).text_size(11.5).text_color(t.done).child(this.notice)))
        // Run now on a `link` one: the {{text}} it gets, if any; Enter or Start runs it.
        .when(this.askText && !sel.isNew, (el) => el.child(h_flex().pb(8).gap(8).items_center()
          .child(div().flex_1().min_w(0).child(box(this.textIn)))
          .child(button("a-run-go", "Start", "plain", (_e, cx) => this.runNow(cx, true), canRun, null, runWhy))
          .child(small("a-run-cancel", "Cancel", (_e, cx) => { this.askText = false; this.textIn.set_value(""); cx.notify(); }))))
        .child(h_flex().gap(8).items_center()
          .when(!sel.isNew, (el) => el.child(button("a-delete", "Delete", "danger", (_e, cx) => this.remove(cx))))
          // Rename… and Duplicate while nothing is unsaved (Duplicate copies what's saved; with edits,
          // Discard takes their room, so the footer fits as it did).
          .when(!sel.isNew && !dirty, (el) => el
            .child(button("a-rename", "Rename…", "plain", (_e, cx) => this.rename(cx)))
            .child(button("a-duplicate", "Duplicate", "plain", (_e, cx) => this.duplicate(cx))))
          .when(!sel.isNew && global && !replacedHere && !def.none, (el) => el.child(button("a-custom", `Change for ${def.name}`, "plain", (_e, cx) => this.copyHere(cx), !dirty, null, "Save or discard its changes first")))
          .child(div().id("a-file").flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).when(Boolean(fileLine), (el) => el.tooltip(fileLine)).child(fileLine))
          .when(!blank && !def.none, (el) => el.child(button("a-preview", pv ? "Preview again" : "Preview", "plain", (_e, cx) => { if (!this.justSlid()) this.previewRun(cx); }, !pv?.loading)))
          .when(!sel.isNew && !def.none && !this.askText, (el) => el.child(button("a-run", "Run now", "plain", (_e, cx) => { if (!this.justSlid()) this.runNow(cx); }, canRun, null, runWhy)))
          // Discard while there are unsaved edits, Cancel on a new one: directly left of Save.
          .when(!sel.isNew && dirty, (el) => el.child(dropButton("a-discard", "Discard", "discard", false, (cx) => { if (this.dropPress("discard", cx)) this.discard(cx); })))
          .when(sel.isNew, (el) => el.child(button("a-cancel", "Cancel", "plain", (_e, cx) => this.cancelNew(cx))))
          .child(button("a-save", sel.isNew ? "Create" : "Save", "primary", (_e, cx) => this.save(cx), !blank && (sel.isNew || dirty), saveKey)))));
  }
}
