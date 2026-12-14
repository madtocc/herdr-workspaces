// runon.js: the Run on picker of a build: the agent a preset runs on instead of its own, and the model and effort of
// a preset or a raw agent. The board's start dialog draws it beside who builds (trigger and popup), Specs' gear its chips
// in the Builds cards together picker (sections). Same trigger, popup, chips and model
// box as Specs' Agent picker (ws-specs dialogs.js AgentPicker); the rules are buildfacts.js (buildOwn, nextRun) and
// runonfacts.js. It keeps no pick of its own: show() hands it what to draw, a press calls onPick(run, cx). The same file
// is in mods/ws-board and mods/ws-specs, because mods can't import across folders (scripts/copies.txt).

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, Popup } from "gpui-base";
import { readTextFile, writeTextFile, home, knownAgents, checking } from "herdr";
import { exec } from "./posix.js";
import * as K from "./knobs.js";
import { defaultModelLabel, defaultEffortLabel, effectiveWords } from "./pickfacts.js";
import { RUN_AGENTS, RUN_NAMES, NO_RUN, hasRun, agentKey, okRunModel, runWords } from "./runonfacts.js";
import { asPick, effectiveRun, nextRun } from "./buildfacts.js";

const MODEL_CHIPS = 8; // a longer list shows what matches the model box
const io = { exec, readTextFile, writeTextFile, home };

export class RunOn {
  // onPick(run, cx): a press changed the run. onClose(): it closed while its model box had the keyboard. onStart(cx):
  // ⌘/Ctrl+Enter in the model box, where the host has something to start.
  constructor(cx, { onPick, onClose = null, onStart = null } = {}) {
    this.onPick = onPick;
    this.onClose = onClose;
    this.onStart = onStart;
    this.kind = "preset";
    this.name = "";
    this.own = { agent: null, model: null, effort: null };
    this.run = { ...NO_RUN };
    this.open = false;
    this.shut = 0; // when a press outside closed it: the trigger's click right after doesn't open it again
    this.error = null;
    this.installed = null; // the installed ones of RUN_AGENTS; null: not known yet
    this.listed = {};
    this.looked = new Set();
    this.codexModels = [];
    this.modelFocused = false;
    this.modelIn = InputState.new({ placeholder: "Other model…" });
    this.modelIn.on("focus", (_e, cx) => { this.modelFocused = true; cx.notify(); });
    this.modelIn.on("blur", (_e, cx) => { this.modelFocused = false; cx.notify(); });
    this.modelIn.on("change", (_e, cx) => { this.error = null; cx.notify(); });
    // ⌘/Ctrl+Enter takes a typed model as Enter does, then starts; a typed model that's refused doesn't.
    this.modelIn.on("submit", (e, cx) => { if (this.typedModel(cx) && e?.secondary) this.onStart?.(cx); });
    if (checking()) return;
    cx.timer.after(1, (cx) => cx.spawn(async (cx) => {
      const all = await knownAgents().catch(() => null);
      if (Array.isArray(all) && all.length) this.installed = all.filter((a) => a?.installed && Array.isArray(a.run)).map((a) => agentKey(a.key)).filter((k) => RUN_AGENTS.includes(k));
      this.codexModels = K.configModels(await readTextFile(`${home()}/.codex/config.toml`).catch(() => null));
      for (const cli of K.listable()) this.listed[cli] ??= (await K.keptModels(io, cli).catch(() => null))?.models ?? [];
      cx.notify();
    }));
  }

  // What it draws: kind "preset" or "agent", the pick's label, its own agent, model and effort (buildfacts.js buildOwn)
  // and the run picked over them.
  show({ kind, name, own, run }) {
    this.kind = kind;
    this.name = name;
    this.own = own;
    this.run = run ?? { ...NO_RUN };
  }
  // Nothing to offer: a raw agent knobs.js has no flags for (Cursor).
  offers() { return this.kind === "preset" || Boolean(K.KNOBS[this.own?.agent]); }
  shown() { return effectiveRun(this.run, this.own); }

