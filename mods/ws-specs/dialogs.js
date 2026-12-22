// dialogs.js: Specs' dialogs, drawn by the ws-specs view when it's opened with props.dialog:
// - "record": Record a decision (states 14, 24, 25): a describe-it box, then under Details Where (the
//   workspace's repos and Out of the repos; which starts lit follows "keep"), Branch (decision/<slug>
//   from the text, editable, -2 when taken; none out of the repos) and Agent (the picker).
// - "replace": the same over a decision in force (state 15): it names what it retires, and Where is
//   fixed to that decision's home.
// - "ask": Ask <agent> for changes (state 21): one sentence for the agent that proposed it, through
//   herdr-ws-spec ask; the proposal stays Proposed.
// - "picker": the Agent picker alone, as a popup beside the starting steps' buttons (states 6, 19).
// - "start-spec": Start a spec (state 9): the describe-it box, then Where (as Record), Branch
//   (spec/<slug>; none out of the repos), Documents (chips, + Add listing the documents folder, with
//   Add files… copying picked files into it) and Agent (the picker under "spec", the spec preset's own
//   as Default). No who-accepts row: the person always accepts a spec.
// - "ask-spec": Ask <agent> for changes on a spec (state 21's dialog), through herdr-ws-spec spec ask.
// - "withdraw": Withdraw… on an accepted spec, with what becomes of each decision it brought.
// The Agent picker is the Open a pull request dialog's (ws-changes prdialog.js genPicker()) without
// its Auto chip and PR rules rows: each pick saved at once under "decision" in ~/.herdr/settings.jsonc
// (prdrafter.js withPrSetting, copied). Starting the decision preset is launch.js; the rules and the
// words are pickfacts.js.
//
// The view calls initDialog() from its init and renderDialog() from its render.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, TextareaState, Textarea, Popup, ScrollHandle } from "gpui-base";
import { theme, closeOverlay, openOverlay, setShared, shared, readTextFile, writeTextFile, home, window, checking, knownAgents, notify } from "herdr";
import { exec } from "./posix.js";
import * as K from "./knobs.js";
import { withPrSetting, parsePrSetting, okModel } from "./prdrafter.js";
import { PICK_ORDER, PICK_NAMES, pickKey, presetOwn, effectivePick, pickSummary, effectiveWords, defaultModelLabel, defaultEffortLabel, pickNote, nextPick, agentArgs,
  startNote, startChanged, pressWhileScoping, scopeOutcome,
  decisionBranch, freeBranch, branchProblem, whereChips, whereStart, OUT_LABEL, recordNote, noBranchLine, keepsOutLine, branchNote, agentName, askDelivery, handDiffersNote,
  PICKERS, specBranch, startSpecNote, specNoBranchLine, docChoices } from "./pickfacts.js";
import { startCheck, readPick, presetNamed, specStatus, spec, startRecord, repoInfo, startSpec, addDocuments, listDocs, docsDirOf, resolvePick, resolveBuild } from "./launch.js";
import { buildPickWords, buildArgs, withBuildPick, parseBuildPick, buildOwn, NO_RUN } from "./buildfacts.js";
import { RunOn } from "./runon.js";
import { handArgs, deleteWords, closesReader } from "./viewfacts.js";

// Each dialog's size, for openOverlay.
export const DIALOG_SIZE = { record: { width: 540, height: 460 }, replace: { width: 540, height: 540 }, ask: { width: 520, height: 290 }, picker: { width: 400, height: 330 },
  "start-spec": { width: 560, height: 540 }, "ask-spec": { width: 520, height: 290 }, "hand-differs": { width: 520, height: 310 } };

// The view's ways in. decision: herdr-ws-spec's Decision (id, title, home, repo, file, …). text:
// what the box starts with (a sentence the person wrote before, such as one nobody was told).
export const openRecord = ({ workspace, status = null, text = "" }) =>
  openOverlay({ mod: "ws-specs", kind: "dialog", modal: true, ...DIALOG_SIZE.record, props: { dialog: "record", workspace, status, text } });
export const openReplace = ({ workspace, decision, status = null, text = "" }) =>
  openOverlay({ mod: "ws-specs", kind: "dialog", modal: true, ...DIALOG_SIZE.replace, props: { dialog: "replace", workspace, decision, status, text } });
export const openAsk = ({ workspace, decision }) =>
  openOverlay({ mod: "ws-specs", kind: "dialog", modal: true, ...DIALOG_SIZE.ask, props: { dialog: "ask", workspace, decision } });
// Specs (Build 2). spec: herdr-ws-spec's Spec (id, title, file, proposed_by, card, …).
// documents: names in the documents folder to start with picked (a document's own Start a spec).
export const openStartSpec = ({ workspace, status = null, text = "", documents = [] }) =>
  openOverlay({ mod: "ws-specs", kind: "dialog", modal: true, ...DIALOG_SIZE["start-spec"], props: { dialog: "start-spec", workspace, status, text, documents } });
export const openAskSpec = ({ workspace, spec }) =>
  openOverlay({ mod: "ws-specs", kind: "dialog", modal: true, ...DIALOG_SIZE["ask-spec"], props: { dialog: "ask-spec", workspace, spec } });
// Add documents…: no dialog of its own, the system's file picker at once (launch.js addDocuments).
export const openAddDocs = ({ workspace, status = null }) => addDocuments({ workspace, status });
export const openSpecAsk = openAskSpec; // the name API.md first gave
// Withdraw…, as tall as what its plan shows (no height: it follows its content, up to most of the window). Until the plan is
// read it keeps the room that takes, as the page knows it (room): the decisions the spec proposed that are in force, the
// agent building it (building) and its card's checkbox (card).
export const openWithdraw = ({ workspace, spec, building = false, card = false }) => {
  const n = (spec.decisions ?? []).filter((d) => d.own === true && d.status === "accepted").length;
  return openOverlay({ mod: "ws-specs", kind: "dialog", modal: true, width: 540, props: { dialog: "withdraw", workspace, spec, room: 20 + (n ? 34 + Math.min(n, 5) * 58 : 0) + (building ? 34 : 0) + (card ? 50 : 0) } });
};
// Delete…, a declined spec to the Trash.
export const openDelete = ({ workspace, spec }) => openOverlay({ mod: "ws-specs", kind: "dialog", modal: true, width: 440, props: { dialog: "delete", workspace, spec } });
// It doesn't (state 36): Ask for changes' dialog, titled for a criterion left to check by hand; it
// records the person's differs with their sentence (viewfacts handArgs), which herdr-ws-spec sends to
// the criterion's slice card and its agent. criterion: { n, text, card, cardStatus, inSlice }.
export const openHandDiffers = ({ workspace, spec, criterion }) =>
  openOverlay({ mod: "ws-specs", kind: "dialog", modal: true, ...DIALOG_SIZE["hand-differs"], props: { dialog: "hand-differs", workspace, spec, criterion } });

