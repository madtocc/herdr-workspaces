// Agent presets: see, make and edit them. A dialog the sidebar footer's
// "Agent presets" row (ws-chrome) opens with props { workspace } (null: no
// workspace shown).
//
// Global presets are herdr-core's templates (~/.config/herdr-core/templates,
// which `hc run <name>` also starts); a workspace's own are in
// ~/.herdr/workspaces/<id>/agents and win over a global one by name. The format
// is herdr-core's: front matter `description` and `command` (values as written),
// instructions as the body. Other front matter lines (ready, submit, …) are kept.
// `guide: off` leaves Herdr's global guide (~/.herdr/AGENTS.md) out for that
// preset; the editor's "Herdr guide" choice writes it. The switches for every
// agent live in Settings > Agents (ws-settings).
// `account: <id>` starts its Claude, Codex or Antigravity on that account of Settings > Accounts
// (pinfacts.js); the editor's Account chips write it (shown when the agent has more than one account,
// or one is chosen). The launcher reads it from the preset's file, so it holds however the preset is
// started; an automation's own account wins over it.
//
// A command that names one Claude version (claude-opus-5-5, not opus) is marked "pinned" in the list,
// and the editor says so under Model, with Use latest beside it (latestfacts.js).
//
// The switcher loads presets into shared "workspaces.presets"; this writes the
// files and updates that list at once, and the switcher's folder watch confirms
// it. Start asks the switcher to run one (shared "workspaces.launch"), because a
// dialog's tasks end when it closes.
//
// The same mod is the Start dialog, props { start: <preset name>, workspace }:
// the preset, where it will run, and a task for its first message (optional).
// From a pane header's split picker (ws-pane) it also gets split: { pane, direction }; Start passes
// it on (shared "workspaces.launch"), and the switcher starts the preset beside that pane.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, TextareaState, Textarea, Popup, ScrollHandle } from "gpui-base";
import { theme, shared, setShared, props, openOverlay, closeOverlay, home, appHome, checking, readTextFile, writeTextFile, notify, spaces, panes, focused, window, knownAgents } from "herdr";
import { exec } from "./posix.js";
import { moreLine, earlierLine, pressMore, pressEarlier } from "./longlistfacts.js";
import { presetsDraw, presetKey } from "./presetlistfacts.js";
import { modelsDraw } from "./modellistfacts.js";
import { ACCOUNT_AGENTS, accountValue, accountChoices, showAccounts } from "./pinfacts.js";
import { pinnedModel } from "./latestfacts.js";
import { KNOBS, words, joinWords, programOf, flagValue, configValue, withFlag, withEffort, swapProgram, configModels, listable, keptModels, listModels, shownModels, SHORT_LIST, typeahead, markSegments } from "./knobs.js";
// The system's trash by its name: the Recycle Bin on Windows, the Trash elsewhere.
const trashName = () => (window()?.platform === "windows" ? "Recycle Bin" : "Trash");

// herdr-core's own folder (templates, config.toml): %APPDATA%\herdr-core on Windows.
const coreDir = () => window()?.platform === "windows" ? `${home()}/AppData/Roaming/herdr-core` : `${home()}/.config/herdr-core`;
const templatesDir = () => `${coreDir()}/templates`;
const modKey = () => (window()?.platform === "macos" ? "⌘" : "Ctrl+");
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
// Moves a file to the Trash ($1), or into $2 where there's no Trash command. Prints where.
const TRASH = `
if command -v trash >/dev/null 2>&1; then trash "$1" && echo Trash && exit 0; fi
if command -v gio >/dev/null 2>&1; then gio trash "$1" && echo Trash && exit 0; fi
mkdir -p "$2" && mv "$1" "$2/" && echo "$2"`;

// The kit's Textarea takes Cmd/Ctrl+Enter itself: it puts a line break at the cursor, then
// emits submit with `secondary`. That break isn't part of the text: take it out again
// (offsets are UTF-16, as a JS string counts them).
function dropEnterBreak(box) {
  const at = box.selected_range()?.end ?? 0;
  if (at > 0 && box.value()[at - 1] === "\n") { box.set_selected_range({ start: at - 1, end: at }); box.replace(""); }
}

const tilde = (p) => (p === home() ? "~" : p.startsWith(home() + "/") ? "~" + p.slice(home().length) : p);
const base = (p) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
const oneLine = (s) => s.replace(/\s*\n\s*/g, " ").trim();
const message = (e) => String(e?.message ?? e);
const defOf = (id) => (shared("workspaces.defs") ?? []).find((d) => d.id === id) ?? null;

// The program a command line runs (knobs.js reads the words), and the installed
// agent that runs it: the one whose run has that program, else the one of that key.
const programIn = (command) => programOf(words(command ?? ""));
const agentFor = (known, program) => known.find((k) => Array.isArray(k.run) && programOf(k.run) === program) ?? known.find((k) => k.key === program) ?? null;

// A preset file: front matter between --- lines, then the instructions.
function split(text) {
  const t = (text ?? "").replace(/\r\n/g, "\n");
  const end = t.startsWith("---\n") ? t.indexOf("\n---", 3) : -1;
  if (end < 0) return { head: [], body: t.trim() };
  return { head: t.slice(4, end).split("\n").filter((l) => l.trim()), body: t.slice(end + 4).replace(/^\n/, "").trim() };
}
const field = (head, key) => {
  const line = head.find((l) => l.split(":")[0].trim() === key);
  return line === undefined ? "" : line.slice(line.indexOf(":") + 1).trim();
};
// The file with description and command set (as written, one line) and the rest kept.
function presetText(old, description, command, body, guide = true, account = "") {
  const head = split(old).head;
  for (const [key, value] of [["description", oneLine(description)], ["command", oneLine(command)], ["guide", guide ? "" : "off"], ["account", accountValue(account)]]) {
    const i = head.findIndex((l) => l.split(":")[0].trim() === key);
    if (!value) { if (i >= 0) head.splice(i, 1); continue; }
    if (i >= 0) head[i] = `${key}: ${value}`;
    else head.push(`${key}: ${value}`);
  }
  return `---\n${head.join("\n")}\n---\n${body.trim()}\n`;
}