  toggle(cx) {
    if (this.open) { this.close(cx); return; }
    this.open = true;
    this.error = null;
    this.lookModels(this.shown().agent, cx);
    cx.notify();
  }
  // Every way it closes: the trigger again, a press outside, the dialog's Esc.
  close(cx) {
    if (!this.open) return;
    this.open = false;
    this.leaveBox();
    cx?.notify();
  }
  // The model box emptied; the keyboard back where it came from, while the box still has it.
  leaveBox() {
    this.error = null;
    this.modelIn.set_value("");
    if (this.modelFocused) { this.modelFocused = false; this.onClose?.(); }
  }

  lookModels(cli, cx) {
    if (!cli || !K.KNOBS[cli]?.list || this.looked.has(cli)) return;
    this.looked.add(cli);
    cx.spawn(async (cx) => { this.listed[cli] = await K.listModels(io, cli).catch(() => this.listed[cli] ?? []); cx.notify(); });
  }
  modelsFor(cli, current) {
    const k = K.KNOBS[cli];
    if (!k) return [];
    const { ownModel } = this.shown();
    // The pick's own model is the Default chip, not a chip of its own.
    return [...new Set([...k.models, ...(cli === "codex" ? this.codexModels : []), ...(this.listed[cli] ?? []), ...(current ? [current] : [])])]
      .filter((m) => m !== ownModel || m === current);
  }

  choose(change, cx) {
    this.error = null;
    const run = nextRun(this.run, this.own, change, this.kind);
    if ("on" in change) { this.modelIn.set_value(""); this.lookModels(change.on, cx); }
    // Taken at once, so a second press before the next draw builds on this one; a host that refuses it answers false.
    if (this.onPick(run, cx) !== false) this.run = run;
    cx.notify();
  }
  typedPick() {
    const typed = this.modelIn.value().trim(), cli = this.shown().agent;
    if (!typed || !cli) return null;
    const models = this.modelsFor(cli, this.run.model), low = typed.toLowerCase();
    return models.find((m) => m === typed) ?? models.find((m) => m.toLowerCase().includes(low)) ?? typed;
  }
  // What's typed, picked (nothing typed: nothing changes). false: it isn't a model name, and the error says so.
  typedModel(cx) {
    const pick = this.typedPick();
    if (!pick) return true;
    if (!okRunModel(pick)) { this.error = `“${pick.slice(0, 40)}” isn't a model name: letters, digits and . _ : / @ + - only.`; cx.notify(); return false; }
    this.choose({ model: pick }, cx);
    this.modelIn.set_value("");
    return true;
  }

  // The trigger's words: "Antigravity · gemini-4-neon · high", "Default" while nothing is picked.
  summary() { return hasRun(this.run) ? (this.kind === "preset" ? effectiveWords(asPick(this.run), this.own) : runWords(this.run)) : "Default"; }
  // Beside the trigger: what Default is, while it's picked and while something else is.
  ownWords() {
    const own = this.kind === "preset" ? (this.own?.agent ? effectiveWords(null, this.own) : "the preset's own agent")
      : [this.own?.model, this.own?.effort].filter(Boolean).join(" · ") || `${this.name}'s own model${K.KNOBS[this.own?.agent]?.effort ? " and effort" : ""}`;
    return hasRun(this.run) ? `instead of ${own}` : own;
  }