// The board's words for Esc and × with something typed (ws-board's ASK_AGAIN).
const ASK_AGAIN = { esc: "Press Esc again to close and drop what you typed.", x: "Click × again to close and drop what you typed." };
const message = (e) => String(e?.message ?? e);
const MODEL_CHIPS = 8;
const MONO = "JetBrains Mono"; // ids and branch names, as the Agents list draws its hc line
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// "20 Nov" (with the year when it isn't this one) from an ISO date, "" when it isn't one.
const shortDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ""));
  if (!m) return "";
  const year = Number(m[1]) !== new Date().getFullYear() ? ` ${m[1]}` : "";
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? ""}${year}`;
};

// A multi-line box takes ⌘/Ctrl+Enter itself: it puts a line break at the cursor, then says "submit"
// with `secondary` (ws-board's dropEnterBreak). This takes that break back out.
function dropEnterBreak(state) {
  const at = state.selected_range()?.start ?? -1, text = state.value();
  if (at > 0 && text[at - 1] === "\n") {
    state.set_value(text.slice(0, at - 1) + text.slice(at));
    state.set_selected_range({ start: at - 1, end: at - 1 });
  }
}

// --- Shared pieces, as the package draws them (prdialog.js, ws-board's task dialog) ---

function closeX(t, id, action) {
  return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
    .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => action(cx))
    .child(svg("mods/workspace-chrome/x.svg").size(14));
}

// A footer button; `widths`: every label it can show, laid out unseen so it keeps the widest.
function button(t, id, text, primary, on, action, widths = []) {
  return h_flex().id(id).h(32).px(14).flex_none().items_center().justify_center().rounded(8).border_1()
    .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
    .text_size(12.5).font_medium().when(!on, (el) => el.opacity(0.5)).when(on, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)))
    .on_click((_e, cx) => { if (on) action(cx); })
    .child(v_flex().items_center().child(div().child(text))
      .children(widths.filter((w) => w !== text).map((w) => div().h(0).overflow_hidden().invisible().child(w))));
}

function chip(t, id, label, on, action, tip = null) {
  return div().id(id).h(26).px(10).flex_none().flex().items_center().rounded(13).border_1()
    .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(12)
    .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
    .when(Boolean(tip), (el) => el.tooltip(tip))
    .on_click((_e, cx) => action(cx)).child(label);
}

const box = (t, el) => el.rounded(9).border_1().border_color(t.input).bg(t.background).text_color(t.foreground);

// --- The Agent picker ---

// The decision preset's agent, model and effort, and the pick under "decision", with the chips that
// change it. Used inside Record and Replace (a Popup over the Agent row) and alone as a popup.
export class AgentPicker {
  // key: "decision" (Record, Replace, the starting steps) or "spec" (Start a spec, Recheck, Carry on).
  // gear: drawn in Specs' gear (the Agents rows), with the Kept for row (Every workspace · Only in <name>).
  // It opens showing what the workspace starts with (launch.js resolvePick: its own pick, else the pick for
  // every workspace) and saves a pick where that one came from.
  constructor(workspace, cx, { onClose = null, key = "decision", gear = false } = {}) {
    this.workspace = workspace;
    this.kind = PICKERS[key] ?? PICKERS.decision;
    this.gear = gear;
    this.pick = { agent: null, model: null, effort: null };
    this.src = null;   // resolvePick's answer: { start, shown, from, why, def, defError, own, name }
    this.from = "default";
    this.touched = false; // picked in this picker: its pick is what starts
    this.own = null; // the preset's { agent, model, effort }
    this.open = false;
    this.shut = 0; // when a press outside closed it: the trigger's click right after doesn't open it again
    this.error = null;
    this.agents = null; // the installed ones, as pick keys
    this.listed = {};
    this.looked = new Set();
    this.codexModels = [];
    this.onClose = onClose;
    this.modelFocused = false;
    this.modelIn = InputState.new({ placeholder: "Other model…" });
    this.modelIn.on("focus", (_e, cx) => { this.modelFocused = true; cx.notify(); });
    this.modelIn.on("blur", (_e, cx) => { this.modelFocused = false; cx.notify(); });
    this.modelIn.on("change", (_e, cx) => { this.error = null; cx.notify(); });
    this.modelIn.on("submit", (_e, cx) => this.typedModel(cx));
    if (checking()) return;
    cx.timer.after(1, (cx) => cx.spawn(async (cx) => {
      const [src, preset] = await Promise.all([resolvePick(workspace, this.kind.key), presetNamed(this.kind.preset, workspace).catch(() => null)]);
      this.take(src);
      if (preset?.command) {
        let argv = K.words(preset.command);
        while (argv[0] === "env" || /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[0] ?? "")) argv = argv.slice(1);
        if (K.programOf(argv) && /herdr-ws-agent$/.test(argv[0] ?? "")) argv = argv.slice(1);
        this.own = presetOwn(argv, K);
      }
      cx.notify();
      const all = await knownAgents().catch(() => null);
      if (Array.isArray(all) && all.length) this.agents = all.filter((a) => a?.installed && Array.isArray(a.run)).map((a) => pickKey(a.key)).filter((k) => PICK_ORDER.includes(k));
      this.codexModels = K.configModels(await readTextFile(`${home()}/.codex/config.toml`).catch(() => null));
      const io = { exec, readTextFile, writeTextFile, home };
      for (const cli of PICK_ORDER.filter((c) => K.KNOBS[c]?.list)) this.listed[cli] = (await K.keptModels(io, cli).catch(() => null))?.models ?? [];
      cx.notify();
    }));
  }

  // resolvePick's answer taken: what shows, and where a pick is saved.
  take(src) {
    // A read that failed (herdr-ws-spec status gave no answer) is never "no pick of its own": what showed stays,
    // and nothing is saved or moved until a read works (readFailed).
    if (src?.unread) { this.readFailed = true; this.error = `Couldn't read what ${this.kind.key === "spec" ? "Start a spec" : "Record"} starts with here (herdr-ws-spec status gave no answer); nothing is saved until it reads again.`; return; }
    if (this.readFailed) { this.readFailed = false; this.error = null; }
    src = this.normal(src);
    this.src = src;
    this.from = src.from;
    this.pick = { ...src.shown };
  }
  // A file that doesn't parse doesn't say whether this row had a pick of its own: only one that had says so.
  normal(src) {
    if (src.why === "broken" && !src.own && this.src && this.src.from !== "own" && this.src.why !== "broken") return { ...src, why: null };
    return src;
  }

  // Read again (the gear, after workspace.jsonc or settings.jsonc changed), unless a pick is being saved.
  reload(cx) {
    if (this.saving || this.scoping || checking()) return;
    cx.spawn(async (cx) => {
      const src = await resolvePick(this.workspace, this.kind.key).catch(() => null);
      if (!src || this.saving || this.scoping) return;
      if (src.unread) { this.take(src); cx.notify(); return; }
      if (this.readFailed || JSON.stringify(src) !== JSON.stringify(this.src)) { this.take(src); this.touched = false; cx.notify(); }
    });
  }
  // What a start is handed: the pick made here, else nothing.
  // null unless a pick was made here: the start then asks the rule at that moment (launch.js runPreset,
  // specPick), so a pick changed in the gear, another view or the file since this picker read is what starts.
  startPick() { return this.touched ? this.pick : null; }
  // A dialog's Start: one read, so what shows and what starts are the same. A pick made here as it is;
  // else what the workspace starts with now ({ pick }), or { changed: true } when that read differs from
  // what the trigger showed (it shows the new read; Start asks again). Throws when it can't be read.
  async pickForStart(fallback = null) {
    if (this.touched) return { pick: this.pick };
    const src = await resolvePick(this.workspace, this.kind.key, { fallback });
    if (src.unread) throw new Error(`Couldn't read what ${this.kind.key === "spec" ? "Start a spec" : "Record"} starts with in ${this.wsName()} (herdr-ws-spec status gave no answer), so nothing was started. Try again.`);
    if (startChanged(this.src, this.normal(src))) { this.take(src); return { changed: true }; }
    return { pick: src.start };
  }
  // The amber line beside a dialog's trigger when the pick shown isn't what starts (pickfacts startNote).
  startNote() { return startNote(this.kind.key, this.src, this.own, this.wsName(), this.touched); }
  wsName() { return this.src?.name ?? this.workspace; }

  // The trigger's words: in the gear "Default" while nothing is picked (the row's line says what that is);
  // in the dialogs and beside the starting steps what runs, the preset's own filled in, as before.
  summary() { return this.gear ? pickSummary(this.pick, this.own) : effectiveWords(this.pick, this.own); }
  shown() { return effectivePick(this.pick, this.own); }

  toggle(cx) {
    if (this.open) { this.close(cx); return; }
    this.open = true;
    this.error = null;
    const a = this.shown().agent;
    if (a) this.lookModels(a, cx);
    cx.notify();
  }

  // Every way it closes: the trigger again, a press outside, Esc, Record's Esc. The model box gives the
  // keyboard back to where it came from (only while it still has it).
  close(cx) {
    if (!this.open) return;
    this.open = false;
    this.modelIn.set_value("");
    if (this.modelFocused) { this.modelFocused = false; this.onClose?.(); }
    cx?.notify();
  }

  lookModels(cli, cx) {
    if (!K.KNOBS[cli]?.list || this.looked.has(cli)) return;
    this.looked.add(cli);
    const io = { exec, readTextFile, writeTextFile, home };
    cx.spawn(async (cx) => { this.listed[cli] = await K.listModels(io, cli).catch(() => this.listed[cli] ?? []); cx.notify(); });
  }

  modelsFor(cli, current) {
    const k = K.KNOBS[cli];
    if (!k) return [];
    const e = effectivePick({ agent: cli }, this.own);
    // The preset's own model is the Default chip, not a chip of its own.
    return [...new Set([...k.models, ...(cli === "codex" ? this.codexModels : []), ...(this.listed[cli] ?? []), ...(current ? [current] : [])])]
      .filter((m) => m !== e.ownModel || m === current);
  }

  // A pick: shown at once, saved under "decision" ("spec") in ~/.herdr/settings.jsonc, each write only over the
  // text it read (a few tries when the file changed meanwhile), the newest last.
  choose(change, cx) {
    if (this.readFailed) { cx.notify(); return; }
    if (this.scoping && pressWhileScoping(this.scopeTo) === "ignore") return;
    this.pick = nextPick(this.pick, this.own, change);
    this.touched = true;
    this.error = null;
    if ("agent" in change && change.agent) this.lookModels(change.agent, cx);
    cx.notify();
    // Kept for is moving the pick: this one is saved where it lands, once it has (scope()).
    if (this.scoping) { this.heldPick = true; return; }
    this.save(cx);
  }

  // The pick shown, saved where it came from: the workspace's own, else the pick for every workspace.
  save(cx) {
    this.saveWanted = true;
    if (this.saving) return;
    this.saving = true;
    cx.spawn(async (cx) => {
      const file = `${home()}/.herdr/settings.jsonc`;
      try {
        while (this.saveWanted) {
          this.saveWanted = false;
          const want = { ...this.pick };
          // The workspace's own (Only in <name>): through herdr-ws-spec set agent, in its workspace.jsonc.
          if (this.from === "own") {
            try { await spec([...agentArgs(this.kind.key, want), "--workspace", this.workspace]); }
            catch (e) { this.error = `Couldn't keep the pick for ${this.wsName()}: ${message(e)}`; }
            continue;
          }
          for (let i = 0; ; i++) {
            const old = await readTextFile(file).catch(() => null);
            const out = withPrSetting(old, want, this.kind.key);
            if (out == null) {
              this.error = parsePrSetting(old, this.kind.key).error
                ? "~/.herdr/settings.jsonc isn't valid JSONC, so the pick holds for now only. Fix the file to keep it."
                : `~/.herdr/settings.jsonc has a "${this.kind.key}" this can't change safely, so the pick holds for now only. Change it in the file.`;
              break;
            }
            if (out === old) break;
            try { await writeTextFile(file, out, old); break; }
            catch (e) { if (i >= 2) { this.error = `Couldn't save the pick: ${message(e)}`; break; } }
          }
        }
      } finally {
        this.saving = false;
        // The row's line follows the pick at once (the gear reads what it now starts with).
        if (this.gear) this.reload(cx);
        cx.notify();
      }
    });
  }

  // The gear's Kept for: "own" keeps the pick shown for this workspace only (herdr-ws-spec set agent);
  // "every" takes this workspace's own out, so the pick for every workspace shows again.
  // frozen: workspace.jsonc has a mistake (the view says so): Only in and Same as every workspace are off.
  scope(which, cx) {
    if (this.scoping || this.saving || which === this.from || this.frozen || this.readFailed) return;
    this.scoping = true;
    this.scopeTo = which;
    this.heldPick = false;
    this.error = null;
    cx.notify();
    const keep = { ...this.pick };
    cx.spawn(async (cx) => {
      try {
        await spec([...agentArgs(this.kind.key, which === "own" ? keep : null), "--workspace", this.workspace]);
        const src = await resolvePick(this.workspace, this.kind.key);
        const held = this.heldPick ? { ...this.pick } : null;
        this.take(src);
        // A pick pressed meanwhile: kept, and saved where the pick now lives (scopeOutcome).
        const o = scopeOutcome({ held, shown: this.pick });
        this.pick = o.pick;
        this.touched = o.touched;
        if (o.save) { this.scoping = false; this.save(cx); }
      } catch (e) {
        this.error = `Couldn't change where the pick is kept: ${message(e)}`;
        // Refused: a pick pressed meanwhile is in neither file, so what shows goes back to what is kept.
        const o = scopeOutcome({ failed: true, shown: this.src?.shown ?? this.pick });
        this.pick = o.pick;
        this.touched = o.touched;
      }
      finally { this.scoping = false; this.heldPick = false; cx.notify(); }
    });
  }

  typedPick() {
    const typed = this.modelIn.value().trim(), cli = this.shown().agent;
    if (!typed || !cli) return null;
    const models = this.modelsFor(cli, this.pick.model), low = typed.toLowerCase();
    return models.find((m) => m === typed) ?? models.find((m) => m.toLowerCase().includes(low)) ?? typed;
  }

  typedModel(cx) {
    const pick = this.typedPick();
    if (!pick) return;
    if (!okModel(pick)) { this.error = `“${pick.slice(0, 40)}” isn't a model name: letters, digits and . _ : / @ + - only.`; cx.notify(); return; }
    this.choose({ model: pick }, cx);
    this.modelIn.set_value("");
  }

  // The button showing the pick ("Claude · opus · high ▾"); a press opens the chips over it.
  trigger(t, idp) {
    return h_flex().id(`${idp}-trigger`).h(28).px(10).gap(6).flex_none().items_center().rounded(7).border_1()
      .border_color(this.open ? t.accent : t.input).bg(t.raised).text_size(12).text_color(t.foreground)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .when(!this.open, (el) => el.tooltip("Which agent writes it, with which model and effort"))
      .on_mouse_down("left", () => { const d = Date.now() - this.shut; this.skip = this.shut > 0 && d >= 0 && d < 300; })
      .on_click((_e, cx) => { if (this.skip) { this.skip = false; return; } this.toggle(cx); })
      .child(div().child(this.summary()))
      .child(svg("mods/workspace-chrome/chevron-down.svg").size(12).text_color(t.muted));
  }

  // The trigger with its chips in a Popup opening upward (the Agent row is the dialog's last).
  popup(t, idp) {
    return Popup.new(`${idp}-popup`, this.trigger(t, idp)).anchor("bottom_left")
      .when(this.open, (el) => el.content(this.panel(t, idp, true)));
  }

  // Agent, Model and Effort, then what Default means. floating: drawn in a Popup (closes on a press
  // outside it); else it fills a popup overlay of its own.
  panel(t, idp, floating = false) {
    const section = (text) => div().flex_none().pt(10).pb(5).text_size(11.5).text_color(t.dim).child(text);
    const e = this.shown();
    const agents = PICK_ORDER.filter((k) => !this.agents || this.agents.includes(k) || k === e.agent);
    const models = e.agent ? this.modelsFor(e.agent, this.pick.model) : [];
    const typed = this.modelIn.value();
    const { shown, more } = K.shownModels(models, typed, this.pick.model, MODEL_CHIPS);
    const levels = e.agent ? K.KNOBS[e.agent]?.effort?.levels ?? [] : [];
    const el = v_flex().id(`${idp}-panel`).p(12).pt(4).text_size(12.5).text_color(t.foreground)
      .when(floating, (el) => el.w(360).mb(4).rounded(8).shadow_md().border_1().border_color(t.border).bg(t.popover)
        .on_mouse_down_out((_e, cx) => { this.close(cx); this.shut = Date.now(); }))
      .when(!floating, (el) => el.size_full().bg(t.popover))
      .on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .when(this.gear, (el) => el
        .child(section("Kept for"))
        .child(h_flex().flex_none().gap(6).flex_wrap()
          .child(chip(t, `${idp}-scope-every`, "Every workspace", this.from === "default", (cx) => this.scope("every", cx)))
          .child(this.frozen
            ? div().opacity(0.5).child(chip(t, `${idp}-scope-own`, `Only in ${this.wsName()}`, false, () => {}, "Can't be changed while workspace.jsonc has a mistake"))
            : chip(t, `${idp}-scope-own`, `Only in ${this.wsName()}`, this.from === "own", (cx) => this.scope("own", cx)))))
      .child(section("Agent"))
      .child(h_flex().flex_none().gap(6).flex_wrap()
        .children(agents.map((k) => chip(t, `${idp}-agent-${k}`, PICK_NAMES[k], e.agent === k, (cx) => this.choose({ agent: k }, cx)))))
      .when(Boolean(e.agent), (el) => el
        .child(section("Model"))
        .child(h_flex().flex_none().gap(6).flex_wrap().items_center()
          .child(chip(t, `${idp}-model-default`, defaultModelLabel(this.pick, this.own), !this.pick.model, (cx) => this.choose({ model: null }, cx)))
          .children(shown.map((m) => chip(t, `${idp}-model-${m}`, m, this.pick.model === m, (cx) => { this.modelIn.set_value(""); this.choose({ model: m }, cx); })))
          .child(div().w(models.length > MODEL_CHIPS ? 200 : 130).child(Input.new(this.modelIn).h(26).px(8).rounded(13).border_1()
            .border_color(this.modelFocused ? t.accent : t.input).bg(t.background).text_size(11.5).text_color(t.foreground))))
        .when(more > 0 || Boolean(typed.trim()), (el) => el.child(div().pt(5).text_size(11).text_color(t.dim).truncate()
          .child(typed.trim() ? `Enter picks “${this.typedPick() ?? typed.trim()}”${more ? `; ${more} more match` : ""}` : `${more} more from ${PICK_NAMES[e.agent]}: type part of a name`)))
        .when(levels.length > 0, (el) => el
          .child(section("Effort"))
          .child(h_flex().flex_none().gap(6).flex_wrap()
            .child(chip(t, `${idp}-effort-default`, defaultEffortLabel(this.pick, this.own), !this.pick.effort, (cx) => this.choose({ effort: null }, cx)))
            .children(levels.map((l) => chip(t, `${idp}-effort-${l}`, l, this.pick.effort === l, (cx) => this.choose({ effort: l }, cx)))))))
      .when(Boolean(this.error), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).child(this.error)))
      .child(div().h(1).flex_none().mt(12).mb(8).bg(t.border))
      .child(div().text_size(11.5).text_color(t.dim).child(pickNote(this.own, this.kind.label, this.kind.keptFor, this.from === "own" ? this.wsName() : null)));
    return el;
  }
}