// shared "workspaces.presets" with one preset added, changed or (null) gone.
function updateShared(scope, workspace, name, record) {
  const all = JSON.parse(JSON.stringify(shared("workspaces.presets") ?? { global: [], workspaces: {} }));
  const list = scope === "global" ? (all.global ??= []) : ((all.workspaces ??= {})[workspace] ??= []);
  const i = list.findIndex((x) => x.name === name);
  if (i >= 0) list.splice(i, 1);
  if (record) { list.push(record); list.sort((a, b) => a.name.localeCompare(b.name)); }
  setShared("workspaces.presets", all);
}

// The presets a workspace offers: its own, then the global ones it doesn't override.
function presetsFor(id) {
  const p = shared("workspaces.presets") ?? {};
  const own = (id && p.workspaces?.[id]) || [];
  return [...own, ...(p.global ?? []).filter((g) => !own.some((o) => o.name === g.name))].filter((x) => !x.error);
}

// Opens the Start dialog for a preset (from this screen or the + menu's Agent presets).
function openStart(name, workspace) {
  openOverlay({ mod: "ws-presets", kind: "dialog", modal: true, width: 560, height: 430, props: { start: name, workspace } });
}

export default class Presets extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.workspace = props()?.workspace ?? null;
    if (props()?.start) {
      this.taskIn = TextareaState.new({ value: "", rows: 7, placeholder: "What should it do? Leave empty to start it idle and type to it yourself." });
      this.taskIn.on("change", (_e, cx) => { if (this.escAsked) { this.escAsked = false; cx.notify(); } });
      // ⌘Enter (Ctrl+Enter) in the box starts it: the box keeps that key, so it's read here.
      this.taskIn.on("submit", (e) => {
        if (!e?.secondary || !presetsFor(this.workspace).some((x) => x.name === props()?.start)) return;
        dropEnterBreak(this.taskIn);
        this.launch();
      });
      this.taskIn.focus();
      cx.timer.after(300, () => this.taskIn.focus());
      return;
    }
    this.nameIn = InputState.new({ value: "", placeholder: "reviewer" });
    this.descIn = InputState.new({ value: "", placeholder: "What it's for, in one line" });
    this.cmdIn = InputState.new({ value: "", placeholder: "claude --model opus" });
    this.bodyIn = TextareaState.new({ value: "", rows: 12, placeholder: "Its instructions: what it does, how it works, how it reports." });
    this.modelIn = InputState.new({ value: "", placeholder: "another model, then Enter" });
    this.modelIn.on("submit", (_e, cx) => {
      const model = this.modelIn.value().trim();
      if (model) this.setModel(model);
      this.modelIn.set_value("");
      cx.notify();
    });
    // The model box for a long list (more than SHORT_LIST): what's typed lists the matches
    // under it; findHi is the highlighted row (arrows move it, Enter picks it).
    this.findIn = InputState.new({ value: "", placeholder: "Type part of a model's name" });
    this.findHi = 0;
    this.findScroll = ScrollHandle.new();
    this.findIn.on("change", (_e, cx) => { this.findHi = 0; this.findScroll.scroll_to_item(0); cx.notify(); });
    this.findIn.on("submit", (_e, cx) => { this.findSubmit(); cx.notify(); });
    // The editor's markers (unsaved, model, effort) follow the fields as you type,
    // and the field being typed in shows the accent border.
    this.focusedIn = null;
    for (const input of [this.nameIn, this.descIn, this.cmdIn, this.bodyIn, this.modelIn, this.findIn]) {
      // Typing again: an error (or a pending "click again") is over, and so is a first Esc.
      input.on("change", (_e, cx) => { this.error = null; this.pending = null; this.escAsked = false; this.disarm(); cx.notify(); });
      input.on("focus", (_e, cx) => { this.focusedIn = input; cx.notify(); });
      input.on("blur", (_e, cx) => {
        if (this.focusedIn === input) this.focusedIn = null;
        // The model box closes empty: what was half typed isn't a choice.
        if (input === this.findIn) this.findSet("");
        cx.notify();
      });
    }
    // Codex's models from its config: the default and any profile's.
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
    const io = { exec, readTextFile, writeTextFile, home };
    for (const program of listable()) {
      cx.spawn(async (cx) => {
        this.listed[program] = (await keptModels(io, program).catch(() => null))?.models ?? [];
        cx.notify();
        this.listed[program] = await listModels(io, program).catch(() => this.listed[program]);
        cx.notify();
      });
    }
    this.swapNote = null; // what the last agent switch left out of the command
    this.sel = null; // { scope, name, isNew }
    this.snap = null; // what was loaded: { text, file, description, command, body }
    this.guideIn = true; // the editor's choice: this preset gets the guide
    this.accountIn = ""; // the editor's choice: the account it starts on ("" the agent's default)
    // The agents this computer has (the + menu's last list at once, then asked again), for icons and the Agent chips.
    this.known = shared("new-menu.agents")?.[""] ?? [];
    cx.spawn(async (cx) => {
      this.known = await knownAgents().catch(() => this.known);
      cx.notify();
    });
  }

  def() { return defOf(this.workspace); }

  // The command with its model (or effort) set; "" takes the flag out (the agent's default).
  setModel(model) {
    const knobs = KNOBS[programIn(this.cmdIn.value())];
    if (knobs) this.cmdIn.set_value(joinWords(withFlag(words(this.cmdIn.value()), knobs.model, model)));
  }
  // What's typed in the small Model box, only while that box is drawn (the agent has knobs and
  // a short list); past SHORT_LIST the typeahead takes its place and leftover text doesn't count.
  typedModel() {
    const { knobs, models } = this.modelList();
    return knobs && models.length <= SHORT_LIST ? this.modelIn.value().trim() : "";
  }
  // The command's program, its knobs, the models to offer and the model it sets.
  modelList() {
    const program = programIn(this.cmdIn.value());
    const knobs = KNOBS[program] ?? null;
    const model = knobs ? flagValue(words(this.cmdIn.value()), knobs.model) : null;
    const models = knobs ? [...new Set([...knobs.models, ...(program === "codex" ? this.codexModels : []), ...(this.listed[program] ?? []), ...(model ? [model] : [])])] : [];
    return { program, knobs, model, models };
  }
  // A row picked in the model box: a provider narrows the box to its models; a model, or
  // what was typed, is set and the box closes.
  findPick(r) {
    if (r.kind === "provider") return this.findSet(`${r.provider}/`);
    const model = r.kind === "model" ? r.id : r.text;
    // The one already set leaves the command as it is (setModel would move the flag).
    if (model !== this.modelList().model) this.setModel(model);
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
    const { rows } = typeahead(this.modelList().models, this.findIn.value());
    const r = rows[Math.min(this.findHi, rows.length - 1)];
    if (r) this.findPick(r);
  }
  // Keys while the model box is open: arrows move the highlight, Tab fills in the
  // highlighted name, Escape closes it (and the dialog stays). Enter is the box's submit.
  findKey(e, cx) {
    if (this.focusedIn !== this.findIn) return;
    const { rows } = typeahead(this.modelList().models, this.findIn.value());
    const r = rows[Math.min(this.findHi, rows.length - 1)];
    if (e.key === "down" || e.key === "up") {
      this.findHi = Math.max(0, Math.min(rows.length - 1, Math.min(this.findHi, rows.length - 1) + (e.key === "down" ? 1 : -1)));
      this.findScroll.scroll_to_item(modelsDraw(rows, this.findHi).at);
    } else if (e.key === "tab" && r && r.kind !== "typed") {
      this.findSet(r.kind === "provider" ? `${r.provider}/` : r.id);
    } else return; // Esc comes as overlay.close: the screen's handler closes the list first.
    cx.stop_propagation();
    cx.notify();
  }
  setEffort(level) {
    const effort = KNOBS[programIn(this.cmdIn.value())]?.effort;
    if (effort) this.cmdIn.set_value(joinWords(withEffort(words(this.cmdIn.value()), effort, level)));
  }
  // The Agent row: the command runs that agent instead, keeping what still fits
  // (knobs.js swapProgram); what it left out is said under the row.
  setAgent(agent) {
    const before = programIn(this.cmdIn.value());
    const was = agentFor(this.known, before)?.name ?? before;
    const { argv, dropped } = swapProgram(words(this.cmdIn.value()), agent.run);
    this.cmdIn.set_value(joinWords(argv));
    // Another agent's account ids aren't this one's.
    if (programIn(this.cmdIn.value()) !== before) this.accountIn = "";
    this.modelIn.set_value("");
    this.findSet("");
    this.swapNote = dropped.length ? `Left out ${joinWords(dropped)}: ${was}'s, not ${agent.name}'s.` : null;
  }
  dirOf(scope) { return scope === "global" ? templatesDir() : `${this.def()?.dir}/agents`; }

  dirty() {
    if (!this.snap) return false;
    return (this.sel?.isNew && this.nameIn.value().trim() !== this.snap.name)
      || this.descIn.value() !== this.snap.description || this.cmdIn.value() !== this.snap.command
      || this.bodyIn.value().trim() !== this.snap.body || this.guideIn !== (this.snap.guide ?? true)
      || this.accountIn !== (this.snap.account ?? "")
      || Boolean(this.typedModel()); // a model typed but not Enter'd yet: Save sets it
  }

  // Opens a preset (or a new one) in the editor; unsaved edits ask for a second click.
  pick(sel, fill, cx) {
    const key = JSON.stringify(sel);
    if (this.dirty() && this.pending !== key) {
      this.pending = key;
      this.error = "This preset has unsaved changes. Click again to discard them.";
      cx.notify();
      return;
    }
    this.pending = null;
    this.error = null;
    this.notice = null;
    this.confirming = false;
    this.escAsked = false;
    // `cx` is passed in: the click's own is gone by the time the file has been read.
    const load = (snap, cx) => {
      this.sel = sel;
      this.snap = snap;
      this.nameIn.set_value(snap.name);
      this.descIn.set_value(snap.description);
      this.cmdIn.set_value(snap.command);
      this.bodyIn.set_value(snap.body);
      this.guideIn = snap.guide ?? true;
      this.accountIn = snap.account ?? "";
      this.modelIn.set_value(""); // a model half typed for the last one isn't this one's
      this.swapNote = null;
      cx.notify();
    };
    if (fill) return load({ text: null, file: null, ...fill }, cx);
    const file = `${this.dirOf(sel.scope)}/${sel.name}.md`;
    cx.spawn(async (cx) => {
      const text = await readTextFile(file);
      if (text === null) { this.error = `${tilde(file)} is gone.`; cx.notify(); return; }
      const { head, body } = split(text);
      load({ text, file, name: sel.name, description: field(head, "description"), command: field(head, "command"), body, guide: field(head, "guide") !== "off", account: accountValue(field(head, "account")) }, cx);
    });
  }

  fresh(cx) {
    const launcher = shared("workspaces.launcher") === true;
    this.pick({ scope: this.def() ? "workspace" : "global", name: "", isNew: true },
      { name: "", description: "", command: launcher ? "herdr-ws-agent claude" : "claude", body: "" }, cx);
    this.nameIn.focus();
  }

  copy(scope, name, cx) {
    this.pick({ scope, name, isNew: true }, {
      name, description: this.descIn.value(), command: this.cmdIn.value(), body: this.bodyIn.value().trim(), guide: this.guideIn, account: this.accountIn,
    }, cx);
  }

  save(cx) {
    const sel = this.sel;
    if (!sel || this.busy) return;
    this.escAsked = false;
    // A model typed in the small box and not Enter'd counts: set it, as Hand off's Start does.
    const typed = this.typedModel();
    if (typed) this.setModel(typed);
    this.modelIn.set_value("");
    const name = sel.isNew ? this.nameIn.value().trim() : sel.name;
    const description = this.descIn.value(), command = this.cmdIn.value(), body = this.bodyIn.value();
    if (!NAME.test(name)) { this.error = "A name is letters, digits, dots, dashes or underscores, starting with a letter or digit."; cx.notify(); return; }
    if (!oneLine(command)) { this.error = "A preset needs a command."; cx.notify(); return; }
    if (sel.scope === "workspace" && !this.def()) { this.error = "There's no workspace for a workspace preset."; cx.notify(); return; }
    const file = `${this.dirOf(sel.scope)}/${name}.md`;
    const guide = this.guideIn, account = this.accountIn;
    const text = presetText(sel.isNew ? null : this.snap.text, description, command, body, guide, account);
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        await writeTextFile(file, text, sel.isNew ? null : this.snap.text);
        updateShared(sel.scope, this.workspace, name, {
          name, file, scope: sel.scope, description: oneLine(description), command: oneLine(command), account: accountValue(account),
          body: body.replace(/<!--[\s\S]*?-->/g, "").trim(), error: null,
        });
        this.sel = { scope: sel.scope, name, isNew: false };
        this.snap = { text, file, name, description, command, body: body.trim(), guide, account };
        this.error = null;
        this.notice = "Saved.";
      } catch (e) {
        this.error = sel.isNew
          ? `Couldn't save: a preset called "${name}" may already be there (${message(e)}).`
          : `Couldn't save: it changed on disk since you opened it. Open it again. (${message(e)})`;
      }
      this.busy = false;
      cx.notify();
    });
  }

  // Delete asks in the footer (Settings > Secrets' Uninstall): the first press arms it, and the
  // footer then holds only Cancel, Delete "name" and where it goes. A press on either less
  // than 500 ms after arming is the first press's double-click, and does nothing.
  remove(cx) {
    const sel = this.sel;
    if (!sel || sel.isNew || this.busy) return;
    if (!this.confirming) { this.confirming = true; this.armedAt = Date.now(); cx.notify(); return; }
    if (Date.now() - (this.armedAt ?? 0) < 500) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", TRASH, "sh", this.snap.file, `${home()}/.herdr/workspaces/.trash`]);
        if (r.code !== 0) throw new Error(r.stderr.trim() || `exit ${r.code}`);
        updateShared(sel.scope, this.workspace, sel.name, null);
        notify({ title: `Deleted the ${sel.name} preset`, body: r.stdout.trim() === "Trash" ? `Its file is in the ${trashName()}.` : `Its file is in ${tilde(r.stdout.trim())}.`, level: "success" });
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

  // The armed Delete stands down: Cancel, a key, a click anywhere but the pair, another preset.
  disarm(cx) {
    if (!this.confirming || this.busy) return false;
    if (cx && Date.now() - (this.armedAt ?? 0) < 500) return false; // Cancel under the double-click
    this.confirming = false;
    cx?.notify();
    return true;
  }

  // Esc or the Close × (how: "esc" or "x"): with unsaved edits the first asks (the line
  // over the buttons, in its own words), a second Esc or × closes; typing or clicking
  // anything else resets it.
  guardedClose(cx, how) {
    if (this.busy) return; // Save or Delete is running: Esc, Cmd/Ctrl+W and × wait.
    // An armed Delete steps back first: the footer as it was (Delete), with its line over it,
    // so a second Esc or × still asks about unsaved edits instead of closing unasked.
    if (this.confirming) { this.confirming = false; cx.notify(); return; }
    if (this.dirty() && !this.escAsked) { this.escAsked = how; cx.notify(); return; }
    closeOverlay(props().overlay);
  }

  // The dialog's way out with the mouse (a click beside it doesn't close it): the Files
  // dialog's Close ×. Its press isn't "clicking anything else": the root's reset of a
  // first Esc doesn't see it.
  closeX(t, id, action) {
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .tooltip("Close").on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .child(svg("mods/workspace-chrome/x.svg").size(14));
  }

  // Start: this screen makes way for the Start dialog.
  start() {
    if (!this.sel || this.sel.isNew) return;
    const name = this.sel.name;
    closeOverlay(props().overlay);
    openStart(name, this.workspace);
  }

  // The Start dialog's button: the switcher's sidebar copy starts it, with the task.
  launch() {
    const split = props().split;
    const folder = typeof props().folder === "string" && props().folder ? props().folder : null;
    setShared("workspaces.launch", { workspace: this.workspace, name: props().start, task: this.taskIn.value().trim(),
      ...(split?.pane ? { split: { pane: split.pane, direction: split.direction === "down" ? "down" : "right" } } : {}), ...(folder ? { folder } : {}), at: Date.now() });
    closeOverlay(props().overlay);
  }

  startDialog(t) {
    const name = props().start;
    const preset = presetsFor(this.workspace).find((x) => x.name === name);
    const shown = spaces().find((s) => s.active);
    const split = props().split;
    const beside = split?.pane ? panes().find((p) => p.pane === split.pane) : null;
    // props.folder (a Projects row's Start agent…): in that folder, a new tab in the shown space when it's the
    // workspace's own on this computer, else a new space there (the switcher's startPreset()).
    const folder = typeof props().folder === "string" && props().folder ? props().folder : null;
    const local = !shared("workspaces.covered") && shown && !shown.machine ? shown : null;
    const where = folder ? (local ? `A new tab in “${local.name}”, in ${tilde(folder)}` : `A new space in ${tilde(folder)}`)
      : beside ? `A new pane ${split.direction === "down" ? "below" : "right of"} “${beside.name || beside.program?.name || beside.title || "this pane"}”, in ${tilde(beside.cwd || shown?.folder || "~")}`
      : shown ? `A new tab in “${shown.name}”, in ${tilde(focused()?.cwd || shown.folder || "~")}` : "A new space in the workspace's root";
    const launcher = shared("workspaces.launcher") === true;
    const system = launcher && ["claude", "codex", "agy", "pi"].includes(programIn(preset?.command));
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8).border_1()
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .text_size(12.5).font_medium().cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action).child(text);
    // Esc, and Cmd/Ctrl+W, reach a dialog as Herdr's actions, never as keys: claim them here.
    // A task typed is lost on close: the first says so, the second closes.
    // The Close × asks the same way (how: "esc" or "x", for the line that asks).
    const leave = (cx, how) => {
      if (this.taskIn.value().trim() && !this.escAsked) { this.escAsked = how; cx.notify(); return; }
      closeOverlay(props().overlay);
    };
    const onClose = (_e, cx) => { cx.stop_propagation(); leave(cx, "esc"); };
    const shell = v_flex().id("start").track_focus(this.handle).size_full().min_h(0).p(18).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_action("overlay.close", onClose)
      .on_action("tab.close", onClose)
      .on_action("pane.close", onClose)
      .on_mouse_down("left", (_e, cx) => { if (this.escAsked) { this.escAsked = false; cx.notify(); } })
      .on_key_down((e, cx) => {
        // Herdr's Esc comes as overlay.close (above), never here.
        if (e.key === "enter" && (e.modifiers?.platform || e.modifiers?.control) && preset) this.launch();
        else return;
        cx.stop_propagation();
      });
    // Nothing to start and no buttons: the Close × is the way out with the mouse.
    if (!preset) return shell.child(h_flex().gap(10).items_center()
      .child(div().flex_1().min_w(0).text_color(t.muted).child(`There's no preset called “${name}” here any more.`))
      .child(this.closeX(t, "start-close", () => closeOverlay(props().overlay))));
    const known = shared("new-menu.agents")?.[""] ?? [];
    const program = agentFor(known, programIn(preset.command));
    const glyph = program?.icon ? (program.tint ? svg(program.icon) : image(program.icon)).size(20).flex_none().rounded(4)
      : svg("mods/workspace-chrome/terminal.svg").size(20).flex_none().text_color(t.muted);
    return shell
      .child(h_flex().gap(10).items_center()
        .child(glyph)
        .child(div().text_size(15).font_semibold().child(`Start ${name}`))
        .child(div().flex_1())
        .child(this.closeX(t, "start-x", (cx) => leave(cx, "x"))))
      .when(Boolean(preset.description), (el) => el.child(div().text_size(12.5).text_color(t.muted).child(preset.description)))
      .child(div().text_size(11.5).text_color(t.dim).font_family("JetBrains Mono").child(preset.command))
      .child(div().text_size(11.5).text_color(t.dim).child(where))
      .child(div().pt(4).text_size(11.5).text_color(t.dim).child(system
        ? "Task: its first message. Its instructions are already in as system instructions."
        : "Task: sent after its instructions, in the same first message."))
      .child(div().flex_1().min_h(80).child(Textarea.new(this.taskIn).size_full().p(10).rounded(8).border_1().border_color(t.accent)
        .bg(t.background).text_size(12.5).text_color(t.foreground)))
      .when(Boolean(this.escAsked), (el) => el.child(div().text_size(11.5).text_color(t.working).child(this.escAsked === "x" ? "Click × again to close and drop what you typed." : "Press Esc again to close and drop what you typed.")))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim).child(`${modKey()}Enter starts it`))
        .child(button("start-cancel", "Cancel", false, () => closeOverlay(props().overlay)))
        .child(button("start-go", "Start", true, () => this.launch())));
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
          .child(div().flex_1().min_w(0).truncate().child(model))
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
        .child(div().flex_1().min_w(0).truncate().child(`Use “${r.text}” as typed`))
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
    if (props()?.start) return this.startDialog(t);
    const def = this.def();
    const all = shared("workspaces.presets") ?? {};
    const own = (def && all.workspaces?.[def.id]) || [];
    const global = all.global ?? [];
    const known = this.known;
    const iconOf = (command, size = 14) => {
      const program = agentFor(known, programIn(command));
      if (!program?.icon) return svg("mods/workspace-chrome/terminal.svg").size(size).flex_none().text_color(t.muted);
      return (program.tint ? svg(program.icon) : image(program.icon)).size(size).flex_none().rounded(3);
    };

    const head = (text) => div().px(14).pt(12).pb(6).text_size(11).text_color(t.dim).child(text);
    const item = (p, scope, note) => {
      const on = this.sel && !this.sel.isNew && this.sel.scope === scope && this.sel.name === p.name;
      return h_flex().id(`p-${scope}-${p.name}`).h(32).mx(6).px(8).gap(9).rounded(7).items_center().cursor_pointer()
        .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .when(Boolean(p.error), (el) => el.tooltip(p.error))
        .on_click((_e, cx) => this.pick({ scope, name: p.name, isNew: false }, null, cx))
        .child(iconOf(p.command))
        .child(div().flex_1().min_w(0).truncate().text_color(p.error ? t.dim : t.foreground).child(p.name))
        .when(Boolean(note), (el) => el.child(div().flex_none().text_size(11).text_color(p.error ? t.blocked : t.dim).child(note)));
    };
    // At most PRESETS_CEILING rows across both groups (presetlistfacts.js), the open one always.
    const drawn = presetsDraw(own, global, { paged: this.paged ?? null, pin: this.sel && !this.sel.isNew ? presetKey(this.sel.scope, this.sel.name) : null });
    const cut = (d, note) => {
      const earlier = earlierLine(d.w), more = moreLine(d.w);
      const line = () => h_flex().flex_none().px(14).py(4).gap(4).items_center().text_size(12).text_color(t.dim);
      const link = (id, text, p) => div().id(id).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8)).on_click((_e, cx) => { this.paged = p; cx.notify(); }).child(text);
      return [...(earlier ? [line().child(link(`p-earlier-${d.key}`, earlier, pressEarlier(d.w)))] : []),
        ...d.rows.map((p) => item(p, d.key, p.error ? "error" : [pinnedModel(p.command) ? "pinned" : "", note(p)].filter(Boolean).join(" · "))),
        ...(more ? [line().child(`${more.count} \u00b7`).child(link(`p-more-${d.key}`, more.action, pressMore(d.w)))] : [])];
    };
    const list = v_flex().w(250).flex_none().min_h(0).border_r(1).border_color(t.border).bg(t.chrome)
      .child(div().p(10).child(h_flex().id("p-new").h(30).px(12).gap(6).items_center().justify_center().rounded(8).cursor_pointer()
        .bg(t.solid).text_color(t.solid_foreground).text_size(12.5).font_medium().hover((s) => s.opacity(0.88))
        .on_click((_e, cx) => this.fresh(cx)).child(svg("mods/workspace-chrome/plus.svg").size(13)).child("New preset")))
      .child(v_flex().id("p-list").flex_1().min_h(0).pb(10).overflow_y_scrollbar()
        .when(Boolean(def), (el) => el.child(head(`Only in ${def.name}`))
          .children(cut(drawn[0], (p) => (global.some((g) => g.name === p.name) ? "replaces global" : "")))
          .when(!own.length, (el) => el.child(div().px(14).text_size(12).text_color(t.dim).child("None yet."))))
        .child(head("Every workspace"))
        .children(cut(drawn[1], (p) => (own.some((o) => o.name === p.name) ? "replaced here" : "")))
        .when(!global.length, (el) => el.child(div().px(14).text_size(12).text_color(t.dim).child("None yet."))));

    // Esc, and Cmd/Ctrl+W, reach a dialog as Herdr's actions, never as keys: claim them here.
    // With the model box's list open, Esc closes the list first (empty); then guardedClose().
    const onClose = (_e, cx) => {
      cx.stop_propagation();
      if (this.focusedIn === this.findIn) { this.focusedIn = null; this.findSet(""); this.findIn.blur(); this.handle.focus(); cx.notify(); return; }
      this.guardedClose(cx, "esc"); // an armed Delete steps back first (guardedClose())
    };
    return v_flex().id("presets").track_focus(this.handle).size_full().min_h(0).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_action("overlay.close", onClose)
      .on_action("tab.close", onClose)
      .on_action("pane.close", onClose)
      .on_mouse_down("left", (_e, cx) => {
        if (this.escAsked) { this.escAsked = false; cx.notify(); }
        if (this.confirming && !this.busy) { this.confirming = false; cx.notify(); }
      })
      .on_key_down((e, cx) => {
        const m = e.modifiers ?? {};
        if (this.confirming && !this.busy) { this.confirming = false; cx.notify(); }
        // ⌘S (Ctrl+S elsewhere) is Save, when Save is offered. Herdr's Esc comes as overlay.close (above).
        if ((m.platform || m.control) && !m.shift && !m.alt && e.key === "s") {
          cx.stop_propagation();
          if (this.sel && (this.sel.isNew || this.dirty())) this.save(cx);
        }
      })
      .child(h_flex().h(50).flex_none().px(18).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().text_size(15).font_semibold().child("Agent presets"))
        .when(Boolean(def), (el) => el.child(div().text_size(12.5).text_color(t.dim).child(`for ${def.name}`)))
        .child(div().flex_1())
        .child(this.closeX(t, "p-close", (cx) => this.guardedClose(cx, "x"))))
      .child(h_flex().flex_1().min_h(0).items_stretch().child(list)
        .child(this.editor(t, def, own, iconOf)));
  }

  editor(t, def, own, iconOf) {
    const pane = v_flex().flex_1().min_w(0).min_h(0);
    if (!this.sel) {
      return pane.p(18).gap(10).text_color(t.muted).text_size(12.5)
        .child(div().text_size(14).font_semibold().text_color(t.foreground).child("Pick a preset, or make a new one."))
        .child(div().child("A preset is an agent you can start by name: a command (the program, model and flags) and its instructions."))
        .child(div().child(`Presets for every workspace are herdr-core templates in ${tilde(templatesDir())}, so agents can start them too, with hc run <name>.`))
        .when(Boolean(def), (el) => el.child(div().child(`${def.name}'s own are in ${tilde(def.dir)}/agents, and replace a global one with the same name.`)))
        .child(div().child("Start them from the + in the tab bar or the Agents header, under Agent presets, or pick one in a task's Agent row on the board."))
        .child(div().child("The switches for every agent (the Herdr guide, bringing agents back after a restart, and which agents show in the + menu) are in Settings > Agents."));
    }
    const sel = this.sel;
    const launcher = shared("workspaces.launcher") === true;
    const system = launcher && ["claude", "codex", "agy", "pi"].includes(programIn(this.cmdIn.value()));
    const dirty = this.dirty();
    const label = (text) => div().pt(14).pb(6).text_size(11.5).text_color(t.dim).child(text);
    const box = (state, mono) => Input.new(state).h(34).px(10).rounded(8).border_1().border_color(this.focusedIn === state ? t.accent : t.input).bg(t.background)
      .text_size(12.8).text_color(t.foreground).when(mono, (el) => el.font_family("JetBrains Mono"));
    const button = (id, text, kind, action, enabled = true, why = null) => h_flex().id(id).h(32).px(13).items_center().rounded(8).border_1()
      .border_color(kind === "primary" ? t.solid : t.input).bg(kind === "primary" ? t.solid : t.raised)
      .text_color(kind === "primary" ? t.solid_foreground : kind === "danger" ? t.blocked : t.foreground)
      .text_size(12.5).font_medium().when(!enabled || this.busy, (el) => el.opacity(0.45))
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action))
      .when(!enabled && Boolean(why), (el) => el.tooltip(why)).child(text);
    // The agents this computer has: the + menu's list, then what knownAgents() said (init).
    const agents = this.known.filter((a) => a.installed && Array.isArray(a.run));
    const where = sel.scope === "global" ? "Every workspace" : `Only in ${def?.name ?? "this workspace"}`;
    const program = programIn(this.cmdIn.value());
    // The Agent row: the installed agents, and the command's own program when it's none of them.
    const current = agentFor(agents, program);
    const providers = current || !program ? agents : [...agents, { key: program, name: program, run: null }];
    const knobs = KNOBS[program] ?? null;
    const cmdWords = words(this.cmdIn.value());
    const model = knobs ? flagValue(cmdWords, knobs.model) : null;
    const effort = knobs?.effort ? (knobs.effort.flag ? flagValue(cmdWords, [knobs.effort.flag]) : configValue(cmdWords, knobs.effort.config)) : null;
    const models = this.modelList().models;
    const pinned = pinnedModel(this.cmdIn.value());
    const { shown, more } = shownModels(models, this.modelIn.value(), model);
    // Account (pinfacts.js): through the launcher only, which is what starts an agent on an account.
    const acctAgent = launcher && ACCOUNT_AGENTS.includes(program) ? program : null;
    const acctListed = acctAgent ? this.accounts?.[acctAgent] ?? null : null;
    const acctChoices = acctAgent ? accountChoices(acctListed, acctAgent, this.accountIn) : [];
    const acctShown = Boolean(this.accountIn) || (Boolean(acctAgent) && showAccounts(acctListed, this.accountIn));
    const agentIcon = (a) => !a.icon ? svg("mods/workspace-chrome/terminal.svg").size(13).flex_none().text_color(t.muted)
      : (a.tint ? svg(a.icon).text_color(t.foreground) : image(a.icon)).size(13).flex_none().rounded(3);
    // A choice chip: highlighted when it's what the command says.
    const pick = (id, text, on, action) => div().id(id).h(26).px(10).flex().items_center().rounded(13).border_1()
      .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(12)
      .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { action(); cx.notify(); }).child(text);
    const file = sel.isNew ? null : this.snap?.file;
    const overridesGlobal = sel.scope === "global" && def && own.some((o) => o.name === sel.name);

    // Its own id per preset, so each opens scrolled to the top; the buttons stay below it.
    const form = v_flex().id(`p-form-${sel.isNew ? "+new" : `${sel.scope}-${sel.name}`}`).flex_1().min_h(0).px(18).pt(18).pb(8).overflow_y_scrollbar()
      .child(h_flex().gap(10).items_center()
        .child(iconOf(this.cmdIn.value(), 20))
        .when(!sel.isNew, (el) => el.child(div().text_size(16).font_semibold().child(sel.name)))
        .when(sel.isNew, (el) => el.child(div().text_size(16).font_semibold().child("New preset")))
        // A new preset's place is asked below (Where), not said here as well; with no workspace
        // there's nothing to ask, so the pill says it.
        .when(!sel.isNew || !def, (el) => el.child(div().px(8).h(22).flex().items_center().rounded(11).bg(t.raised).text_size(11.5).text_color(t.muted).child(where)))
        .when(dirty, (el) => el.child(div().text_size(11.5).text_color(t.working).child("unsaved")))
        .child(div().flex_1()))
      // Where a new preset goes, with the form's own chips.
      .when(sel.isNew && Boolean(def), (el) => el.child(label("Where: who can start it")).child(h_flex().gap(6).items_center()
        .child(pick("p-scope-ws", `Only in ${def.name}`, sel.scope === "workspace", () => { this.sel = { ...sel, scope: "workspace" }; }))
        .child(pick("p-scope-global", "Every workspace", sel.scope === "global", () => { this.sel = { ...sel, scope: "global" }; }))))
      .when(Boolean(overridesGlobal), (el) => el.child(div().pt(6).text_size(11.5).text_color(t.working)
        .child(`${def.name} has its own "${sel.name}", which is the one that runs there.`)))
      .when(sel.isNew, (el) => el.child(label("Name: how you and agents call it (hc run <name>)")).child(box(this.nameIn)))
      .child(label("Description"))
      .child(box(this.descIn))
      .when(providers.length > 0, (el) => el
        .child(label("Agent: the program it runs"))
        .child(h_flex().gap(6).flex_wrap().items_center()
          .children(providers.map((a) => h_flex().id(`p-agent-${a.key}`).h(26).px(10).gap(6).items_center().rounded(13).border_1()
            .border_color(a === current || !a.run ? t.accent : t.input).bg(a === current || !a.run ? t.selected : t.background).text_size(12)
            .text_color(a === current || !a.run ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
            .when(Boolean(a.run) && a !== current, (el) => el.on_click((_e, cx) => { this.setAgent(a); cx.notify(); }))
            .when(!a.run, (el) => el.tooltip(`${program} isn't one of the agents installed here.`))
            .child(agentIcon(a)).child(a.name))))
        .when(Boolean(this.swapNote), (el) => el.child(div().pt(6).text_size(11.5).text_color(t.working).child(this.swapNote))))
      .child(label("Command: the program, model and flags"))
      .child(box(this.cmdIn, true))
      .when(Boolean(knobs), (el) => el
        .child(label("Model"))
        // A long list: Default, then the box that suggests as you type.
        .when(models.length > SHORT_LIST, (el) => el.child(h_flex().gap(6).items_center()
          .child(pick("p-model-default", "Default", model === null, () => this.setModel("")))
          .child(this.modelFind(t, "p", models, model, current?.name ?? program, () => this.setModel("")))))
        .when(models.length <= SHORT_LIST, (el) => el.child(h_flex().gap(6).flex_wrap().items_center()
          .child(pick("p-model-default", program === "codex" && this.codexModels[0] ? `Default (${this.codexModels[0]})` : "Default", model === null, () => this.setModel("")))
          .children(shown.map((m) => pick(`p-model-${m}`, m, model === m, () => { this.setModel(m); this.modelIn.set_value(""); })))
          .child(div().w(190).child(Input.new(this.modelIn).h(26).px(8).rounded(13).border_1().border_color(this.focusedIn === this.modelIn ? t.accent : t.input).bg(t.background).text_size(11.5).text_color(t.foreground)))))
        .when(models.length <= SHORT_LIST && more > 0, (el) => el.child(div().pt(6).text_size(11.5).text_color(t.dim)
          .child(this.modelIn.value().trim() ? `${more} more like that: type more of the name.` : `${current?.name ?? program} lists ${models.length} models: type part of a name to find one.`)))
        .when(Boolean(pinned), (el) => el.child(h_flex().pt(6).gap(4).flex_wrap().text_size(11.5).text_color(t.muted)
          .child(`Pinned to ${pinned.model.replace(/^claude-/, "")}: it won't move to a newer one.`)
          .child(div().id("p-model-latest").cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8))
            .on_click((_e, cx) => { this.setModel(pinned.latest); cx.notify(); }).child(`Use latest ${pinned.latest}`))))
        .when(Boolean(knobs.effort), (el) => el
          .child(label("Effort"))
          .child(h_flex().gap(6).flex_wrap()
            .child(pick("p-effort-default", "Default", effort === null, () => this.setEffort("")))
            .children((knobs.effort?.levels ?? []).map((l) => pick(`p-effort-${l}`, l, effort === l, () => this.setEffort(l)))))))
      // Account: which of Settings > Accounts' sign-ins it starts on. A gone one is marked, a signed-out one says so.
      .when(acctShown, (el) => el
        .child(label("Account: the sign-in it starts on"))
        .child(h_flex().gap(6).flex_wrap()
          .children((acctAgent ? acctChoices : [{ id: "", label: "Default", on: false }, { id: this.accountIn, label: this.accountIn, on: true }])
            .map((x) => pick(`p-acct-${x.id || "default"}`, x.signedOut ? `${x.label} · signed out` : x.label, x.on, () => { this.accountIn = x.id; }))))
        .when(!acctAgent && Boolean(this.accountIn), (el) => el.child(div().pt(6).text_size(11.5).text_color(t.working)
          .child(launcher ? `${current?.name ?? program} doesn't start on an account, so account: ${this.accountIn} is left out.` : `Only herdr-ws-agent starts an agent on an account, so account: ${this.accountIn} is left out.`)))
        .when(acctChoices.some((x) => x.on && x.missing), (el) => el.child(div().pt(6).text_size(11.5).text_color(t.blocked)
          .child("That account isn't in Settings > Accounts any more: pick another, or add it again.")))
        .when(acctChoices.some((x) => x.on && x.signedOut), (el) => el.child(div().pt(6).text_size(11.5).text_color(t.working)
          .child("Signed out: it starts at a sign-in until it's signed in again in Settings > Accounts."))))
      .when(system, (el) => el
        .child(label("Herdr guide: how to use automations, hc helpers and the board"))
        .child(h_flex().gap(6).flex_wrap()
          .child(pick("p-guide-in", "Gets it", this.guideIn, () => { this.guideIn = true; }))
          .child(pick("p-guide-out", "Goes without", !this.guideIn, () => { this.guideIn = false; }))))
      .child(label(system
        ? "Instructions: this agent gets these as system instructions, after the workspace's"
        : "Instructions: sent as the agent's first message, before any task"))
      .child(div().h(260).flex_none().child(Textarea.new(this.bodyIn).size_full().p(10).rounded(8).border_1().border_color(this.focusedIn === this.bodyIn ? t.accent : t.input)
        .bg(t.background).text_size(12.5).text_color(t.foreground)));
    // The armed Delete (remove()): Cancel where Delete was, Delete "name" in the danger fill
    // beside it, then where it goes. The other buttons step aside; Deleting… dims both.
    const armed = this.confirming && !sel.isNew;
    const danger = (id, text, action) => h_flex().id(id).h(32).px(13).min_w(0).items_center().rounded(8).border_1()
      .border_color(t.blocked).bg(t.blocked).text_color(t.solid_foreground).text_size(12.5).font_medium()
      .when(this.busy, (el) => el.opacity(0.45))
      .when(!this.busy, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action))
      .when(text.length > 33, (el) => el.tooltip(text)).child(div().min_w(0).truncate().child(text));
    const question = h_flex().gap(8).items_center()
      // The pair's own presses aren't "a click outside the pair" (the root's disarm).
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(button("p-delete-cancel", "Cancel", "plain", (_e, cx) => this.disarm(cx)))
      .child(div().flex_shrink_1().min_w(0).max_w(260).child(danger("p-delete-go", this.busy ? "Deleting…" : `Delete “${sel.name}”`, (_e, cx) => this.remove(cx))))
      .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.muted).child(`It goes to the ${trashName()}.`));
    return pane
      .child(form)
      .child(v_flex().flex_none().px(18).pb(14).pt(8).border_t(1).border_color(t.border)
        .when(armed, (el) => el.child(question))
        .when(!armed, (el) => el.child(this.footer(t, sel, def, own, file, dirty, button))));
  }

  // The footer as it rests: the line over the buttons (Esc's question, an error, Saved.), then
  // Delete, Duplicate, Change for…, the file, Start and Save.
  footer(t, sel, def, own, file, dirty, button) {
    return v_flex()
        .when(Boolean(this.escAsked) && dirty, (el) => el.child(div().pb(8).text_size(11.5).text_color(t.working)
          .child(this.escAsked === "x" ? "Click × again to close and drop what you typed." : "Press Esc again to close and drop what you typed.")))
        .when(!(this.escAsked && dirty) && Boolean(this.error), (el) => el.child(div().pb(8).text_size(11.5).text_color(t.blocked).child(this.error)))
        // "Saved." only while nothing has changed since.
        .when(!this.escAsked && !this.error && Boolean(this.notice) && !dirty, (el) => el.child(div().pb(8).text_size(11.5).text_color(t.done).child(this.notice)))
        .child(h_flex().gap(8).items_center()
          .when(!sel.isNew, (el) => el
            .child(button("p-delete", "Delete", "danger", (_e, cx) => this.remove(cx)))
            .child(button("p-dup", "Duplicate", "plain", (_e, cx) => this.copy(sel.scope, `${sel.name}-copy`, cx)))
            .when(sel.scope === "global" && Boolean(def) && !own.some((o) => o.name === sel.name), (el) => el
              .child(button("p-custom", `Change for ${def.name}`, "plain", (_e, cx) => this.copy("workspace", sel.name, cx)))))
          .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(file ? tilde(file) : ""))
          .when(!sel.isNew, (el) => el.child(button("p-start", "Start", "plain", () => this.start(), !dirty, "Save your changes first")))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(`${modKey()}S`))
          .child(button("p-save", sel.isNew ? "Create" : "Save", "primary", (_e, cx) => this.save(cx), sel.isNew || dirty)));
  }
}
