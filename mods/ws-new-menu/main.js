// ws-new-menu: Herdr's `new-menu` (0.1.14), opened by ws-tabs' +. Changes:
// - After the installed agents, an "Agent presets" list: the shown workspace's agent
//   presets (its own, then the ones for every workspace), from ws-switcher's
//   shared "workspaces.presets". Each opens ws-presets' Start dialog.
// - The number keys go on through the presets after the agents.
// - Presets are left out for a space on another machine: the launcher is local.
// - Up to 721 px tall instead of 491; ws-tabs lets it take 85% of the window.
// - Only installed agents, less the ones hidden from this menu (~/.herdr/agent-menu.json,
//   mirrored in shared "new-menu.hidden"; hidefacts.js). A right-click on an agent's
//   row offers "Start and skip permissions" (the agent's own flag for not asking, skipfacts.js; not
//   on an agent without one) and "Hide from this menu"; "Choose agents…" at the foot of the list opens
//   Settings on its Agents section directly (ws-settings, through shared "workspaces.settings.section"),
//   so it works even while the sidebar is hidden. Number keys follow what's shown.
// The views (History, Notes, Board, …) open from the tab bar's Views menu (ws-tabs), not here.
// - props.agentsOnly (the Agents panel's +, ws-agents): only the agents and the presets,
//   under "Start an agent in <space>"; no Terminal, no space or worktree rows. With props.folder (a Projects
//   row's Start agent…, the empty workspace's Start agent…), "Start an agent in <folder>": the agent starts in that
//   folder, a new tab in the shown space when it's the workspace's own and on this computer, else a new space
//   there (startIn()); a preset's Start dialog gets the folder too (ws-presets props.folder).
// - A preset's Start dialog (ws-presets) opens modal (`modal: true`): a click beside it doesn't close it.
// - Esc with an agent's small menu open closes that menu first: claimed as Herdr's `overlay.close`
//   action (a popup never sees Esc as a key; the old on_key_down branch never ran).
// - "New space in a folder…" under New space (not in Scratch) opens ws-switcher's New space dialog, as a
//   hold on the Spaces + does (askNewSpace(), the same size rule as ws-spaces').
// - New space's tooltip says it starts where the focused terminal is; the menu marks itself open and
//   closed in shared "workspaces.newmenu.open" (not the Agents header's agents-only copy), so the tab
//   bar's + doesn't open it again on the click that just closed it.
// - The New space dialog's size counts the root's folders when the workspace has no "folders" list.
// - A failed check of the installed agents says "Could not check installed agents" (Herdr's line) under
//   the last good list, or in place of the list when there's none.
// - An agent's right-click menu starts it on a model and effort (modelfacts.js, knobs.js): its models
//   first, each with its efforts in a menu beside it (shown after 150 ms on a model, so a slanted move
//   to it passes over the others), a click on an effort starts it, on a model its default effort; a list
//   longer than 12 (Pi, OpenCode) shows the models started from here before. "Other model…" opens this
//   mod again as a dialog (props.pick) with the typeahead model box, the efforts and Start.
// - Long lists (2026-12-22): at most MENU_CEILING agents and presets are drawn (menulistfacts.js, on longlistfacts.js
//   copied from ws-board), then "N more \u00b7 Show 20 more"; the number keys and the menu's height follow the drawn rows.
//   "Other model…" draws at most MODELS_CEILING rows (modellistfacts.js), the highlighted one always, then "N more \u00b7
//   narrow the search" ("type to search" while its box is empty).

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, Popup, InputState, Input, ScrollHandle } from "gpui-base";
import { theme, spaces, panes, knownAgents, run, openOverlay, closeOverlay, props, window, keys, shared, setShared, home, readTextFile, writeTextFile, notify, checking } from "herdr";
import { HIDDEN, hiddenFile, parseHidden, saveHidden, shownAgents, keyTarget } from "./hidefacts.js";
import { skipStart } from "./skipfacts.js";
import { exec } from "./posix.js";
import { moreLine, earlierLine, pressMore, pressEarlier } from "./longlistfacts.js";
import { menuDraw, listPx, LINE } from "./menulistfacts.js";
import { modelsDraw } from "./modellistfacts.js";
import { KNOBS, listable, keptModels, listModels, configModels, typeahead, markSegments } from "./knobs.js";
import { MODELS, modelChoices, startArgv, withRecent } from "./modelfacts.js";