// --- Who builds cards together: the gear's third Agents row (Builds cards together) ---

// The board's start dialog's pick of who builds (a preset or an installed agent), with the gear's Kept for row.
// It shows what the workspace builds with (launch.js resolveBuild: the board's own rule, buildfacts.js
// buildSourceFrom) and saves a pick where that one came from: the workspace's own through herdr-ws-spec set agent
// build, else "build" in ~/.herdr/settings.jsonc (buildfacts.js withBuildPick, the dialog's own writer). Under who
// builds, the dialog's Run on chips (runon.js): another agent for a preset, a model and an effort, over its own.
export class BuildPicker {
  constructor(workspace, cx) {
    this.workspace = workspace;
    this.gear = true;
    this.src = null;  // buildSourceFrom's answer: { start, shown, from, why, choices, def, name }
    this.pick = null; // the pick id shown ("preset:<name>", "agent:<key>")
    this.run = { ...NO_RUN }; // what it runs on over its own: { on, model, effort }, null for Default
    this.runOn = new RunOn(cx, { onPick: (run, cx) => this.put(this.pick, run, cx) });
    this.from = "default";
    this.open = false;
    this.shut = 0;
    this.error = null;
    if (checking()) return;
    cx.timer.after(1, (cx) => cx.spawn(async (cx) => { this.take(await resolveBuild(workspace)); cx.notify(); }));
  }
  wsName() { return this.src?.name ?? this.workspace; }
  // As AgentPicker's take(): a read that failed keeps what showed (nothing yet: "Reading…"), says so, and nothing is
  // saved or moved until a read works; a file that doesn't parse doesn't say the row had a pick of its own unless it
  // had one before (normal()).
  take(src) {
    if (!src || src.unread) { this.readFailed = true; this.error = "Couldn't read who builds here (herdr-ws-spec status gave no answer); nothing is saved until it reads again."; return; }
    if (this.readFailed) { this.readFailed = false; this.error = null; }
    src = this.normal(src);
    this.src = src;
    this.from = src.from;
    this.pick = src.shown;
    this.run = src.shownRun;
  }
  normal(src) {
    if (src.why === "broken" && src.parse && this.src && this.src.from !== "own" && this.src.why !== "broken") return { ...src, why: null, parse: false };
    return src;
  }
  reload(cx) {
    if (this.saving || this.scoping || checking()) return;
    cx.spawn(async (cx) => {
      const src = await resolveBuild(this.workspace).catch(() => null);
      if (this.saving || this.scoping) return;
      if (!src || src.unread || this.readFailed || JSON.stringify(this.normal(src)) !== JSON.stringify(this.src)) { this.take(src); cx.notify(); }
    });
  }
  summary() { return this.pick ? buildPickWords(this.pick, this.src?.choices, this.run) : this.src ? "Nobody yet" : "Reading…"; }
  toggle(cx) { if (this.open) { this.close(cx); return; } this.open = true; this.error = null; this.lookModels(cx); cx.notify(); }
  // The pick shown, handed to the Run on chips; false when it has none (no longer offered, or an agent like Cursor).
  showRun() {
    const c = (this.src?.choices ?? []).find((x) => x.id === this.pick);
    if (!c) return false;
    this.runOn.show({ kind: c.kind, name: c.label ?? c.name, own: buildOwn(c.id, this.src.presets, this.src.agents), run: this.run });
    return this.runOn.offers();
  }
  lookModels(cx) { if (this.showRun()) this.runOn.lookModels(this.runOn.shown().agent, cx); }
  close(cx) { if (!this.open) return; this.open = false; this.runOn.leaveBox(); cx?.notify(); }

  // A press on who builds: another one runs with its own agent, model and effort again (the dialog's rule).
  choose(id, cx) { this.put(id, id === this.pick ? this.run : { ...NO_RUN }, cx); }
  // A press: shown at once and saved where the pick came from; while Kept for moves it, held (to this workspace)
  // or ignored (to every workspace: it would be built on the own pick that is leaving), as the other rows do.
  // false: not taken.
  put(id, run, cx) {
    if (this.readFailed || !this.src || !id) { cx.notify(); return false; }
    if (this.scoping && this.scopeTo === "every") return false;
    this.pick = id;
    this.run = run;
    this.error = null;
    this.lookModels(cx);
    cx.notify();
    if (this.scoping) { this.heldPick = true; return; }
    this.save(cx);
  }
  save(cx) {
    this.saveWanted = true;
    if (this.saving) return;
    this.saving = true;
    cx.spawn(async (cx) => {
      const file = `${home()}/.herdr/settings.jsonc`;
      try {
        while (this.saveWanted) {
          this.saveWanted = false;
          const want = this.pick, run = this.run;
          if (this.from === "own") {
            const args = buildArgs(want, ["--workspace", this.workspace], run);
            if (!args) { this.error = "This name can't be kept in workspace.jsonc."; continue; }
            try { await spec(args); }
            catch (e) { this.error = `Couldn't keep the pick for ${this.wsName()}: ${message(e)}`; }
            continue;
          }
          for (let i = 0; ; i++) {
            const old = await readTextFile(file).catch(() => null);
            const out = withBuildPick(old, want, run);
            if (out == null) {
              this.error = parseBuildPick(old).error
                ? "~/.herdr/settings.jsonc isn't valid JSONC, so who builds isn't remembered. Fix the file to keep it."
                : '~/.herdr/settings.jsonc has a "build" this can\'t change safely, so who builds isn\'t remembered. Change it in the file.';
              break;
            }
            if (out === old) break;
            try { await writeTextFile(file, out, old); break; }
            catch (e) { if (i >= 2) { this.error = `Couldn't save the pick: ${message(e)}`; break; } }
          }
        }
      } finally {
        this.saving = false;
        this.reload(cx);
        cx.notify();
      }
    });
  }
  // Kept for: "own" keeps the pick shown for this workspace only, "every" takes it out. Off while workspace.jsonc
  // has a mistake (frozen) or a read failed. A refused move puts back what is kept.
  scope(which, cx) {
    if (this.scoping || this.saving || which === this.from || this.frozen || this.readFailed || !this.src) return;
    if (which === "own" && !this.pick) { this.error = "Pick who builds first, then keep it for this workspace."; cx.notify(); return; }
    this.scoping = true;
    this.scopeTo = which;
    this.heldPick = false;
    this.error = null;
    cx.notify();
    const args = buildArgs(which === "own" ? this.pick : null, ["--workspace", this.workspace], this.run);
    if (!args) { this.scoping = false; this.error = "This name can't be kept in workspace.jsonc."; cx.notify(); return; }
    cx.spawn(async (cx) => {
      try {
        await spec(args);
        const src = await resolveBuild(this.workspace);
        const held = this.heldPick ? { pick: this.pick, run: this.run } : null;
        this.take(src);
        if (held && !src.unread) { this.pick = held.pick; this.run = held.run; this.scoping = false; this.save(cx); }
      } catch (e) {
        this.error = `Couldn't change where the pick is kept: ${message(e)}`;
        this.pick = this.src?.shown ?? this.pick;
        this.run = this.src?.shownRun ?? this.run;
      } finally { this.scoping = false; this.heldPick = false; cx.notify(); }
    });
  }