  trigger(t, idp) {
    return h_flex().id(`${idp}-trigger`).h(28).px(10).gap(6).flex_none().max_w(330).items_center().rounded(7).border_1()
      .border_color(this.open ? t.accent : t.input).bg(t.raised).text_size(12).text_color(t.foreground)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .when(!this.open, (el) => el.tooltip(this.kind === "preset" ? "Which agent the preset runs on, with which model and effort" : "Which model and effort it runs with"))
      .on_mouse_down("left", () => { const d = Date.now() - this.shut; this.skip = this.shut > 0 && d >= 0 && d < 300; })
      .on_click((_e, cx) => { if (this.skip) { this.skip = false; return; } this.toggle(cx); })
      .child(div().min_w(0).truncate().child(this.summary()))
      .child(svg("mods/workspace-chrome/chevron-down.svg").size(12).flex_none().text_color(t.muted));
  }
  // The trigger with its chips in a Popup under it.
  popup(t, idp) {
    return Popup.new(`${idp}-popup`, this.trigger(t, idp)).anchor("top_left")
      .when(this.open, (el) => el.content(v_flex().id(`${idp}-panel`).p(12).pt(4).text_size(12.5).text_color(t.foreground)
        .w(360).mt(4).rounded(8).shadow_md().border_1().border_color(t.border).bg(t.popover)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_mouse_down_out((_e, cx) => { this.close(cx); this.shut = Date.now(); })
        .on_scroll_wheel((_e, cx) => cx.stop_propagation())
        .children(this.sections(t, idp))
        .child(div().h(1).flex_none().mt(12).mb(8).bg(t.border))
        .child(div().text_size(11.5).text_color(t.dim).child("Remembered with who builds once it starts."))));
  }

  // Agent (a preset's), Model and Effort, as chips; the model box takes any name. agentLabel: the first one's heading,
  // for a picker that has an Agent of its own.
  sections(t, idp, agentLabel = "Agent") {
    const section = (text) => div().flex_none().pt(10).pb(5).text_size(11.5).text_color(t.dim).child(text);
    const row = () => h_flex().flex_none().gap(6).flex_wrap().items_center();
    const chip = (id, label, on, action) => div().id(`${idp}-${id}`).h(26).px(10).flex_none().flex().items_center().rounded(13).border_1()
      .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(12)
      .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => action(cx)).child(label);
    const e = this.shown(), pick = asPick(this.run), out = [];
    if (this.kind === "preset") {
      const agents = RUN_AGENTS.filter((k) => !this.installed || this.installed.includes(k) || k === e.agent);
      // An own agent that isn't one of these (OpenCode) has no chip to go back to it by: Default, first.
      const back = this.own?.agent ? [] : [chip("agent-default", "Default", !this.run.on, (cx) => this.choose({ on: null }, cx))];
      out.push(section(agentLabel), row().children([...back, ...agents.map((k) => chip(`agent-${k}`, RUN_NAMES[k], e.agent === k, (cx) => this.choose({ on: k }, cx)))]));
    }
    if (e.agent) {
      const models = this.modelsFor(e.agent, this.run.model), typed = this.modelIn.value().trim();
      const { shown, more } = K.shownModels(models, typed, this.run.model, MODEL_CHIPS);
      out.push(section("Model"), row()
        .child(chip("model-default", defaultModelLabel(pick, this.own), !this.run.model, (cx) => this.choose({ model: null }, cx)))
        .children(shown.map((m) => chip(`model-${m}`, m, this.run.model === m, (cx) => { this.modelIn.set_value(""); this.choose({ model: m }, cx); })))
        .child(div().w(models.length > MODEL_CHIPS ? 200 : 130).child(Input.new(this.modelIn).h(26).px(8).rounded(13).border_1()
          .border_color(this.modelFocused ? t.accent : t.input).bg(t.background).text_size(11.5).text_color(t.foreground))));
      if (more > 0 || typed) out.push(div().pt(5).text_size(11).text_color(t.dim).truncate()
        .child(typed ? `Enter picks “${this.typedPick() ?? typed}”${more ? `; ${more} more match` : ""}` : `${more} more from ${RUN_NAMES[e.agent] ?? this.name}: type part of a name`));
      const levels = K.KNOBS[e.agent]?.effort?.levels ?? [];
      if (levels.length) out.push(section("Effort"), row()
        .child(chip("effort-default", defaultEffortLabel(pick, this.own), !this.run.effort, (cx) => this.choose({ effort: null }, cx)))
        .children(levels.map((l) => chip(`effort-${l}`, l, this.run.effort === l, (cx) => this.choose({ effort: l }, cx)))));
    }
    if (this.error) out.push(div().pt(8).text_size(11.5).text_color(t.blocked).child(this.error));
    return out;
  }
}