// This menu open ({ overlay, at }) or just closed ({ overlay: null, closedAt }): the tab bar's + reads it.
const OPEN_KEY = "workspaces.newmenu.open";
// The last agents each machine reported, shown at once while knownAgents() checks again.
const KNOWN = "new-menu.agents";

function shortcut(name) {
  const k = keys().find(b => b.section === "global" && b.action === name);
  if (!k?.keys.trim()) return "";
  const mac = window()?.platform === "macos";
  const names = mac ? { ctrl: "⌃", alt: "⌥", shift: "⇧", cmd: "⌘", fn: "fn" } : { ctrl: "Ctrl", alt: "Alt", shift: "Shift", cmd: "Super", fn: "Fn" };
  const alias = { secondary: mac ? "cmd" : "ctrl", super: "cmd", win: "cmd" };
  return k.keys.trim().split(/\s+/).map(stroke => {
    const parts = stroke.split("-");
    let key = parts.pop();
    if (key === "") { key = "-"; parts.pop(); }
    const held = new Set(parts.map(m => alias[m.toLowerCase()] ?? m.toLowerCase()));
    if (/^[A-Z]$/.test(key)) held.add("shift");
    const label = key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1).toLowerCase();
    return [...Object.keys(names).filter(m => held.has(m)).map(m => names[m]), label].join(mac ? "" : "+");
  }).join(" ");
}

// The presets a workspace offers: its own, then the global ones it doesn't override.
function presetsFor(id) {
  const p = shared("workspaces.presets") ?? {};
  const own = (id && p.workspaces?.[id]) || [];
  return [...own, ...(p.global ?? []).filter((g) => !own.some((o) => o.name === g.name))].filter((x) => !x.error);
}