  trigger(t, idp) {
    return h_flex().id(`${idp}-trigger`).h(28).px(10).gap(6).flex_none().items_center().rounded(7).border_1()
      .border_color(this.open ? t.accent : t.input).bg(t.raised).text_size(12).text_color(t.foreground)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .when(!this.open, (el) => el.tooltip("Who leads a build: a preset or an agent, and what it runs on"))
      .on_mouse_down("left", () => { const d = Date.now() - this.shut; this.skip = this.shut > 0 && d >= 0 && d < 300; })
      .on_click((_e, cx) => { if (this.skip) { this.skip = false; return; } this.toggle(cx); })
      .child(div().child(this.summary()))
      .child(svg("mods/workspace-chrome/chevron-down.svg").size(12).text_color(t.muted));
  }
  popup(t, idp) {
    return Popup.new(`${idp}-popup`, this.trigger(t, idp)).anchor("bottom_left")
      .when(this.open, (el) => el.content(this.panel(t, idp)));
  }
  // Kept for, then the start dialog's choices: its presets, then the installed agents, then what the pick runs on. The
  // chips scroll once they're taller than the panel may be (many presets); the last line stays.
  panel(t, idp) {
    const section = (text) => div().flex_none().pt(10).pb(5).text_size(11.5).text_color(t.dim).child(text);
    const choices = this.src?.choices ?? [];
    const presets = choices.filter((c) => c.kind === "preset"), agents = choices.filter((c) => c.kind === "agent");
    // A pick no longer offered still shows, lit, so the row's amber line has its chip.
    const gone = this.pick && !choices.some((c) => c.id === this.pick) ? [{ id: this.pick, kind: this.pick.split(":")[0], name: this.pick.replace(/^(preset|agent):/, "") }] : [];
    const chips = (cs) => h_flex().flex_none().gap(6).flex_wrap()
      .children(cs.map((c) => chip(t, `${idp}-${c.id}`, c.label ?? c.name, this.pick === c.id, (cx) => this.choose(c.id, cx), c.tip || null)));
    const runs = this.showRun();
    const list = v_flex().id(`${idp}-list`).flex_1().min_h(0).overflow_y_scrollbar()
      .child(section("Kept for"))
      .child(h_flex().flex_none().gap(6).flex_wrap()
        .child(chip(t, `${idp}-scope-every`, "Every workspace", this.from === "default", (cx) => this.scope("every", cx)))
        .child(this.frozen
          ? div().opacity(0.5).child(chip(t, `${idp}-scope-own`, `Only in ${this.wsName()}`, false, () => {}, "Can't be changed while workspace.jsonc has a mistake"))
          : chip(t, `${idp}-scope-own`, `Only in ${this.wsName()}`, this.from === "own", (cx) => this.scope("own", cx))))
      .child(section("Preset"))
      .child(presets.length || gone.some((g) => g.kind === "preset") ? chips([...presets, ...gone.filter((g) => g.kind === "preset")]) : div().text_size(12).text_color(t.dim).child("No presets here."))
      .child(section("Agent"))
      .child(agents.length || gone.some((g) => g.kind === "agent") ? chips([...agents, ...gone.filter((g) => g.kind === "agent")]) : div().text_size(12).text_color(t.dim).child("Checking installed agents…"))
      .when(runs, (el) => el.children(this.runOn.sections(t, `${idp}-run`, "Run on")));
    return v_flex().id(`${idp}-panel`).p(12).pt(4).text_size(12.5).text_color(t.foreground)
      .w(360).max_h(540).mb(4).rounded(8).shadow_md().border_1().border_color(t.border).bg(t.popover)
      .on_mouse_down_out((_e, cx) => { this.close(cx); this.shut = Date.now(); })
      .on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .child(list)
      .when(Boolean(this.error), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).child(this.error)))
      .child(div().h(1).flex_none().mt(12).mb(8).bg(t.border))
      .child(div().text_size(11.5).text_color(t.dim).child(`A pick here is kept for Build slices and Build together…${this.from === "own" ? ` in ${this.wsName()} only` : ""}; the start dialog opens with it.`));
  }
}

// What the starting steps' trigger shows, for a view that draws its own.
export async function pickerSummary(workspace, key = "decision") {
  const kind = PICKERS[key] ?? PICKERS.decision;
  const [src, preset] = await Promise.all([resolvePick(workspace, kind.key), presetNamed(kind.preset, workspace).catch(() => null)]);
  const pick = src.shown;
  let argv = preset?.command ? K.words(preset.command) : [];
  while (argv[0] === "env" || /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[0] ?? "")) argv = argv.slice(1);
  if (/herdr-ws-agent$/.test(argv[0] ?? "")) argv = argv.slice(1);
  return effectiveWords(pick, argv.length ? presetOwn(argv, K) : null);
}

export const specPickerSummary = (workspace) => pickerSummary(workspace, "spec");

// --- Record a decision, and Replace ---

class RecordDialog {
  constructor(p, cx) {
    this.p = p;
    this.replace = p.dialog === "replace" ? p.decision ?? null : null;
    this.handle = cx.focus_handle();
    this.textIn = TextareaState.new({ rows: 3, placeholder: this.replace ? "What should replace it, and why." : "What was decided, and why. A sentence or two is enough." });
    this.branchIn = InputState.new({ value: "decision/new" });
    if (typeof p.text === "string" && p.text.trim()) { this.textIn.set_value(p.text); this.started = p.text; }
    this.branchTyped = false; // the person changed the name: the text no longer names it
    this.setting = false;
    this.status = p.status ?? null;
    this.where = null; // a repo's name, or "out"
    this.repos = {}; // name -> { start, taken } once read, or { error }
    this.busy = null; // "tree" | "start" while it starts
    this.error = null;
    this.escAsked = false;
    this.details = true;
    this.boxFocused = null;
    this.picker = new AgentPicker(p.workspace, cx, { onClose: () => this.textIn.focus() });
    for (const b of [this.textIn, this.branchIn]) {
      b.on("focus", () => { this.boxFocused = b; });
      b.on("blur", () => { if (this.boxFocused === b) this.boxFocused = null; });
    }
    this.textIn.on("change", (_e, cx) => { this.unask(); this.error = null; this.autoBranch(); cx.notify(); });
    this.branchIn.on("change", (_e, cx) => { if (!this.setting) { this.branchTyped = true; this.unask(); this.error = null; } cx.notify(); });
    this.textIn.on("submit", (e, cx) => { if (!e?.secondary) return; dropEnterBreak(this.textIn); this.start(cx); });
    this.branchIn.on("submit", (_e, cx) => this.start(cx));
    this.handle.focus();
    this.textIn.focus();
    cx.timer.after(400, () => { if (!this.boxFocused) this.textIn.focus(); });
    if (checking()) return;
    cx.timer.after(1, (cx) => cx.spawn(async (cx) => {
      try { this.status ??= await specStatus(p.workspace); }
      catch (e) { this.error = `Couldn't read the workspace: ${message(e)}`; cx.notify(); return; }
      const last = shared("workspaces.specs.record")?.[p.workspace] ?? null;
      this.where = this.replace ? (this.replace.repo ?? "out") : whereStart({ repos: this.status.repos, keep: this.status.keep, last });
      cx.notify();
      if (this.where !== "out") await this.readRepo(this.where, cx);
    }));
  }

  wsName() { return this.status?.name || this.p.workspace; }

  unask() { this.escAsked = false; }

  // The repo's default branch and taken names, once per repo; the branch's name again.
  async readRepo(name, cx) {
    if (this.repos[name]) { this.autoBranch(); cx.notify(); return; }
    const repo = (this.status?.repos ?? []).find((r) => r.name === name);
    if (!repo?.path) { this.repos[name] = { error: `${name} can't be read.` }; cx.notify(); return; }
    try {
      const info = await repoInfo(repo.path);
      this.repos[name] = { start: info.start, taken: info.taken };
      if (!info.start) this.repos[name].error = `${name} has no branch to start from: make a first commit there.`;
    } catch (e) { this.repos[name] = { error: message(e) }; }
    this.autoBranch();
    cx.notify();
  }

  // The name from the text, free here and on origin, until the person types their own.
  autoBranch() {
    if (this.branchTyped) return;
    const taken = this.repos[this.where]?.taken ?? new Set();
    const next = freeBranch(decisionBranch(this.textIn.value()), taken);
    if (next === this.branchIn.value()) return;
    this.setting = true;
    this.branchIn.set_value(next);
    this.setting = false;
  }

  pickWhere(name, cx) {
    if (this.busy || this.replace || this.where === name) return;
    this.where = name;
    this.error = null; this.unask();
    cx.notify();
    if (name !== "out") cx.spawn(async (cx) => this.readRepo(name, cx));
  }

  // Something typed that closing would drop (a text it was opened with doesn't count).
  changed() { return (Boolean(this.textIn.value().trim()) && this.textIn.value() !== (this.started ?? "")) || this.branchTyped; }

  guardedClose(cx, via) {
    if (this.busy) return;
    if (this.changed() && !this.escAsked) { this.escAsked = via; cx.notify(); return; }
    closeOverlay(this.p.overlay);
  }

  start(cx) {
    if (this.busy || !this.status || !this.where) return;
    if (this.picker.open) { this.picker.close(cx); return; }
    const text = this.textIn.value().trim();
    this.unask();
    if (!text) { this.error = this.replace ? "Say what should replace it first." : "Say what was decided first."; cx.notify(); return; }
    const out = this.where === "out";
    const typed = this.branchIn.value().trim();
    if (!out) {
      const problem = branchProblem(typed) ?? this.repos[this.where]?.error ?? null;
      if (problem) { this.error = problem; cx.notify(); return; }
    }
    this.busy = out ? "start" : "tree";
    this.error = null;
    cx.notify();
    const ws = this.p.workspace, where = this.where;
    cx.spawn(async (cx) => {
      try {
        const p = await this.picker.pickForStart(this.status);
        if (p.changed) { this.error = `What this starts with changed since the dialog opened: ${this.picker.summary()} now. Press ${this.replace ? "Propose replacement" : "Record decision"} again to start it.`; return; }
        const r = await startRecord({ workspace: ws, text, where, branch: typed, pick: p.pick, status: this.status,
          replaces: this.replace ? { id: this.replace.id, title: this.replace.title } : null });
        if (!out && !this.replace) setShared("workspaces.specs.record", { ...(shared("workspaces.specs.record") ?? {}), [ws]: where });
        if (r.branch && r.branch !== typed) { this.setting = true; this.branchIn.set_value(r.branch); this.setting = false; }
        this.busy = null;
        closeOverlay(this.p.overlay);
      } catch (e) {
        this.error = message(e);
      } finally {
        this.busy = null;
        cx.notify();
      }
    });
  }

  render(cx) {
    const t = theme(), mac = window()?.platform === "macos";
    const rep = this.replace, out = this.where === "out", wsName = this.wsName();
    const st = this.status;
    const label = (text) => div().w(140).flex_none().text_size(12.5).text_color(t.muted).child(text);
    const row = (id, name, value) => h_flex().id(id).flex_none().min_h(40).py(4).items_center().child(label(name)).child(div().flex_1().min_w(0).child(value));
    const main = rep ? "Propose replacement" : "Record decision";
    const labels = [main, "Making the branch…", "Starting…"];
    const busyLabel = this.busy === "tree" ? "Making the branch…" : this.busy === "start" ? "Starting…" : main;
    const repoState = this.repos[this.where] ?? null;
    const typed = this.branchIn.value().trim();
    const takenTyped = !out && this.branchTyped && Boolean(repoState?.taken?.has(typed));
    const used = takenTyped ? freeBranch(typed, repoState.taken) : typed;

    // Where: the repos and Out of the repos; fixed to the retired decision's home for Replace.
    const whereValue = rep
      ? h_flex().gap(8).items_center().child(chip(t, "rec-where-fixed", out ? OUT_LABEL : this.where ?? "…", true, () => {}))
        .child(div().text_size(11.5).text_color(t.dim).child(out ? "where the decision it replaces is kept" : "the repo of the decision it replaces"))
      : v_flex().gap(6)
        .child(h_flex().gap(6).flex_wrap().items_center()
          .children(whereChips(st?.repos).map((n) => chip(t, `rec-where-${n}`, n === "out" ? OUT_LABEL : n, this.where === n, (cx) => this.pickWhere(n, cx),
            n === "out" ? `${wsName}'s own folder, outside git` : null))))
        .when(st?.keep === "out", (el) => el.child(div().text_size(11.5).text_color(t.dim).child(keepsOutLine(wsName))));
    // Branch: a box with its name and where it goes; out of the repos, why there is none.
    const branchValue = out
      ? div().text_size(12.5).text_color(t.foreground).child(noBranchLine(wsName))
      : v_flex().gap(6)
        .child(div().w(300).child(box(t, Input.new(this.branchIn).h(30).px(10).text_size(12).font_family(MONO))))
        .child(div().text_size(11.5).text_color(t.dim)
          .child(repoState?.error ? repoState.error : branchNote({ base: repoState?.start?.name ?? "", taken: takenTyped, typed, used })));
    const note = this.picker.startNote();
    const agentValue = v_flex().gap(4).child(h_flex().gap(8).items_center().child(this.picker.popup(t, "rec-pick"))
      .when(!this.picker.open, (el) => el.child(div().text_size(11.5).text_color(t.dim).child(`runs the decision preset${this.picker.from === "own" ? ` · kept for Record in ${this.picker.wsName()} only` : ""}`))))
      .when(Boolean(note) && !this.picker.open, (el) => el.child(div().text_size(11.5).text_color(t.working).child(note)));

    const onClose = (_e, cx) => { cx.stop_propagation(); if (this.picker.open) { this.picker.close(cx); return; } this.guardedClose(cx, "esc"); };
    return v_flex().id("rec-dialog").track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_action("overlay.close", onClose).on_action("tab.close", onClose).on_action("pane.close", onClose)
      .on_mouse_down("left", (_e, cx) => {
        if (this.escAsked) { this.unask(); cx.notify(); }
        cx.timer.after(30, () => { if (!this.boxFocused && !this.picker.modelFocused && !this.handle.is_focused()) this.handle.focus(); });
      })
      .on_key_down((e, cx) => {
        if (this.escAsked) { this.unask(); cx.notify(); }
        if (e.key === "enter" && !e.is_held && (e.modifiers?.platform || e.modifiers?.control)) { this.start(cx); cx.stop_propagation(); }
      })
      .child(h_flex().gap(10).items_center()
        .child(div().flex_1().text_size(15).font_semibold().child(rep ? "Replace a decision" : "Record a decision"))
        .child(closeX(t, "rec-close", (cx) => this.guardedClose(cx, "x"))))
      .when(Boolean(rep), (el) => el.child(v_flex().id("rec-retires").mt(12).flex_none().px(12).py(9).rounded(8).border_1().border_color(t.accent).bg(t.selected)
        .child(h_flex().gap(6).text_size(12.5).font_semibold().child(div().flex_none().child("Retires")).child(div().flex_none().font_family(MONO).child(rep.id)).child(div().min_w(0).truncate().child(rep.title ?? "")))
        .child(div().pt(3).text_size(12).text_color(t.muted)
          .child(`${shortDate(rep.accepted_at) ? `In force since ${shortDate(rep.accepted_at)}. ` : ""}It stays in force until you accept the replacement.`))))
      .child(div().mt(12).h(76).flex_none().child(box(t, Textarea.new(this.textIn).size_full().p(8).text_size(12.5))))
      .child(div().pt(10).flex_none().text_size(12).text_color(t.muted).child(recordNote({ where: this.where ?? (st?.keep === "out" ? "out" : ""), wsName, replaces: rep?.id ?? null })))
      .child(h_flex().id("rec-details").mt(12).flex_none().h(26).gap(6).items_center().cursor_pointer()
        .on_click((_e, cx) => { this.details = !this.details; this.picker.close(cx); cx.notify(); })
        .child(svg(`mods/workspace-chrome/chevron-${this.details ? "down" : "right"}.svg`).size(13).text_color(t.muted))
        .child(div().text_size(12.5).font_medium().child("Details"))
        .when(!this.details, (el) => el.child(div().text_size(11.5).text_color(t.dim).truncate()
          .child([out ? OUT_LABEL : this.where, out ? "no branch" : typed, this.picker.summary()].filter(Boolean).join(" · ")))))
      .when(this.details, (el) => el
        .child(row("rec-where", "Where", st ? whereValue : div().text_size(12).text_color(t.dim).child("Reading the workspace…")))
        .child(row("rec-branch", "Branch", branchValue))
        .child(row("rec-agent", "Agent", agentValue)))
      .child(div().flex_1())
      .when(Boolean(this.error || this.escAsked), (el) => el.child(div().pt(8).text_size(11.5).text_color(this.escAsked ? t.working : t.blocked).child(this.escAsked ? ASK_AGAIN[this.escAsked] : this.error)))
      .child(h_flex().pt(14).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(`${mac ? "⌘" : "Ctrl+"}↵ starts it`))
        .child(button(t, "rec-cancel", "Cancel", false, !this.busy, (cx) => this.guardedClose(cx, "x")))
        .child(button(t, "rec-start", busyLabel, true, !this.busy && Boolean(st && this.where), (cx) => this.start(cx), labels)));
  }
}

// --- Start a spec (state 9) ---

class StartSpecDialog {
  constructor(p, cx) {
    this.p = p;
    this.handle = cx.focus_handle();
    this.textIn = TextareaState.new({ rows: 3, placeholder: "The feature, in a sentence or two: who it's for and what changes for them." });
    this.branchIn = InputState.new({ value: "spec/new" });
    if (typeof p.text === "string" && p.text.trim()) { this.textIn.set_value(p.text); this.started = p.text; }
    this.branchTyped = false;
    this.setting = false;
    this.status = p.status ?? null;
    this.where = null;
    this.repos = {};
    this.docs = Array.isArray(p.documents) ? p.documents.filter((n) => typeof n === "string" && n) : []; // the documents picked, as names in the documents folder
    this.folderDocs = null;  // the documents folder's files, once read
    this.docsOpen = false;   // + Add's list
    this.docsShut = 0;       // when a press outside closed it (the + Add click right after doesn't open it again)
    this.adding = false;     // Add files… running
    this.busy = null;
    this.error = null;
    this.escAsked = false;
    this.details = true;
    this.boxFocused = null;
    this.picker = new AgentPicker(p.workspace, cx, { onClose: () => this.textIn.focus(), key: "spec" });
    for (const b of [this.textIn, this.branchIn]) {
      b.on("focus", () => { this.boxFocused = b; });
      b.on("blur", () => { if (this.boxFocused === b) this.boxFocused = null; });
    }
    this.textIn.on("change", (_e, cx) => { this.unask(); this.error = null; this.autoBranch(); cx.notify(); });
    this.branchIn.on("change", (_e, cx) => { if (!this.setting) { this.branchTyped = true; this.unask(); this.error = null; } cx.notify(); });
    this.textIn.on("submit", (e, cx) => { if (!e?.secondary) return; dropEnterBreak(this.textIn); this.start(cx); });
    this.branchIn.on("submit", (_e, cx) => this.start(cx));
    this.handle.focus();
    this.textIn.focus();
    cx.timer.after(400, () => { if (!this.boxFocused) this.textIn.focus(); });
    if (checking()) return;
    cx.timer.after(1, (cx) => cx.spawn(async (cx) => {
      try { this.status ??= await specStatus(p.workspace); }
      catch (e) { this.error = `Couldn't read the workspace: ${message(e)}`; cx.notify(); return; }
      const last = shared("workspaces.specs.record")?.[p.workspace] ?? null;
      this.where = whereStart({ repos: this.status.repos, keep: this.status.keep, last });
      cx.notify();
      this.readDocs(cx);
      if (this.where !== "out") await this.readRepo(this.where, cx);
    }));
  }

  wsName() { return this.status?.name || this.p.workspace; }
  unask() { this.escAsked = false; }

  readDocs(cx) {
    cx.spawn(async (cx) => { this.folderDocs = await listDocs(docsDirOf(this.status ?? {})).catch(() => []); cx.notify(); });
  }

  async readRepo(name, cx) {
    if (this.repos[name]) { this.autoBranch(); cx.notify(); return; }
    const repo = (this.status?.repos ?? []).find((r) => r.name === name);
    if (!repo?.path) { this.repos[name] = { error: `${name} can't be read.` }; cx.notify(); return; }
    try {
      const info = await repoInfo(repo.path);
      this.repos[name] = { start: info.start, taken: info.taken };
      if (!info.start) this.repos[name].error = `${name} has no branch to start from: make a first commit there.`;
    } catch (e) { this.repos[name] = { error: message(e) }; }
    this.autoBranch();
    cx.notify();
  }

  autoBranch() {
    if (this.branchTyped) return;
    const next = freeBranch(specBranch(this.textIn.value()), this.repos[this.where]?.taken ?? new Set());
    if (next === this.branchIn.value()) return;
    this.setting = true;
    this.branchIn.set_value(next);
    this.setting = false;
  }

  pickWhere(name, cx) {
    if (this.busy || this.where === name) return;
    this.where = name;
    this.error = null; this.unask();
    cx.notify();
    if (name !== "out") cx.spawn(async (cx) => this.readRepo(name, cx));
  }

  toggleDocs(cx) {
    if (this.docsOpen) { this.docsOpen = false; cx.notify(); return; }
    this.picker.close(cx);
    this.docsOpen = true;
    this.unask();
    cx.notify();
    this.readDocs(cx); // a file put there since the dialog opened shows too
  }

  addDoc(name, cx) {
    if (!this.docs.includes(name)) this.docs = [...this.docs, name];
    this.docsOpen = false;
    cx.notify();
  }