// The program a preset runs, past env settings and the launcher: its icon.
function programOf(command) {
  const w = String(command ?? "").trim().split(/\s+/).map((x) => x.replace(/^['"]|['"]$/g, ""))
    .filter((x) => x && x !== "env" && !/^[A-Za-z_][A-Za-z0-9_]*=/.test(x) && x.split("/").pop() !== "herdr-ws-agent");
  return (w[0] ?? "").split("/").pop();
}

const openStart = (name, workspace, folder = null) =>
  openOverlay({ mod: "ws-presets", kind: "dialog", modal: true, width: 560, height: 430, props: { start: name, workspace, ...(folder ? { folder } : {}) } });
// props.folder (a Projects row's Start agent…, the empty workspace's Start agent…): agents start in that folder, as a
// new tab in the shown space when it's the workspace's and on this computer, else in a new space there.
const localSpace = () => { const s = shared("workspaces.covered") ? null : spaces().find((x) => x.active); return s && !s.machine ? s : null; };
function startIn(folder, name, argv) {
  const s = localSpace();
  if (s) run("tab.new", { name, space: s.id, folder, argv });
  else run("space.new", { folder, tab: name, argv });
}
// ws-switcher's New space dialog for the shown workspace (no workspace: "New space"), as ws-spaces'
// askNewSpace() opens it, at its size: tall enough for the error line and for the folder chips (the
// root and up to five folders, then Choose…) where they wrap, about 7px a letter in 424px.
function askNewSpace(ws) {
  const base = (path) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
  const picks = ws ? [ws.root, ...(ws.folders?.length ? ws.folders : (ws.children ?? []).map((c) => `${ws.root}/${c}`))].filter(Boolean).slice(0, 6) : [];
  const labels = [...picks.map((f) => (f === ws.root ? `${base(f)} (root)` : base(f))), "Choose\u2026"];
  let lines = 1, x = 0;
  for (const l of labels) { const w = 16 + 7 * l.length; if (x && x + w > 424) { lines++; x = 0; } x += w + 6; }
  openOverlay({ mod: "ws-switcher", kind: "dialog", modal: true, width: 460, height: 356 + 30 * (lines - 1), props: { dialog: "new-space", id: ws?.id ?? null } });
}
// The New space row's tooltip: Herdr starts it in the focused terminal's folder (none: no tooltip).
const startsIn = (cwd) => { if (!cwd) return ""; const h = home(); return `In ${h && (cwd === h || cwd.startsWith(h + "/") || cwd.startsWith(h + "\\")) ? `~${cwd.slice(h.length)}` : cwd}, where this terminal is`; };
// Opens Settings on its Agents section directly (works even while the sidebar is hidden).
const openChoose = () => {
  setShared("workspaces.settings.section", { id: "agents", at: Date.now() });
  run("mod.open", { name: "ws-settings" });
};

// The + menu's start dialog for one agent (Other model…): this mod again, as a dialog.
const openPick = (a, space, folder = null) =>
  openOverlay({ mod: "ws-new-menu", kind: "dialog", modal: true, width: 440, height: 470, props: { pick: { key: a.key, name: a.name, run: a.run, space, ...(folder ? { folder } : {}) } } });

export default class NewMenu extends View {
  init(_props, cx) {
    // The models each agent lists (knobs.js): what was kept at once; asked again (when a day
    // old) once its right-click menu or dialog opens (loadModels).
    this.listed = {};
    this.codexModels = [];
    this.asked = new Set();
    const io = { exec, readTextFile, writeTextFile, home };
    for (const program of listable()) cx.spawn(async (cx) => {
      const kept = (await keptModels(io, program).catch(() => null))?.models ?? [];
      if (!this.listed[program]?.length) this.listed[program] = kept;
      cx.notify();
    });
    cx.spawn(async (cx) => { this.codexModels = configModels(await readTextFile(`${home()}/.codex/config.toml`).catch(() => null)); cx.notify(); });
    if (props()?.pick) return this.initPick(cx);
    const machine = spaces().find(s => s.active)?.machine;
    const where = machine ?? "";
    this.agents = shared(KNOWN)?.[where] ?? [];
    this.handle = cx.focus_handle();
    this.handle.focus();
    // The hidden list: the last one known at once, so the first draw already leaves them
    // out; with none known yet, no agents until the file has been read.
    this.hiddenKnown = Array.isArray(shared(HIDDEN));
    this.menuFor = null; // the agent whose right-click menu is open
    this.subFor = null; // the model whose efforts show beside it
    this.overModel = null; // the model row the pointer is on
    this.inSub = false; // the pointer is on the efforts
    // Not the Agents header's agents-only copy: the mark is the tab bar's +'s, and that copy isn't its menu.
    if (!checking() && !props()?.agentsOnly) setShared(OPEN_KEY, { overlay: props()?.overlay ?? null, at: Date.now() });
    cx.spawn(async cx => {
      const text = await readTextFile(hiddenFile(home())).catch(() => null);
      const hidden = parseHidden(text);
      if (JSON.stringify(hidden) !== JSON.stringify(shared(HIDDEN))) setShared(HIDDEN, hidden);
      this.hiddenKnown = true;
      cx.notify();
    });
    cx.spawn(async cx => {
      try {
        this.agents = await knownAgents({ on: machine });
        setShared(KNOWN, { ...shared(KNOWN), [where]: this.agents });
      }
      catch { this.failed = true; }
      cx.notify();
    });
  }
  async close() {
    if (props()?.agentsOnly || props()?.pick) return;
    const o = shared(OPEN_KEY);
    if (!o || o.overlay === (props()?.overlay ?? null)) setShared(OPEN_KEY, { overlay: null, closedAt: Date.now() });
  }
  // Hide from this menu: the row goes at once (shared "new-menu.hidden"), the file follows.
  // A file that can't be written puts the list back as the file has it.
  hide(agent, cx) {
    this.menuFor = null;
    setShared(HIDDEN, [...(shared(HIDDEN) ?? []).filter(k => k !== agent.key), agent.key]);
    cx.notify();
    cx.spawn(async cx => {
      try { setShared(HIDDEN, await saveHidden({ home, readTextFile, writeTextFile }, agent.key, true)); }
      catch (e) {
        notify({ title: `Couldn't hide ${agent.name}`, body: `${hiddenFile(home()).replace(home(), "~")}: ${e?.message ?? e}`, level: "error" });
        setShared(HIDDEN, parseHidden(await readTextFile(hiddenFile(home())).catch(() => null)));
      }
      cx.notify();
    });
  }
  // A program's models asked again (listModels: only when what was kept is a day old), once per open.
  loadModels(program, cx) {
    if (this.asked.has(program) || !KNOBS[program]?.list) return;
    this.asked.add(program);
    const io = { exec, readTextFile, writeTextFile, home };
    cx.spawn(async (cx) => {
      this.listed[program] = await listModels(io, program).catch(() => this.listed[program] ?? []);
      cx.notify();
    });
  }
  // Starts agent `a` (its name, run and space) on a model and effort ("": the agent's default), and
  // puts the model first in its recent ones.
  startOn(a, space, model, effort, folder = null) {
    const program = modelChoices(a.run)?.program;
    if (program && model) setShared(MODELS, withRecent(shared(MODELS), program, model));
    if (folder) startIn(folder, a.name, startArgv(a.run, model, effort));
    else run("tab.new", { name: a.name, space, argv: startArgv(a.run, model, effort) });
  }
  // The pointer on a model row (m) or on another row (null): the efforts beside follow after 150 ms,
  // when it's still there, so a slanted move toward them passes over the rows on the way.
  overRow(m, cx) {
    this.overModel = m;
    cx.timer.after(150, (cx) => {
      if (this.overModel !== m || this.subFor === m || (m === null && this.inSub)) return;
      this.subFor = m;
      cx.notify();
    });
  }
  // An agent's row, with its right-click menu (drawn as ws-agents draws its menu).
  agentRow(a, hint) {
    const t = theme();
    const icon = a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14);
    const folder = props()?.folder ?? null;
    const start = (argv) => folder ? startIn(folder, a.name, argv) : run("tab.new", { name: a.name, space: spaces().find(s => s.active)?.id, argv });
    const skip = skipStart(a.run);
    const item = (id, icon, label, action, tip = "") => h_flex().id(`${id}-${a.key}`).h(31).px(8).gap(9).rounded(7).items_center().text_color(t.foreground)
      .hover(s => s.bg(t.hover))
      .when(Boolean(tip), el => el.tooltip(tip))
      .on_click((_e, cx) => action(cx))
      .child(svg(`mods/ws-new-menu/${icon}.svg`).size(14).flex_none().text_color(t.muted))
      .child(div().flex_1().min_w(0).truncate().child(label));
    const row = this.row(a.key, icon, a.name, () => start(a.run), hint)
      .when(this.menuFor === a.key, el => el.bg(t.selected))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.menuFor = this.menuFor === a.key ? null : a.key;
        this.subFor = null; this.overModel = null; this.inSub = false;
        const p = modelChoices(a.run)?.program;
        if (this.menuFor && p) this.loadModels(p, cx);
        cx.notify();
      });
    const space = spaces().find(s => s.active)?.id;
    const choice = modelChoices(a.run, { listed: this.listed, codexModels: this.codexModels, recent: shared(MODELS) ?? {} });
    const go = (model, effort) => { closeOverlay(props().overlay); this.startOn(a, space, model, effort, folder); };
    // Another row of this menu: the efforts beside close after the same 150 ms.
    const plain = (el) => el.on_hover((on, cx) => { if (on) this.overRow(null, cx); });
    // A model's row: a click starts it on the agent's default effort; its efforts open beside it.
    // They hang from a zero-size point at the row's top-right corner, not from the row: a Popup's
    // surface blocks the pointer over all it spans, its content's margins too, so a margin pushing
    // them across from the row would cover the models under it.
    const modelRow = (m) => h_flex().id(`model-${a.key}-${m}`).relative().h(31).px(8).gap(9).rounded(7).items_center().text_color(t.foreground)
      .hover(s => s.bg(t.hover)).when(this.subFor === m, el => el.bg(t.hover))
      .on_hover((on, cx) => { if (on) this.overRow(m, cx); else if (this.overModel === m) this.overModel = null; })
      .on_click(() => go(m, ""))
      .child(div().flex_1().min_w(0).truncate().child(m))
      .when(choice.levels.length > 0, el => el
        .child(div().flex_none().text_size(15).text_color(t.dim).child("\u203a"))
        .child(Popup.new(`efforts-${a.key}-${m}`, div().size(0)).anchor("top_left").absolute().top_0().right_0().size(0)
          .when(this.subFor === m, el => el.content(v_flex().id(`efforts-menu-${a.key}`).w(150).p(5).ml(4).mt(-5).rounded(8).shadow_md().border_1().border_color(t.border).bg(t.popover).text_size(12.8)
            .on_hover((on) => { this.inSub = on; })
            .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(choice.word === "thinking" ? "Thinking" : "Effort"))
            .children(choice.levels.map((level) => h_flex().id(`effort-${a.key}-${level}`).h(31).px(8).rounded(7).items_center().text_color(t.foreground)
              .hover(s => s.bg(t.hover)).on_click(() => go(m, level)).child(level)))))));
    return Popup.new(`hide-${a.key}`, row).anchor("top_left")
      .when(this.menuFor === a.key, el => el.content(v_flex().id(`hide-menu-${a.key}`).w(212).p(5).ml(28).mt(-2).rounded(8).shadow_md().border_1().border_color(t.border).bg(t.popover).text_size(12.8)
        // A press on the efforts beside is outside this menu, but not away from it.
        .on_mouse_down_out((_e, cx) => { if (this.inSub) return; this.menuFor = null; this.subFor = null; cx.notify(); })
        .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(a.name))
        .when(Boolean(choice), el => el
          .children(choice.models.map(modelRow))
          .child(plain(h_flex().id(`other-${a.key}`).h(31).px(8).rounded(7).items_center().text_color(t.muted).hover(s => s.bg(t.hover))
            .tooltip(choice.long ? `${a.name} lists ${choice.all.length} models: type part of a name` : "Type a model's name")
            .on_click(() => { closeOverlay(props().overlay); openPick(a, space, folder); })
            .child(choice.models.length ? "Other model\u2026" : "Choose a model\u2026")))
          .child(div().h(1).mx(4).my(4).bg(t.border)))
        .when(Boolean(skip), el => el.child(plain(item("skip-go", "shield-off", "Start and skip permissions", () => { closeOverlay(props().overlay); start(skip.argv); }, skip?.tip))))
        .child(plain(item("hide-go", "eye-off", "Hide from this menu", (cx) => this.hide(a, cx))))));
  }
  // --- Other model…: one agent's start dialog (props.pick: { key, name, run, space }) ---
  initPick(cx) {
    const pick = props().pick;
    this.handle = cx.focus_handle();
    this.model = null; // the model picked
    this.effort = ""; // the effort picked ("": the agent's default)
    this.hi = 0; // the highlighted row
    this.scroll = ScrollHandle.new();
    this.findIn = InputState.new({ value: "", placeholder: "Type part of a model's name" });
    this.findIn.on("change", (_e, cx) => { this.hi = 0; this.scroll.scroll_to_item(0); cx.notify(); });
    // Enter picks the highlighted row; ⌘Enter (Ctrl+Enter) starts.
    this.findIn.on("submit", (e, cx) => {
      if (e?.secondary) { this.pickStart(); return; }
      const rows = this.pickRows().rows;
      const r = rows[Math.min(this.hi, rows.length - 1)];
      if (r) this.pickRow(r);
      cx.notify();
    });
    this.findIn.focus();
    cx.timer.after(300, () => this.findIn.focus());
    const p = modelChoices(pick.run)?.program;
    if (p) this.loadModels(p, cx);
  }
  pickChoice() {
    return modelChoices(props().pick.run, { listed: this.listed, codexModels: this.codexModels, recent: shared(MODELS) ?? {} });
  }
  // The box's rows (knobs.js typeahead): with nothing typed, the recent ones first, then the
  // providers (or the models, for a list without them).
  pickRows() {
    const c = this.pickChoice();
    const typed = this.findIn.value();
    const t = typeahead(c?.all ?? [], typed);
    if (typed.trim() || !c?.long) return t;
    const recent = c.models.map((id) => ({ kind: "model", id, provider: "", name: id, recent: true }));
    return { ...t, rows: [...recent, ...t.rows] };
  }
  // A provider fills the box with "provider/"; a model, or what was typed, is picked.
  pickRow(r) {
    if (r.kind === "provider") {
      const text = `${r.provider}/`;
      this.findIn.set_value(text);
      this.findIn.set_selected_range({ start: text.length, end: text.length });
      this.hi = 0;
      this.scroll.scroll_to_item(0);
      return;
    }
    this.model = r.kind === "model" ? r.id : r.text;
  }
  pickStart() {
    const pick = props().pick;
    if (!this.model) return;
    closeOverlay(props().overlay);
    this.startOn(pick, pick.space, this.model, this.effort, pick.folder ?? null);
  }
  pickDialog(t) {
    const pick = props().pick;
    const c = this.pickChoice();
    const typed = this.findIn.value();
    const { rows, words: marks, matches } = this.pickRows();
    // At most MODELS_CEILING rows (modellistfacts.js), the highlighted one always; ↑ ↓ walk every one.
    const d = modelsDraw(rows, this.hi, typed), hi = d.hi;
    const key = (e, cx) => {
      if (e.key !== "down" && e.key !== "up") return;
      this.hi = Math.max(0, Math.min(rows.length - 1, hi + (e.key === "down" ? 1 : -1)));
      this.scroll.scroll_to_item(modelsDraw(rows, this.hi).at);
      cx.stop_propagation();
      cx.notify();
    };
    const row = (r, i) => h_flex().id(`pick-${i}`).h(28).flex_none().px(8).gap(10).items_center().rounded(6).cursor_pointer()
      .when(i === hi, (el) => el.bg(t.hover)).hover((s) => s.bg(t.hover))
      .text_size(12.5).text_color(r.kind !== "model" || i === hi || r.id === this.model ? t.foreground : t.muted)
      .on_click((_e, cx) => { this.hi = i; this.pickRow(r); cx.notify(); })
      .when(r.kind === "provider", (el) => el
        .child(div().flex_1().min_w(0).truncate().child(`${r.provider}/`))
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${r.count} models`)))
      .when(r.kind === "typed", (el) => el
        .child(div().w(12).flex_none().text_size(11).text_color(t.accent).child(r.text === this.model ? "\u2713" : ""))
        .child(div().flex_1().min_w(0).truncate().child(`Use \u201c${r.text}\u201d as typed`))
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(`not in ${pick.name}'s list`)))
      .when(r.kind === "model", (el) => el
        .child(div().w(12).flex_none().text_size(11).text_color(t.accent).child(r.id === this.model ? "\u2713" : ""))
        .child(h_flex().flex_1().min_w(0).overflow_hidden()
          .children(markSegments(r.name, marks).map((g) => div().flex_none().when(g.on, (d) => d.text_color(t.foreground).font_semibold()).child(g.text))))
        .when(Boolean(r.provider), (d) => d.child(div().flex_none().text_size(11.5).text_color(t.dim).child(r.provider)))
        .when(Boolean(r.recent), (d) => d.child(div().flex_none().text_size(11.5).text_color(t.dim).child("started before"))));
    const providers = rows.filter((r) => r.kind === "provider").length;
    const all = c?.all.length ?? 0;
    const count = !typed.trim() ? (!all ? `${pick.name} lists no models: type one` : providers ? `${all} models from ${providers} providers` : `${all} models`)
      : matches ? `${matches} match${matches === 1 ? "" : "es"}` : "No match";
    const chip = (id, label, on, action) => div().id(id).h(26).px(11).flex().items_center().rounded(13).cursor_pointer().text_size(12)
      .border_1().border_color(on ? t.accent : t.input).when(on, (el) => el.bg(t.selected))
      .text_color(on ? t.foreground : t.muted).hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { action(); cx.notify(); }).child(label);
    const button = (id, label, primary, enabled, action) => div().id(id).h(30).px(14).flex().items_center().rounded(8).text_size(12.5)
      .when(primary, (el) => el.bg(t.solid).text_color(t.solid_foreground).font_medium())
      .when(!primary, (el) => el.border_1().border_color(t.input).text_color(t.foreground))
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => { action(); cx.notify(); }))
      .when(!enabled, (el) => el.opacity(0.45)).child(label);
    const levels = c?.levels ?? [];
    const Word = (c?.word ?? "effort").replace(/^./, (x) => x.toUpperCase());
    return v_flex().id("pick").track_focus(this.handle).size_full().min_h(0).p(18).gap(12).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(v_flex().gap(2)
        .child(div().text_size(15).font_medium().child(`Start ${pick.name}`))
        .child(div().text_size(12).text_color(t.dim).child(`Pick a model${levels.length ? ` and its ${c.word}` : ""}. It starts in a new tab.`)))
      .child(v_flex().flex_1().min_h(0).gap(6).on_key_down(key)
        .child(Input.new(this.findIn).w_full().h(28).px(10).rounded(14).border_1().border_color(t.accent).bg(t.background).text_size(12.5).text_color(t.foreground))
        .child(v_flex().id("pick-rows").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).children(d.rows.map(({ r, i }) => row(r, i)))
          .when(Boolean(d.more), (el) => el.child(h_flex().h(28).flex_none().px(8).items_center().text_size(12).text_color(t.dim).child(d.more))))
        .child(div().text_size(11).text_color(t.dim).child(`${count}   \u2191\u2193 move   \u21b5 pick`)))
      .when(levels.length > 0, (el) => el.child(v_flex().gap(6)
        .child(div().text_size(11.5).text_color(t.dim).child(Word))
        .child(h_flex().gap(6).flex_wrap()
          .child(chip("eff-default", "Default", !this.effort, () => { this.effort = ""; }))
          .children(levels.map((l) => chip(`eff-${l}`, l, this.effort === l, () => { this.effort = l; }))))))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(this.model ? t.muted : t.dim)
          .child(this.model ? `${this.model}${this.effort ? `, ${this.effort} ${c?.word ?? "effort"}` : ""}` : "No model picked yet"))
        .child(button("pick-cancel", "Cancel", false, true, () => closeOverlay(props().overlay)))
        .child(button("pick-go", "Start", true, Boolean(this.model), () => this.pickStart())));
  }
  row(id, icon, name, action, hint = "", enabled = true, tip = "") {
    const t = theme();
    return h_flex().id(id).h(31).px(9).gap(10).rounded(7).items_center().flex_none()
      .text_color(enabled ? t.foreground : t.dim).when(enabled, el => el.hover(s => s.bg(t.selected)))
      .when(Boolean(tip), el => el.tooltip(tip))
      .on_click(() => { if (enabled) { closeOverlay(props().overlay); action(); } })
      .child(icon).child(div().flex_1().child(name)).child(div().text_size(11).text_color(t.dim).child(hint));
  }
  render() {
    const t = theme();
    if (props()?.pick) return this.pickDialog(t);
    const space = spaces().find(s => s.active);
    // Not-installed agents can't start anything, so they aren't offered.
    const installed = this.hiddenKnown ? shownAgents(this.agents, shared(HIDDEN)) : [];
    const allHidden = this.hiddenKnown && installed.length === 0 && this.agents.some(a => a.installed);
    const ws = (shared("workspaces.defs") ?? []).find(d => d.id === shared("workspaces.active"));
    const presets = space?.machine ? [] : presetsFor(ws?.id);
    const folder = props()?.folder ?? null;
    const startPreset = (p) => openStart(p.name, ws?.id ?? null, folder);
    const iconOf = (p) => {
      const a = this.agents.find(k => k.key === programOf(p.command));
      if (!a?.icon) return svg("icons/shell.svg").size(14);
      return a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14);
    };
    const keyed = (i) => (i < 9 ? String(i + 1) : "");
    // At most MENU_CEILING rows (menulistfacts.js), the agent whose small menu is open always; the keys go by these rows.
    const [da, dp] = menuDraw(installed, presets, { paged: this.paged ?? null, pin: this.menuFor });
    const cut = (d, rows) => {
      const earlier = earlierLine(d.w), more = moreLine(d.w);
      const line = () => h_flex().flex_none().h(LINE).px(9).gap(4).items_center().text_size(12).text_color(t.dim);
      const link = (id, text, p) => div().id(id).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8)).on_click((_e, cx) => { this.paged = p; cx.notify(); }).child(text);
      return [...(earlier ? [line().child(link(`menu-earlier-${d.key}`, earlier, pressEarlier(d.w)))] : []), ...rows,
        ...(more ? [line().child(`${more.count} \u00b7`).child(link(`menu-more-${d.key}`, more.action, pressMore(d.w)))] : [])];
    };
    const only = Boolean(props()?.agentsOnly);
    return v_flex().min_h(0).w_full().h(Math.min(752, (only ? 39 : ws?.scratch ? 167 : 198) + (1 + ((installed.length || allHidden) && this.failed ? 1 : 0)) * 31 + listPx(da) + (presets.length ? 34 + listPx(dp) : 0)))
      .bg(t.popover).p(5).text_size(12.8)
      .id("new-menu").track_focus(this.handle)
      // With an agent's small menu open, Herdr's Esc (overlay.close: it never comes as a key in a popup)
      // closes that menu first; otherwise Herdr closes the + menu as usual.
      .when(Boolean(this.menuFor), el => el.on_action("overlay.close", (_e, cx) => { cx.stop_propagation(); this.menuFor = null; this.subFor = null; this.handle.focus(); cx.notify(); }))
      .on_key_down((e, cx) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        const target = keyTarget(/^[1-9]$/.test(e.key) ? Number(e.key) - 1 : -1, da.rows, dp.rows);
        if (!target) return;
        closeOverlay(props().overlay);
        if (target.agent && folder) startIn(folder, target.agent.name, target.agent.run);
        else if (target.agent) run("tab.new", { name: target.agent.name, space: space?.id, argv: target.agent.run });
        else startPreset(target.preset);
      })
      .when(!only, el => el.child(this.row("terminal", svg("icons/shell.svg").size(14), "Terminal", () => run("tab.new", { space: space?.id }), shortcut("tab.new"))))
      .child(div().px(9).pt(only ? 4 : 8).pb(4).text_size(11).text_color(t.dim).truncate()
        .child(only && folder ? `Start an agent in ${folder.replace(/[\\/]+$/, "").split(/[\\/]/).pop()}` : only && space?.name ? `Start an agent in ${space.name}` : "Start an agent"))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar()
        .children(cut(da, da.rows.map((a, i) => this.agentRow(a, keyed(i)))))
        // The check failed: the list is the last good one, and says so (Herdr's own line).
        .when(this.failed && (installed.length > 0 || allHidden), el => el.child(div().px(9).py(6).text_color(t.dim).child("Could not check installed agents")))
        .when(installed.length > 0, el => el.child(this.row("choose", svg("mods/workspace-chrome/settings.svg").size(14).flex_none().text_color(t.muted),
          div().text_color(t.muted).child("Choose agents\u2026"), () => openChoose(), "", true, "Hide agents from this menu, or bring them back")))
        .when(allHidden, el => el.child(this.row("choose", svg("mods/workspace-chrome/settings.svg").size(14).flex_none().text_color(t.muted),
          div().text_color(t.dim).child("No agents shown. Choose agents\u2026"), () => openChoose())))
        .when(!allHidden && installed.length === 0, el => el.child(div().px(9).py(6).text_color(t.dim)
          .child(this.failed ? "Could not check installed agents" : this.agents.length && this.hiddenKnown ? "No agents installed" : "Checking installed agents…")))
        .when(presets.length > 0, el => el
          .child(div().px(9).pt(10).pb(4).flex_none().text_size(11).text_color(t.dim).child("Agent presets"))
          .children(cut(dp, dp.rows.map((p, i) => this.row(`preset-${p.name}`, iconOf(p), p.name, () => startPreset(p), keyed(da.rows.length + i), true,
            [p.description, p.scope === "workspace" ? `Only in ${ws?.name ?? "this workspace"}` : "Every workspace"].filter(Boolean).join("\n")))))))
      .when(!only, el => el
      .child(div().h(1).mx(4).my(5).bg(t.border))
      .child(this.row("space", div().w(14).child("+"), "New space", () => run("space.new"), shortcut("space.new"), true, startsIn(panes().find(p => p.focused)?.cwd)))
      // The New space dialog (ws-switcher's), as a hold on the Spaces + opens it: a name and a folder.
      // Not in Scratch, where a space gets a new folder of its own.
      .when(!ws?.scratch, el => el.child(this.row("space-in", svg("mods/workspace-chrome/folder.svg").size(14), "New space in a folder\u2026", () => askNewSpace(ws))))
      .child(this.row("worktree", svg("mods/workspace-chrome/branch.svg").size(14), "New worktree…", () => openOverlay({ mod: "worktree", kind: "dialog", width: 460, height: 280, props: { space: space?.id, folder: panes().find(p => p.focused)?.cwd, action: "new" } }), "", Boolean(space)))
      .child(this.row("worktree-open", svg("mods/workspace-chrome/branch.svg").size(14), "Open worktree\u2026", () => openOverlay({ mod: "worktree", kind: "dialog", width: 560, height: 480, props: { space: space?.id, folder: panes().find(p => p.focused)?.cwd, action: "open" } }), "", Boolean(space))));
  }
}