  // Add files…: the system's file picker; what it copies into the documents folder is picked here.
  addFiles(cx) {
    if (this.adding || !this.status) return;
    this.docsOpen = false;
    this.adding = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await addDocuments({ workspace: this.p.workspace, status: this.status });
        if (r) {
          for (const n of [...r.copied.map((c) => c.name), ...r.same]) if (!this.docs.includes(n)) this.docs = [...this.docs, n];
          this.folderDocs = await listDocs(r.folder).catch(() => this.folderDocs);
        }
      } catch (e) { this.error = `Couldn't add the files: ${message(e)}`; }
      finally { this.adding = false; cx.notify(); }
    });
  }

  changed() {
    const given = Array.isArray(this.p.documents) ? this.p.documents : [];
    return (Boolean(this.textIn.value().trim()) && this.textIn.value() !== (this.started ?? "")) || this.branchTyped
      || this.docs.length !== given.length || this.docs.some((n) => !given.includes(n));
  }

  guardedClose(cx, via) {
    if (this.busy) return;
    if (this.changed() && !this.escAsked) { this.escAsked = via; cx.notify(); return; }
    closeOverlay(this.p.overlay);
  }

  start(cx) {
    if (this.busy || !this.status || !this.where) return;
    if (this.picker.open) { this.picker.close(cx); return; }
    if (this.docsOpen) { this.docsOpen = false; cx.notify(); return; }
    const text = this.textIn.value().trim();
    this.unask();
    if (!text) { this.error = "Say what the feature is first."; cx.notify(); return; }
    const out = this.where === "out";
    const typed = this.branchIn.value().trim();
    if (!out) {
      const problem = branchProblem(typed, "spec/") ?? this.repos[this.where]?.error ?? null;
      if (problem) { this.error = problem; cx.notify(); return; }
    }
    this.busy = out ? "start" : "tree";
    this.error = null;
    cx.notify();
    const ws = this.p.workspace, where = this.where;
    cx.spawn(async (cx) => {
      try {
        const p = await this.picker.pickForStart(this.status);
        if (p.changed) { this.error = `What this starts with changed since the dialog opened: ${this.picker.summary()} now. Press Start spec again to start it.`; return; }
        await startSpec({ workspace: ws, text, where, branch: typed, documents: this.docs, pick: p.pick, status: this.status });
        if (!out) setShared("workspaces.specs.record", { ...(shared("workspaces.specs.record") ?? {}), [ws]: where });
        this.busy = null;
        closeOverlay(this.p.overlay);
      } catch (e) {
        this.error = message(e);
      } finally {
        this.busy = null;
        cx.notify();
      }
    });
  }

  // A picked document: its name and a × that takes it off.
  docChip(t, name) {
    return h_flex().id(`ss-doc-${name}`).h(26).pl(10).pr(4).gap(4).flex_none().items_center().rounded(13).border_1()
      .border_color(t.accent).bg(t.selected).text_size(12).text_color(t.foreground)
      .child(div().max_w(220).truncate().child(name))
      .child(div().id(`ss-doc-x-${name}`).size(18).flex().items_center().justify_center().rounded(9).cursor_pointer()
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Take it off")
        .on_click((_e, cx) => { this.docs = this.docs.filter((n) => n !== name); this.unask(); cx.notify(); })
        .child(svg("mods/workspace-chrome/x.svg").size(11)));
  }

  // + Add, with the documents folder's files in a Popup opening upward.
  docsAdd(t) {
    const trigger = h_flex().id("ss-docs-add").h(26).px(10).flex_none().items_center().rounded(13).border_1()
      .border_color(this.docsOpen ? t.accent : t.input).bg(t.background).text_size(12).text_color(this.adding ? t.dim : t.foreground)
      .cursor_pointer().hover((s) => s.text_color(t.foreground))
      .when(!this.docsOpen, (el) => el.tooltip("Pick a document from the documents folder, or add files to it"))
      .on_mouse_down("left", () => { const d = Date.now() - this.docsShut; this.docsSkip = this.docsShut > 0 && d >= 0 && d < 300; })
      .on_click((_e, cx) => { if (this.docsSkip) { this.docsSkip = false; return; } if (!this.adding) this.toggleDocs(cx); })
      .child(this.adding ? "Adding…" : "+ Add");
    const choices = docChoices(this.folderDocs ?? [], this.docs);
    const row = (id, label, action, dim = false) => div().id(id).flex_none().h(28).px(10).flex().items_center().rounded(6).cursor_pointer()
      .text_size(12.5).text_color(dim ? t.muted : t.foreground).hover((s) => s.bg(t.hover)).on_click((_e, cx) => action(cx))
      .child(div().min_w(0).truncate().child(label));
    const panel = v_flex().id("ss-docs-panel").w(300).max_h(260).mb(4).p(6).rounded(8).shadow_md().border_1().border_color(t.border).bg(t.popover)
      .on_mouse_down_out((_e, cx) => { this.docsOpen = false; this.docsShut = Date.now(); cx.notify(); })
      .on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .child(v_flex().id("ss-docs-list").flex_1().min_h(0).overflow_y_scrollbar()
        .when(this.folderDocs === null, (el) => el.child(div().px(10).py(6).text_size(12).text_color(t.dim).child("Reading the documents folder…")))
        .when(this.folderDocs !== null && !choices.length, (el) => el.child(div().px(10).py(6).text_size(12).text_color(t.dim)
          .child(this.folderDocs?.length ? "Every document there is picked." : "No documents in the folder yet.")))
        .children(choices.map((n) => row(`ss-docs-${n}`, n, (cx) => this.addDoc(n, cx)))))
      .child(div().h(1).flex_none().my(4).bg(t.border))
      .child(row("ss-docs-files", "Add files…", (cx) => this.addFiles(cx), true));
    return Popup.new("ss-docs-popup", trigger).anchor("bottom_left").when(this.docsOpen, (el) => el.content(panel));
  }

  render(cx) {
    const t = theme(), mac = window()?.platform === "macos";
    const out = this.where === "out", wsName = this.wsName(), st = this.status;
    const label = (text) => div().w(140).flex_none().text_size(12.5).text_color(t.muted).child(text);
    const row = (id, name, value) => h_flex().id(id).flex_none().min_h(40).py(4).items_center().child(label(name)).child(div().flex_1().min_w(0).child(value));
    const main = "Start spec";
    const labels = [main, "Making the branch…", "Starting…"];
    const busyLabel = this.busy === "tree" ? "Making the branch…" : this.busy === "start" ? "Starting…" : main;
    const repoState = this.repos[this.where] ?? null;
    const typed = this.branchIn.value().trim();
    const takenTyped = !out && this.branchTyped && Boolean(repoState?.taken?.has(typed));
    const used = takenTyped ? freeBranch(typed, repoState.taken) : typed;

    const whereValue = v_flex().gap(6)
      .child(h_flex().gap(6).flex_wrap().items_center()
        .children(whereChips(st?.repos).map((n) => chip(t, `ss-where-${n}`, n === "out" ? OUT_LABEL : n, this.where === n, (cx) => this.pickWhere(n, cx),
          n === "out" ? `${wsName}'s own folder, outside git` : null))))
      .when(st?.keep === "out", (el) => el.child(div().text_size(11.5).text_color(t.dim).child(`${wsName} keeps decisions and specs out of its repos`)));
    const branchValue = out
      ? div().text_size(12.5).text_color(t.foreground).child(specNoBranchLine(wsName))
      : v_flex().gap(6)
        .child(div().w(300).child(box(t, Input.new(this.branchIn).h(30).px(10).text_size(12).font_family(MONO))))
        .child(div().text_size(11.5).text_color(t.dim)
          .child(repoState?.error ? repoState.error : branchNote({ base: repoState?.start?.name ?? "", taken: takenTyped, typed, used })));
    const docsValue = h_flex().gap(6).flex_wrap().items_center()
      .children(this.docs.map((n) => this.docChip(t, n)))
      .child(this.docsAdd(t));
    const note = this.picker.startNote();
    const agentValue = v_flex().gap(4).child(h_flex().gap(8).items_center().child(this.picker.popup(t, "ss-pick"))
      .when(!this.picker.open, (el) => el.child(div().text_size(11.5).text_color(t.dim).child(`${PICKERS.spec.runs}${this.picker.from === "own" ? ` in ${this.picker.wsName()} only` : ""}`))))
      .when(Boolean(note) && !this.picker.open, (el) => el.child(div().text_size(11.5).text_color(t.working).child(note)));

    const onClose = (_e, cx) => {
      cx.stop_propagation();
      if (this.picker.open) { this.picker.close(cx); return; }
      if (this.docsOpen) { this.docsOpen = false; cx.notify(); return; }
      this.guardedClose(cx, "esc");
    };
    return v_flex().id("ss-dialog").track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_action("overlay.close", onClose).on_action("tab.close", onClose).on_action("pane.close", onClose)
      .on_mouse_down("left", (_e, cx) => {
        if (this.escAsked) { this.unask(); cx.notify(); }
        cx.timer.after(30, () => { if (!this.boxFocused && !this.picker.modelFocused && !this.handle.is_focused()) this.handle.focus(); });
      })
      .on_key_down((e, cx) => {
        if (this.escAsked) { this.unask(); cx.notify(); }
        if (e.key === "enter" && !e.is_held && (e.modifiers?.platform || e.modifiers?.control)) { this.start(cx); cx.stop_propagation(); }
      })
      .child(h_flex().gap(10).items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("Start a spec"))
        .child(closeX(t, "ss-close", (cx) => this.guardedClose(cx, "x"))))
      .child(div().mt(12).h(76).flex_none().child(box(t, Textarea.new(this.textIn).size_full().p(8).text_size(12.5))))
      .child(div().pt(10).flex_none().text_size(12).text_color(t.muted).child(startSpecNote({ where: this.where ?? (st?.keep === "out" ? "out" : ""), wsName })))
      .child(h_flex().id("ss-details").mt(12).flex_none().h(26).gap(6).items_center().cursor_pointer()
        .on_click((_e, cx) => { this.details = !this.details; this.picker.close(cx); this.docsOpen = false; cx.notify(); })
        .child(svg(`mods/workspace-chrome/chevron-${this.details ? "down" : "right"}.svg`).size(13).text_color(t.muted))
        .child(div().text_size(12.5).font_medium().child("Details"))
        .when(!this.details, (el) => el.child(div().text_size(11.5).text_color(t.dim).truncate()
          .child([out ? OUT_LABEL : this.where, out ? "no branch" : typed, this.docs.length ? `${this.docs.length} document${this.docs.length === 1 ? "" : "s"}` : "", this.picker.summary()].filter(Boolean).join(" · ")))))
      .when(this.details, (el) => el
        .child(row("ss-where", "Where", st ? whereValue : div().text_size(12).text_color(t.dim).child("Reading the workspace…")))
        .child(row("ss-branch", "Branch", branchValue))
        .child(row("ss-docs", "Documents", docsValue))
        .child(row("ss-agent", "Agent", agentValue)))
      .child(div().flex_1())
      .when(Boolean(this.error || this.escAsked), (el) => el.child(div().pt(8).text_size(11.5).text_color(this.escAsked ? t.working : t.blocked).child(this.escAsked ? ASK_AGAIN[this.escAsked] : this.error)))
      .child(h_flex().pt(14).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(`${mac ? "⌘" : "Ctrl+"}↵ starts it`))
        .child(button(t, "ss-cancel", "Cancel", false, !this.busy, (cx) => this.guardedClose(cx, "x")))
        .child(button(t, "ss-start", busyLabel, true, !this.busy && Boolean(st && this.where), (cx) => this.start(cx), labels)));
  }
}

// --- Ask for changes ---

class AskDialog {
  constructor(p, cx) {
    this.p = p;
    this.differs = p.dialog === "hand-differs";
    this.isSpec = p.dialog === "ask-spec" || this.differs;
    this.d = (this.isSpec ? p.spec : p.decision) ?? {};
    this.c = p.criterion ?? {};
    this.to = agentName(this.d.proposed_by) || "the agent";
    this.handle = cx.focus_handle();
    this.textIn = TextareaState.new({ rows: 3, placeholder: this.differs ? "What did you see? One sentence is enough." : `What should ${this.to} change? One sentence is enough.` });
    this.busy = false;
    this.error = null;
    this.escAsked = false;
    this.textIn.on("change", (_e, cx) => { this.escAsked = false; this.error = null; cx.notify(); });
    this.textIn.on("submit", (e, cx) => { if (!e?.secondary) return; dropEnterBreak(this.textIn); this.send(cx); });
    this.handle.focus();
    this.textIn.focus();
    cx.timer.after(400, () => this.textIn.focus());
  }

  guardedClose(cx, via) {
    if (this.busy) return;
    if (this.textIn.value().trim() && !this.escAsked) { this.escAsked = via; cx.notify(); return; }
    closeOverlay(this.p.overlay);
  }

  send(cx) {
    if (this.busy) return;
    const said = this.textIn.value().trim();
    this.escAsked = false;
    if (!said) { this.error = this.differs ? "Say what you saw first." : `Say what ${this.to} should change first.`; cx.notify(); return; }
    this.busy = true; this.error = null;
    cx.notify();
    const ws = this.p.workspace;
    cx.spawn(async (cx) => {
      try {
        // It doesn't's answer names the slice card it went to (sent: { card, moved, told }); the view
        // reads it off workspaces.specs.changed for its "Sent to ACM-23" line.
        let sent = null;
        if (this.differs) sent = (await spec([...handArgs("differs", this.d, this.c.n, said), "--workspace", ws]))?.sent ?? null;
        else await spec([...(this.isSpec ? ["spec"] : []), "ask", this.d.id, "--said", said, ...(this.isSpec ? ["--me"] : []), ...(this.d.file ? ["--at", this.d.file] : []), "--workspace", ws]);
        setShared("workspaces.specs.changed", { workspace: ws, at: Date.now(), ...(sent ? { sent: { ...sent, spec: this.d.id, criterion: this.c.n ?? null } } : {}) });
        this.busy = false;
        closeOverlay(this.p.overlay);
      } catch (e) {
        // herdr-ws-spec spec ask's "nobody": no agent shaped it that Herdr knows of.
        this.error = message(e) === "nobody" ? `Nobody to tell: Herdr doesn't know which agent shaped ${this.d.id ?? "it"}. Open the file and change it, or start an agent on it.` : message(e);
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }

  render(cx) {
    const t = theme(), mac = window()?.platform === "macos";
    const main = this.differs ? "Mark as Differs" : `Send to ${this.to}`;
    const busyWord = this.differs ? "Marking…" : "Sending…";
    const onClose = (_e, cx) => { cx.stop_propagation(); this.guardedClose(cx, "esc"); };
    return v_flex().id("ask-dialog").track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_action("overlay.close", onClose).on_action("tab.close", onClose).on_action("pane.close", onClose)
      .on_mouse_down("left", (_e, cx) => { if (this.escAsked) { this.escAsked = false; cx.notify(); } })
      .on_key_down((e, cx) => {
        if (this.escAsked) { this.escAsked = false; cx.notify(); }
        if (e.key === "enter" && !e.is_held && (e.modifiers?.platform || e.modifiers?.control)) { this.send(cx); cx.stop_propagation(); }
      })
      .child(h_flex().gap(10).items_center()
        .child(div().flex_1().text_size(15).font_semibold().child(this.differs ? `Criterion ${this.c.n ?? ""} isn't met` : `Ask ${this.to} for changes`))
        .child(closeX(t, "ask-close", (cx) => this.guardedClose(cx, "x"))))
      .child(h_flex().pt(8).gap(6).flex_none().text_size(12.5)
        .child(div().flex_none().font_family(MONO).child(this.d.id ?? ""))
        .child(div().min_w(0).truncate().child(this.differs ? String(this.c.text ?? "") : `${this.d.title ?? ""} ${this.d.status === "accepted" ? "stays Accepted until it's proposed again" : "stays Proposed"}.`)))
      .child(div().mt(10).h(76).flex_none().child(box(t, Textarea.new(this.textIn).size_full().p(8).text_size(12.5))))
      .child(div().pt(10).flex_none().text_size(12).text_color(t.muted).child(this.differs
        ? handDiffersNote({ n: this.c.n, card: this.c.card ?? null, status: this.c.cardStatus ?? null, backTo: this.c.backTo, tells: this.c.tells, parent: this.c.parent ?? null, agent: this.c.agent ?? null, inSlice: this.c.inSlice !== false })
        : askDelivery({ to: this.to, card: this.d.card ?? null, kind: this.isSpec ? "spec" : "decision" })))
      .child(div().flex_1())
      .when(Boolean(this.error || this.escAsked), (el) => el.child(div().pt(8).text_size(11.5).text_color(this.escAsked ? t.working : t.blocked).child(this.escAsked ? ASK_AGAIN[this.escAsked] : this.error)))
      .child(h_flex().pt(14).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(`${mac ? "⌘" : "Ctrl+"}↵ ${this.differs ? "marks it" : "sends"}`))
        .child(button(t, "ask-cancel", "Cancel", false, !this.busy, (cx) => this.guardedClose(cx, "x")))
        .child(button(t, "ask-send", this.busy ? busyWord : main, true, !this.busy, (cx) => this.send(cx), [main, busyWord])));
  }
}

// --- Withdraw… ---

// An accepted spec off the table: what goes with it, read from herdr-ws-spec spec withdraw --plan, a row per decision it
// brought. The ones nothing else rests on have Keep | Take out (starting on Take out); the others say why they stay.
// The agents building it are named, with their helpers and the other cards they are on, and the button says it closes
// them. Withdraw spec sends every row and every agent as it was shown, so one that changed meanwhile is never taken out,
// or closed, unseen: the command refuses, and the dialog shows what is there now.
class WithdrawDialog {
  constructor(p, cx) {
    this.p = p;
    this.d = p.spec ?? {};
    this.handle = cx.focus_handle();
    this.plan = null;    // the command's plan
    this.picks = {};     // decision id -> "keep" | "out", where the person pressed
    this.trash = false;  // its card to the Trash too
    this.busy = false;
    this.error = null;
    this.done = null;    // withdrawn, with something left to say: its lines
    // In a small window the rows scroll: a line says so while some are out of sight. Where they end is known only after a
    // layout, and changes with the window, so it's looked at again now and then.
    this.scroll = ScrollHandle.new();
    this.more = false;
    cx.timer.every(200, (cx) => { const more = this.below(); if (more !== this.more) { this.more = more; cx.notify(); } });
    this.handle.focus();
    this.read(cx);
  }
  args(...more) { return ["spec", "withdraw", this.d.id, ...more, ...(this.d.file ? ["--at", this.d.file] : []), "--workspace", this.p.workspace]; }
  read(cx) {
    cx.spawn(async (cx) => {
      try { this.plan = await spec(this.args("--plan")); } catch (e) { this.plan = null; this.error = this.error ?? message(e); }
      cx.notify();
    });
  }
  below() { return this.scroll.offset().y + this.scroll.viewport_size().height < this.scroll.content_size().height - 1; }
  pick(r) { return r.can === "free" ? this.picks[r.id] ?? r.choice : "stays"; }
  ready() { return Boolean(this.plan) && !this.plan.stop && !this.busy && !this.done; }
  close() { if (!this.busy) closeOverlay(this.p.overlay); }
  // ⌘Enter withdraws, but never closes an agent: that takes the press on the button that says so.
  keyGo(cx) { if (!this.plan?.builders.length) this.go(cx); }
  go(cx) {
    if (!this.ready()) return;
    this.busy = true; this.error = null;
    cx.notify();
    const card = this.plan.card, picks = [...this.plan.decisions.flatMap((r) => ["--decision", `${r.id}=${this.pick(r)}`]),
      ...this.plan.builders.flatMap((b) => ["--close", b.terminal]), ...(this.trash && card ? ["--trash-card", card.id] : [])];
    cx.spawn(async (cx) => {
      let r = null;
      try { r = await spec(this.args("--me", "--as-shown", ...picks)); } catch (e) { this.error = message(e); }
      // It's withdrawn. One agent starts for the decisions whose code has to be read; without it they stay in force, and
      // the spec's page offers Check again.
      let unread = null;
      if (r?.checks?.length) {
        setShared("workspaces.specs.changed", { workspace: this.p.workspace, at: Date.now(), withdrawn: this.d.id });
        this.busy = "check"; cx.notify();
        try { await startCheck({ workspace: this.p.workspace, spec: this.d.id }); }
        catch (e) { unread = `No agent could be started to read the code: ${message(e).replace(/[.\s]+$/, "")}. ${r.checks.length === 1 ? `“${r.checks[0].title}” stays` : `${r.checks.length} decisions stay`} in force; the spec's page offers Check again.`; }
      }
      this.busy = false;
      if (r) {
        setShared("workspaces.specs.changed", { workspace: this.p.workspace, at: Date.now(), withdrawn: this.d.id });
        const left = [...[...(r.changed ?? []), ...(r.failed ?? [])].map((x) => x.message), ...(r.card?.problem ? [r.card.problem] : []), ...(unread ? [unread] : [])];
        // Where the card's file went, said as the board says it for Delete.
        if (r.card?.message) notify({ title: `${this.d.title} is withdrawn`, body: r.card.message, level: "success" });
        if (!left.length) { closeOverlay(this.p.overlay); return; }
        this.done = left;
      } else this.read(cx); // refused: what it would do now
      cx.notify();
    });
  }
  row(t, r) {
    const pick = this.pick(r);
    const half = (which, text) => div().id(`withdraw-${which}-${r.id}`).h(26).px(10).flex().items_center().text_size(12.5).when(!this.busy, (el) => el.cursor_pointer())
      .when(which === "out", (el) => el.border_l(1).border_color(t.input))
      .when(pick === which, (el) => el.bg(t.selected).text_color(t.foreground).font_medium()).when(pick !== which, (el) => el.text_color(t.muted).hover((s) => s.text_color(t.foreground)))
      .on_click((_e, cx) => { if (this.busy) return; this.picks[r.id] = which; cx.notify(); }).child(text);
    return h_flex().id(`withdraw-row-${r.id}`).flex_none().py(10).gap(16).items_center().border_b(1).border_color(t.border)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().font_medium().child(r.title))
        .child(div().id(`withdraw-why-${r.id}`).text_size(12).line_height("17px").text_color(t.muted).when(r.whyAll !== r.why, (el) => el.tooltip(r.whyAll))
          .child(pick === "out" && r.again ? `${r.why}. ${r.again.words}` : r.why)))
      .child(r.can === "free"
        ? h_flex().flex_none().rounded(7).border_1().border_color(t.input).overflow_hidden().child(half("keep", "Keep")).child(half("out", "Take out"))
        : div().flex_none().text_size(12).text_color(t.muted).child(r.can === "check" ? "An agent checks" : "Stays"));
  }
  // "claude t12 is building this now. Withdrawing closes it and its 2 helpers. It's also working on ACM-31 Order emails.",
  // wrapped at its words, who and what in the foreground.
  builderRow(t, b) {
    const helpers = b.helpers === 1 ? " and its helper" : b.helpers ? ` and its ${b.helpers} helpers` : "";
    const on = b.cards.map((k) => `${[k.id, k.title].filter(Boolean).join(" ")}${k.workspace ? ` in ${k.workspace}` : ""}`);
    const also = on.length > 3 ? [...on.slice(0, 2), `${on.length - 2} more cards`] : on;
    const said = [[`${b.name} ${b.terminal} is building this now.`, true], [`Withdrawing closes it${helpers}.`, false],
      ...(also.length ? [["It's also working on", false], ...also.flatMap((x, i) => [...(i && i === also.length - 1 ? [["and", false]] : []), [`${x}${i === also.length - 1 ? "." : i === also.length - 2 ? "" : ","}`, true]])] : [])];
    const words = said.flatMap(([text, bold]) => text.split(" ").map((w) => div().when(bold, (el) => el.font_semibold().text_color(t.foreground)).child(w)));
    return h_flex().id(`withdraw-builder-${b.terminal}`).flex_none().pt(12).gap(9).items_start().when(on.length > 3, (el) => el.tooltip(on.join(", ")))
      .child(div().size(7).mt(6).flex_none().rounded_full().bg(t.working))
      .child(h_flex().flex_1().min_w(0).flex_wrap().gap_x(3.5).gap_y(1).text_size(12.5).text_color(t.muted).children(words));
  }
  trashRow(t, card) {
    const on = this.trash;
    return h_flex().id("withdraw-trash").flex_none().pt(14).gap(10).items_start().when(!this.busy, (el) => el.cursor_pointer())
      .on_click((_e, cx) => { if (this.busy) return; this.trash = !this.trash; cx.notify(); })
      .child(h_flex().size(15).mt(1).flex_none().rounded(4).border_1().items_center().justify_center().border_color(on ? t.accent : t.input)
        .when(on, (el) => el.bg(t.accent).text_color(t.accent_foreground).child(svg("mods/workspace-chrome/check.svg").size(11))))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(12.5).child(`Move its card ${card.id} to the Trash too`))
        .child(div().text_size(12).line_height("17px").text_color(t.muted).child(on ? "Its notes go with it." : "Otherwise it stays on the board with a note, and can't be built from.")));
  }
  render(_cx) {
    const t = theme(), done = this.done, rows = this.plan?.decisions ?? [], builders = this.plan?.builders ?? [], card = this.plan?.card ?? null;
    const starting = this.busy === "check";
    const goes = !builders.length ? "Withdraw spec" : builders.length === 1 ? `Close ${builders[0].terminal} and withdraw` : `Close ${builders.length} agents and withdraw`;
    const going = builders.length ? "Closing and withdrawing…" : "Withdrawing…";
    const kept = this.plan?.kept ? ` Its code${/ and pull request/.test(this.plan.kept) ? "," : " and"} ${this.plan.kept} stay.` : this.plan?.started ? " Its code stays." : "";
    const said = this.error ?? this.plan?.stop?.message ?? null;
    const onClose = (_e, cx) => { cx.stop_propagation(); this.close(); };
    return v_flex().id("withdraw-dialog").track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_action("overlay.close", onClose).on_action("tab.close", onClose).on_action("pane.close", onClose)
      .on_key_down((e, cx) => { if (e.key === "enter" && !e.is_held && (e.modifiers?.platform || e.modifiers?.control)) { this.keyGo(cx); cx.stop_propagation(); } })
      .child(div().flex_none().text_size(15).font_semibold().child(done ? `${this.d.title} is withdrawn` : `Withdraw ${this.d.title}?`))
      .child(div().flex_none().pt(4).text_size(12.5).line_height("18px").text_color(t.muted).child(`Agents can't build it any more.${kept} You can put it back.`))
      .child(v_flex().id("withdraw-body").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .when(Boolean(done), (el) => el.pt(14).gap(8).children((done ?? []).map((x) => div().flex_none().text_size(12.5).line_height("18px").child(x))))
        .when(!done && !this.plan && !this.error, (el) => el.child(div().flex_none().h(Math.max(34, Number(this.p.room) || 0)).pt(16).text_size(12).text_color(t.dim).child("Reading…")))
        .when(!done && builders.length > 0, (el) => el.children(builders.map((b) => this.builderRow(t, b))))
        .when(!done && rows.length > 0, (el) => el
          .child(div().flex_none().pt(16).pb(7).text_size(12).text_color(t.dim).border_b(1).border_color(t.border).child("Decisions it brought"))
          .children(rows.map((r) => this.row(t, r)))))
      .when(this.more, (el) => el.child(div().flex_none().pt(6).border_t(1).border_color(t.border).text_size(12).text_color(t.dim).child("More below")))
      // Below the part that scrolls, so it's always in sight.
      .when(!done && Boolean(card), (el) => el.child(this.trashRow(t, card)))
      .when(Boolean(said) && !done, (el) => el.child(div().flex_none().pt(10).text_size(12).line_height("17px").text_color(this.error ? t.blocked : t.working).child(said)))
      .child(h_flex().flex_none().pt(14).gap(8).items_center().justify_end()
        .when(!done, (el) => el.child(button(t, "withdraw-cancel", "Cancel", false, !this.busy, () => this.close()))
          .child(button(t, "withdraw-go", starting ? "Starting the agent…" : this.busy ? going : goes, true, this.ready(), (cx) => this.go(cx), [goes, going, ...(rows.some((r) => r.can === "check") ? ["Starting the agent…"] : [])])))
        .when(Boolean(done), (el) => el.child(button(t, "withdraw-close", "Close", true, true, () => this.close()))));
  }
}

// A declined spec's folder to the Trash (herdr-ws-spec spec delete), in one confirmation. A decision its withdrawal still
// waited with is named: it stays in force, and nobody is asked about it again. What couldn't be cleared is said before it closes.
class DeleteDialog {
  constructor(p, cx) {
    this.p = p;
    this.d = p.spec ?? {};
    this.handle = cx.focus_handle();
    this.busy = false;
    this.error = null;
    this.done = null; // deleted, with something left to say: its lines
    this.handle.focus();
  }
  close() { if (!this.busy) closeOverlay(this.p.overlay); }
  go(cx) {
    if (this.busy || this.done) return;
    this.busy = true; this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let r = null;
      try { r = await spec(["spec", "delete", this.d.id, "--me", ...(this.d.file ? ["--at", this.d.file] : []), "--workspace", this.p.workspace]); } catch (e) { this.error = message(e); }
      this.busy = false;
      if (r) {
        setShared("workspaces.specs.changed", { workspace: this.p.workspace, at: Date.now(), deleted: this.d.id });
        if (!r.problems?.length) { notify({ title: "Spec deleted", body: r.message, level: "success" }); closeOverlay(this.p.overlay); return; }
        this.done = [r.message, ...r.problems];
      }
      cx.notify();
    });
  }
  render(_cx) {
    const t = theme(), done = this.done, waits = deleteWords(this.d);
    // An agent that still reads is closed with it: that takes a press on the button, not ⌘Enter.
    const reads = closesReader(this.d);
    const onClose = (_e, cx) => { cx.stop_propagation(); this.close(); };
    const line = (x) => div().flex_none().pt(6).text_size(12.5).line_height("18px").text_color(t.muted).child(x);
    return v_flex().id("delete-dialog").track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_action("overlay.close", onClose).on_action("tab.close", onClose).on_action("pane.close", onClose)
      .on_key_down((e, cx) => { if (e.key === "enter" && !e.is_held && (e.modifiers?.platform || e.modifiers?.control)) { if (!reads) this.go(cx); cx.stop_propagation(); } })
      .child(div().flex_none().text_size(15).font_semibold().child(done ? `${this.d.title} is deleted` : `Delete ${this.d.title}?`))
      .child(v_flex().id("delete-body").flex_1().min_h(0).overflow_y_scrollbar()
        .when(Boolean(done), (el) => el.children((done ?? []).map(line)))
        .when(!done, (el) => el.child(line("The spec moves to the Trash. To get it back, take it out of there. Decisions still in force stay.")))
        .when(!done && Boolean(waits), (el) => el.child(line(waits).text_color(t.foreground)))
        .when(!done && Boolean(this.error), (el) => el.child(line(this.error).text_color(t.blocked))))
      .child(h_flex().flex_none().pt(14).gap(8).items_center().justify_end()
        .when(!done, (el) => el.child(button(t, "delete-cancel", "Cancel", false, !this.busy, () => this.close()))
          .child(button(t, "delete-go", this.busy ? "Moving to Trash…" : "Move to Trash", true, !this.busy, (cx) => this.go(cx), ["Move to Trash", "Moving to Trash…"])))
        .when(Boolean(done), (el) => el.child(button(t, "delete-close", "Close", true, true, () => this.close()))));
  }
}

// --- The picker alone (a popup beside the starting steps' buttons) ---

class PickerPopup {
  constructor(p, cx) {
    this.p = p;
    this.handle = cx.focus_handle();
    this.picker = new AgentPicker(p.workspace, cx, { onClose: () => this.handle.focus() });
    this.picker.open = true;
    this.handle.focus();
  }
  render(_cx) {
    const t = theme();
    const onClose = (_e, cx) => { cx.stop_propagation(); closeOverlay(this.p.overlay); };
    return v_flex().id("pick-popup").track_focus(this.handle).size_full().min_h(0).bg(t.popover)
      .on_action("overlay.close", onClose)
      .child(this.picker.panel(t, "pp", false));
  }
}

const KINDS = { record: RecordDialog, replace: RecordDialog, ask: AskDialog, picker: PickerPopup, "start-spec": StartSpecDialog, "ask-spec": AskDialog, "hand-differs": AskDialog, withdraw: WithdrawDialog, delete: DeleteDialog };

// From the view's init: makes the dialog its props ask for.
export function initDialog(view, p, cx) {
  const Kind = KINDS[p?.dialog];
  view.dlg = Kind ? new Kind(p, cx) : null;
}

// From the view's render.
export function renderDialog(view, p, cx) {
  if (!view.dlg) {
    const t = theme();
    return v_flex().size_full().p(18).bg(t.popover).text_size(12.5).text_color(t.dim)
      .child(KINDS[p?.dialog] ? "Opening…" : `There's no ${String(p?.dialog ?? "")} dialog.`);
  }
  return view.dlg.render(cx);
}
