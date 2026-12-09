// ws-pane: Herdr's `pane` (0.1.18) for the workspaces layout, the header on each pane:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "ws-pane" } } } }
// Shows the program's icon, the agent's name or the terminal's title, the folder and the agent's
// status; buttons split, zoom and close this pane. Props from the app: { pane, terminal }. Changes:
// - Split right and Split down open the split picker (a popup of this mod, props.splitPicker) under
//   the button, its right edge on the button's: a Terminal (lit first, so Enter splits a shell), the
//   views that can open beside (Changes, Files, the workspace's Board, Notes, Worktrees, History; a
//   "pill" or "open" tag when it's pinned in the tab bar or already a pane in this tab), the agents
//   the + menu offers and the workspace's presets, and the space's other one-terminal tabs ("Move tab
//   here"). ⌥-click (Alt-click) on a split button splits a shell at once, as Herdr's did. The picker
//   marks itself open in shared "workspaces.pane.menu" so the button's click closes it and its tooltip
//   stays off (the tab bar's toggledShut rule); ↑ ↓ wrap, Enter runs on key up on the row it went down
//   on, 1 to 9 start the agents, Esc closes (Herdr's overlay.close). On another machine's space it
//   offers a shell and agents, and says views and presets open full size there.
//   An agent starts in the person's shell (splitfacts.js wrapAgentArgv, as Herdr's tab.new does it:
//   `pane.split { argv }` runs argv as it is). A view asks the switcher (shared "workspaces.view",
//   { targetPane, direction }); a preset opens ws-presets' Start dialog with { split }; a tab moves
//   through the tab bar's move runner (shared "workspaces.move").
// - Pop out (in a tab of two or more panes): a terminal moves to a new tab right after this one; a
//   view the switcher opened beside (shared "workspaces.beside.panes") opens full size, and its pane
//   closes.
// - Drag: a press on the header (not its buttons) that moves 4 px starts a drag of this pane (shared
//   "workspaces.drag", ws-tabs' drag overlay draws and drops it: dragfacts.js); a press that doesn't
//   move focuses the pane, as Herdr's click did. While it's dragged the header dims.
// - Where each header is (its window box over the zoom, layout px) goes into shared
//   "workspaces.pane.bounds", for the drag overlay to rebuild the panes' boxes: only when it moved by
//   more than half a pixel, never on every pointer move.
// - Its icons are copies of Herdr's (`mods/ws-pane/…`); popout.svg and move-in.svg are Lucide's.
// - An agent's pane (2026-12-04) names the conversation in it in place of the program's name: the
//   pane's own name, else its tab's name (a tab of this one pane, named after something other than
//   the program), else a telling live title, else an Antigravity conversation's title (ws-agents'
//   shared "workspaces.agents.titles"), else the program's name (headfacts.js paneTitle()). Its
//   tooltip says "<Program> · <title>", or the title whole when it's cut, and then the numbers'
//   detail (below) when there are numbers, so it can be read while they've moved or shed. On the right, before the
//   status and the buttons, its numbers from ws-agents (shared "workspaces.agents.stats", written
//   only when they change and emptied while Agent numbers is off; nothing read here): model and
//   effort, the context meter and % colored as the Agents rows' (70%, 85%), "used/size" tokens
//   ("used" alone without a window size, as Antigravity's) and the compactions; the Agents rows'
//   tooltip on hover. As the header narrows, or its buttons show, they shed: the tokens, then the
//   meter and the effort, then all of them, so the title, the status and the buttons are never cut
//   (headfacts.js statStep(), from the header's own width over the zoom). A shell's, a server's or a
//   view's pane keeps its header as it was.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { panes, spaces, props, run, theme, home, layout, settings, shared, setShared, openOverlay, closeOverlay, window, knownAgents, exec, checking, notify, readTextFile } from "herdr";
import { DRAG, BOUNDS, MOVE, toBox, toPoint, boxChanged, farEnough, nextBounds, pushMove, edgeOf, paneName } from "./dragfacts.js";
import { pickerModel, pickerRows, pickerHeight, moveSel, numberRow, movableTabs, programOf, wrapAgentArgv, VIEWS } from "./splitfacts.js";
import { HIDDEN, hiddenFile, parseHidden, shownAgents } from "./hidefacts.js";
import { HOLDER } from "./holderfacts.js";
import { paneTitle, titleTip, statOf, statParts, partsWidth, statStep, titleCut, fullnessKey, HEAD, TITLE_MAX, STAT_TEXT, STAT_GAP, METER_W } from "./headfacts.js";
import { withAlpha } from "./alphafacts.js";

// The picker open ({ overlay, which: "<pane>:<direction>", at }) or just closed ({ overlay: null, which, closedAt }).
const PANE_MENU = "workspaces.pane.menu";
const LEDGER = "workspaces.beside.panes";
const ALIVE = "workspaces.switcher.alive";
// The last agents each machine reported (ws-new-menu's cache), shown at once while knownAgents() checks again.
const KNOWN = "new-menu.agents";
// ws-agents' numbers per terminal ({ address: { app, name, effort, used, size, pct, compactions, detail } })
// and the Antigravity conversations' titles ({ address: title }), with its copies' heartbeat ({ at },
// every 5 s): numbers left from a list that stopped aren't shown.
const STATS = "workspaces.agents.stats";
const TITLES = "workspaces.agents.titles";
const AGENTS_ALIVE = "workspaces.agents.alive";
const PICKER_WIDTH = 268;
const PICKER_MAX = 640;
const featureOn = (key) => shared("workspaces.settings")?.features?.[key] !== false;
// The person's shell here ($SHELL), read once by the first header that starts; the picker wraps an
// agent's command in it. Until it's known: Herdr's default (splitfacts.js).
let userShell = null, shellAsked = false;

// Match the first visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

// A button's menu: open (and not left from before a restart) it closes and says so; closed a moment
// ago by this same click (a press outside a popup closes it first) it stays closed. True: don't open it.
function toggledShut(o, since) {
  if (o?.overlay && (o.at ?? 0) >= since) { closeOverlay(o.overlay); setShared(PANE_MENU, { ...o, overlay: null, closedAt: Date.now() }); return true; }
  return Date.now() - (o?.closedAt ?? 0) < 300;
}

// The bottom right of an element a mouse event reports (window px), or null.
function corner(bounds) {
  const b = toBox(bounds, 1);
  return b ? { right: b.x + b.w, bottom: b.y + b.h } : null;
}

// The presets a workspace offers: its own, then the global ones it doesn't override.
function presetsFor(id) {
  const p = shared("workspaces.presets") ?? {};
  const own = (id && p.workspaces?.[id]) || [];
  return [...own, ...(p.global ?? []).filter((g) => !own.some((o) => o.name === g.name))].filter((x) => !x.error);
}

// A tab's name in the picker: the one someone gave it, else its pane's program.
const tabWords = (c, p) => (c.named ? c.name : p?.program?.name || "Terminal");

// A unique id for a drag or an ask.
const freshId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

// An ask for the switcher's sidebar copy (shared "workspaces.view", ws-tabs' views.js pushAsk), which
// opens views. With the switcher away, a toast says to show the sidebar instead.
function askView(ask) {
  const alive = shared(ALIVE);
  if (!alive || !(Date.now() - Number(alive.at) <= 15000)) {
    notify({ title: "Show the sidebar to do this", body: "Its switcher isn't running. Click to show it.", level: "info", action: { name: "layout.show", args: { id: "sidebar" } } });
    return;
  }
  const now = Date.now();
  setShared("workspaces.view", pushMove(shared("workspaces.view"), { beside: false, toggle: false, move: false, ...ask }, now, freshId()));
}

// A terminal's move (park it, then give it a pane there): the tab bar's main copy does it.
const askMove = (move) => setShared(MOVE, pushMove(shared(MOVE), move, Date.now(), freshId()));

// The picker's model for a pane and direction, with the agents known so far for its machine.
function modelFor(pane, direction, agentList) {
  const ps = panes();
  const p = ps.find((x) => x.pane === pane);
  const space = p ? spaces().find((s) => (s.tabs ?? []).some((c) => c.id === p.tab)) ?? null : null;
  const wsId = shared("workspaces.active") ?? null;
  const def = wsId ? (shared("workspaces.defs") ?? []).find((d) => d.id === wsId) ?? null : null;
  const ws = def ? { id: def.id, name: def.name, scratch: Boolean(def.scratch) } : null;
  const ledger = shared(LEDGER) ?? {};
  const pills = [...((shared("workspaces.screens") ?? {})[wsId ?? "*"] ?? []), ...(space ? (shared("workspaces.screens.space") ?? {})[space.id] ?? [] : [])];
  const open = ps.filter((x) => x.tab === p?.tab && ledger[x.pane]).map((x) => ledger[x.pane].screen);
  const agents = shownAgents(agentList ?? [], shared(HIDDEN) ?? []);
  const presets = space?.machine ? [] : presetsFor(ws?.id).map((x) => {
    const a = (agentList ?? []).find((k) => k.key === programOf(x.command));
    return { ...x, icon: a?.icon ?? "icons/shell.svg", tint: a ? Boolean(a.tint) : true };
  });
  const tabs = space ? movableTabs(space, p?.tab, ps, tabWords) : [];
  return {
    p, space, ws,
    model: pickerModel({ direction, platform: window()?.platform ?? "macos", space, covered: Boolean(shared("workspaces.covered")), ws,
      on: featureOn, panels: shared("workspace.panels"), pills, open, agents, presets, tabs }),
  };
}

export default class Pane extends View {
  init(_props, cx) {
    this.hovered = false;
    this.press = null;
    this.sent = null;
    this.startedAt = Date.now();
    const pk = props()?.splitPicker;
    if (pk) {
      this.handle = cx.focus_handle(); this.handle.focus();
      // The press that opened it is where the pointer rests: a move there doesn't light a row.
      this.sel = "terminal"; this.enterOn = null; this.pointer = typeof pk.pointer === "string" ? pk.pointer : null;
      this.agents = shared(KNOWN)?.[pk.machine ?? ""] ?? [];
      if (checking()) return;
      setShared(PANE_MENU, { overlay: props().overlay ?? null, which: `${pk.pane}:${pk.direction}`, at: Date.now() });
      // The hidden list and the installed agents, fresh (ws-new-menu does the same).
      cx.spawn(async (cx) => {
        const hidden = parseHidden(await readTextFile(hiddenFile(home())).catch(() => null));
        if (JSON.stringify(hidden) !== JSON.stringify(shared(HIDDEN))) setShared(HIDDEN, hidden);
        cx.notify();
      });
      cx.spawn(async (cx) => {
        try {
          this.agents = await knownAgents({ on: pk.machine ?? null });
          setShared(KNOWN, { ...(shared(KNOWN) ?? {}), [pk.machine ?? ""]: this.agents });
        } catch { /* the last good list stays */ }
        cx.notify();
      });
      return;
    }
    if (checking() || shellAsked || window()?.platform === "windows") return;
    shellAsked = true;
    cx.spawn(async () => {
      try { const r = await exec("sh", ["-c", 'printf %s "$SHELL"']); if (r.code === 0 && r.stdout.trim().startsWith("/")) userShell = r.stdout.trim(); } catch { /* the default */ }
    });
  }

  async close() {
    const pk = props()?.splitPicker;
    if (pk) {
      const o = shared(PANE_MENU);
      if (!o || o.overlay === (props().overlay ?? null)) setShared(PANE_MENU, { ...(o ?? {}), overlay: null, closedAt: Date.now() });
      return;
    }
    const pane = props()?.pane;
    const all = shared(BOUNDS);
    if (pane && all?.[pane]) { const next = { ...all }; delete next[pane]; setShared(BOUNDS, next); }
  }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  // This header's box, when it moved by more than half a pixel since it was last written.
  report(box) {
    if (!boxChanged(this.sent, box)) return;
    const p = this.me();
    if (!p) return;
    this.sent = box;
    const next = nextBounds(shared(BOUNDS), p.pane, { tab: p.tab, ...box }, panes().map((x) => x.pane));
    if (next) setShared(BOUNDS, next);
  }

  // Every pointer move in the window: where this header is, and a press here becoming a drag.
  onMove(e) {
    const zoom = settings().zoom || 1;
    const box = toBox(e.bounds, zoom);
    if (box) this.report(box);
    if (!this.press) return;
    if (e.pressed_button !== "left") { this.press = null; return; }
    if (!this.press.dragging && farEnough(this.press, e.position, zoom, "pane")) this.startDrag(e);
  }

  startDrag(e) {
    const p = this.me();
    if (!p) { this.press = null; return; }
    const id = freshId();
    this.press.dragging = id;
    // A view's pane (the switcher's ledger) shows that view's icon; a terminal, its program's.
    const view = VIEWS[(shared(LEDGER) ?? {})[p.pane]?.screen];
    setShared(DRAG, { id, kind: "pane", paneId: p.pane, tabId: p.tab, terminal: p.terminal ?? null,
      label: paneName(p), icon: view?.icon ?? p.program?.icon ?? null, tint: view ? true : p.program?.tint ?? true,
      pos: toPoint(e?.position, settings().zoom || 1), at: Date.now() });
    openOverlay({ mod: "ws-tabs", kind: "window", frame: "none", width: 1, height: 1, at: { x: 0, y: 0 }, props: { dragOverlay: id } });
  }

  // A release: within 4 px of the press, a click (focus the pane); after a drag, the overlay dropped it
  // (and cleared the drag; if it never saw the release, it's cleared here a moment later).
  onUp(e, cx) {
    const press = this.press;
    this.press = null;
    if (!press) return;
    if (press.dragging) {
      cx.timer.after(150, () => { if (shared(DRAG)?.id === press.dragging) setShared(DRAG, null); });
      return;
    }
    if (!farEnough(press, e.position, settings().zoom || 1, "pane")) run("pane.focus", { pane: props()?.pane });
  }

  button(t, id, iconName, action, tip) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.bounds = e.bounds ?? null; this.pressAt = e.position ?? null; })
      .on_click((e, cx) => {
        cx.stop_propagation();
        action(e);
      })
      .flex_none()
      .child(svg(`mods/ws-pane/${iconName}.svg`).size(14));
  }

  // Split right or down: the picker under the button; ⌥ (Alt) with the click, a shell at once.
  split(pane, direction, e) {
    if (e?.modifiers?.alt) { run("pane.split", { direction, pane }); return; }
    const which = `${pane}:${direction}`, o = shared(PANE_MENU);
    if (toggledShut(o?.which === which ? o : null, this.startedAt)) return;
    const { p, space, model } = modelFor(pane, direction, shared(KNOWN)?.[this.machineOf(pane) ?? ""] ?? []);
    if (!p) return;
    const zoom = settings().zoom || 1;
    const height = Math.min(PICKER_MAX, pickerHeight(model));
    const c = corner(this.bounds);
    const at = c ? { x: Math.max(4 * zoom, c.right - PICKER_WIDTH * zoom), y: c.bottom + 4 * zoom } : "pointer";
    openOverlay({ mod: "ws-pane", kind: "popup", width: PICKER_WIDTH, height, at,
      props: { splitPicker: { pane, direction, tab: p.tab, space: space?.id ?? null, machine: space?.machine ?? null,
        pointer: this.pressAt ? `${this.pressAt.x},${this.pressAt.y}` : null } } });
  }

  machineOf(pane) {
    const p = panes().find((x) => x.pane === pane);
    return p ? spaces().find((s) => (s.tabs ?? []).some((c) => c.id === p.tab))?.machine ?? null : null;
  }

  // Pop out: a terminal to a new tab right after this one; a view full size (its pane closes).
  popOut(p, tab, space) {
    const view = (shared(LEDGER) ?? {})[p.pane]?.screen;
    if (view) { askView({ key: view, popout: true, closePane: p.pane }); return; }
    if (!p.terminal) return;
    askMove({ terminal: p.terminal, place: "tab", index: (tab?.index ?? 0) + 1, space: space?.id ?? null, name: p.name ?? null });
  }

  render(cx) {
    if (props()?.splitPicker) return this.picker(cx);
    const t = theme();
    const p = this.me();
    if (!p) return div();
    // The space's holder (ws-empty-space, holderfacts.js): no header, only the pane's own background.
    if (p.mod === HOLDER) return div().size_full().bg(t.background);
    const pic = icon(p.program, 14, t.dim);
    const st = p.status;
    const pane = p.pane;
    const bottom = paneFrame(layout())?.header?.position === "bottom";
    const space = spaces().find((s) => (s.tabs ?? []).some((c) => c.id === p.tab));
    const tab = space?.tabs.find((c) => c.id === p.tab);
    const many = (tab?.panes ?? panes().filter((x) => x.tab === p.tab).length) >= 2;
    const view = (shared(LEDGER) ?? {})[pane]?.screen;
    const canPop = many && (Boolean(p.terminal) || Boolean(view));
    const menu = shared(PANE_MENU);
    const open = (dir) => Boolean(menu?.overlay) && menu.which === `${pane}:${dir}` && (menu.at ?? 0) >= this.startedAt;
    const alt = window()?.platform === "macos" ? "⌥" : "Alt+";
    const dragged = shared(DRAG)?.paneId === pane;
    const buttonsShown = this.hovered || open("right") || open("down");
    // An agent's pane: the conversation's title and its numbers (headfacts.js); anything else as before.
    const agent = Boolean(p.terminal && p.program?.agent);
    const named = agent ? paneTitle(p, tab, shared(TITLES)) : null;
    const name = named ? named.text : paneName(p);
    const fit = { width: this.width, icon: Boolean(pic), status: st, buttons: buttonsShown ? (canPop ? 5 : 4) : 0 };
    const stat = agent ? this.statFor(p.terminal) : null;
    const step = statStep(stat, { ...fit, title: name });
    const parts = statParts(stat, step);
    const tipsOn = !open("right") && !open("down");
    const tip = named && tipsOn ? titleTip(named, titleCut(name, { ...fit, statsW: parts ? partsWidth(parts) : 0 }), stat?.detail) : null;
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(HEAD.pad)
      .gap(HEAD.gap)
      .items_center()
      .bg(t.background)
      .when(bottom, el => el.border_t(1))
      .when(!bottom, el => el.border_b(1))
      .border_color(t.border)
      .text_size(12)
      .when(dragged, (el) => el.opacity(0.55))
      // Its own width (window px over the zoom: layout px), for the numbers' step.
      .on_size_change((size, cx) => {
        const w = Math.round(size.width / (Number(settings().zoom) > 0 ? Number(settings().zoom) : 1));
        if (w !== this.width) { this.width = w; cx.notify(); }
      })
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_mouse_down("left", (e) => { this.press = { x: e.position.x, y: e.position.y }; })
      .on_window_mouse_move((e) => this.onMove(e))
      .on_window_mouse_up("left", (e, cx) => this.onUp(e, cx))
      .when(Boolean(pic), (el) => el.child(pic))
      // The title gives way before the status and the buttons (the folder, after it, goes first).
      .child(div().id(`ph-title-${pane}`).flex_shrink(1).min_w(0).truncate().max_w(TITLE_MAX).font_medium().text_color(t.foreground)
        .when(Boolean(tip), (el) => el.tooltip(tip))
        .child(name))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(folder(p.cwd)))
      .when(Boolean(parts), (el) => el.child(this.stats(t, pane, parts, stat.pct, tipsOn ? stat.detail : null)))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(withAlpha(t.blocked, "26")).text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(buttonsShown, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", (e) => this.split(pane, "right", e), open("right") ? null : `Split right (${alt}click: a shell)`)
          .when(open("right"), (b) => b.bg(t.hover).text_color(t.foreground)))
        .child(this.button(t, `ph-d-${pane}`, "split-down", (e) => this.split(pane, "down", e), open("down") ? null : `Split down (${alt}click: a shell)`)
          .when(open("down"), (b) => b.bg(t.hover).text_color(t.foreground)))
        .when(canPop, (el) => el.child(this.button(t, `ph-o-${pane}`, "popout", () => this.popOut(p, tab, space), view ? "Open full size" : "Pop out to new tab")))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", () => run("pane.zoom", { pane })))
        .child(this.button(t, `ph-x-${pane}`, "close", () => run("pane.close", { pane }))));
  }

  // This terminal's numbers from ws-agents, while Agent numbers is on and a list copy is running
  // (its heartbeat under 15 s old); else none.
  statFor(terminal) {
    if (!featureOn("numbers")) return null;
    const alive = shared(AGENTS_ALIVE);
    if (!alive || !(Date.now() - Number(alive.at) <= 15000)) return null;
    return statOf(shared(STATS)?.[terminal]);
  }

  // The numbers on the right, as the Agents rows draw them (statLine): model and effort, the meter,
  // the % (its color from 70%), the tokens, the compactions; the rows' tooltip on hover.
  stats(t, pane, parts, pct, detail) {
    return h_flex().id(`ph-stat-${pane}`).flex_none().gap(STAT_GAP).items_center().text_size(STAT_TEXT).text_color(t.dim)
      .when(Boolean(detail), (el) => el.tooltip(detail))
      .when(Boolean(parts.model), (el) => el.child(div().flex_none().child(parts.model)))
      .when(parts.meter != null, (el) => el.child(div().w(METER_W).h(4).flex_none().rounded(2).bg(t.border)
        .child(div().h(4).rounded(2).bg(t[fullnessKey(parts.meter)]).w(Math.max(2, Math.round((METER_W * Math.min(parts.meter, 100)) / 100))))))
      .when(Boolean(parts.pct), (el) => el.child(div().flex_none().text_color(pct >= 70 ? t[fullnessKey(pct)] : t.dim).child(parts.pct)))
      .when(Boolean(parts.used), (el) => el.child(div().flex_none().child(parts.used)))
      .when(Boolean(parts.tokens), (el) => el.child(div().flex_none().child(parts.tokens)))
      .when(Boolean(parts.compactions), (el) => el.child(h_flex().flex_none().gap(2).items_center()
        .child(svg("mods/ws-pane/compacted.svg").size(10))
        .child(parts.compactions)));
  }

  // The split picker (props.splitPicker): the rows splitfacts.js gives, one lit at a time.
  picker() {
    const t = theme();
    const pk = props().splitPicker;
    const { p, space, ws, model } = modelFor(pk.pane, pk.direction, this.agents);
    const rows = pickerRows(model);
    if (!rows.some((r) => r.id === this.sel)) this.sel = rows[0]?.id ?? null;
    const go = (r) => {
      if (!r) return;
      closeOverlay(props().overlay);
      if (!p) return;
      const direction = pk.direction, pane = pk.pane;
      if (r.kind === "terminal") run("pane.split", { direction, pane });
      else if (r.kind === "view") askView({ key: r.key, beside: true, targetPane: pane, direction });
      else if (r.kind === "agent") run("pane.split", { direction, pane, argv: wrapAgentArgv(r.agent.run, { platform: window()?.platform ?? "macos", machine: space?.machine ?? null, shell: userShell }) });
      else if (r.kind === "preset") openOverlay({ mod: "ws-presets", kind: "dialog", modal: true, width: 560, height: 430, props: { start: r.preset.name, workspace: ws?.id ?? null, split: { pane, direction } } });
      else if (r.kind === "tab") askMove({ terminal: r.tab.terminal, place: "beside", pane, edge: edgeOf(direction), name: r.tab.name ?? null });
    };
    const glyph = (r) => {
      if (r.kind === "tab") return svg("mods/ws-pane/move-in.svg").size(14).flex_none().text_color(t.muted);
      if (!r.icon) return svg("icons/shell.svg").size(14).flex_none().text_color(t.muted);
      return r.tint ? svg(r.icon).size(14).flex_none().text_color(r.kind === "agent" || r.kind === "preset" ? t.foreground : t.muted) : image(r.icon).size(14).flex_none();
    };
    const row = (r) => h_flex().id(`split-${r.id}`).h(30).px(8).gap(9).flex_none().items_center().rounded(6)
      .bg(this.sel === r.id ? t.hover : t.popover).text_color(t.foreground)
      // The lit row follows the pointer only when it really moves (a menu opening under a resting
      // pointer keeps Terminal lit, and a re-sent move never pulls the row back from the arrows).
      .on_mouse_move((e, cx) => {
        const at = `${e.position?.x},${e.position?.y}`;
        if (at === this.pointer) return;
        this.pointer = at;
        if (this.sel !== r.id) { this.sel = r.id; cx.notify(); }
      })
      .on_click(() => go(r))
      .child(glyph(r))
      .child(div().flex_1().min_w(0).truncate().child(r.label))
      .when(Boolean(r.tag || r.hint), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(r.tag || r.hint)));
    const items = [h_flex().h(28).px(8).flex_none().items_center().justify_between().text_size(11.5)
      .child(div().font_semibold().text_color(t.foreground).child(model.cap.title))
      .child(div().text_size(11).text_color(t.dim).truncate().child(model.cap.hint))];
    model.groups.forEach((g, i) => {
      if (i) items.push(div().h(1).mx(4).my(4).flex_none().bg(t.border));
      if (g.title) items.push(h_flex().h(24).px(8).flex_none().items_center().justify_between().text_size(11)
        .child(div().text_color(t.muted).child(g.title)).child(div().text_color(t.dim).child(g.sub ?? "")));
      for (const r of g.rows) items.push(row(r));
    });
    if (model.note) {
      items.push(div().h(1).mx(4).my(4).flex_none().bg(t.border));
      items.push(div().h(44).px(8).pt(5).flex_none().text_size(11).text_color(t.dim).child(model.note));
    }
    // A popup is as tall as what it draws: the picker says its height (the list scrolls past 640).
    return v_flex().id("split-picker").track_focus(this.handle).w_full().h(Math.min(PICKER_MAX, pickerHeight(model))).p(6).bg(t.popover).text_size(12.8)
      // Herdr's Esc comes as overlay.close, never as a key here, and closes the picker.
      .on_key_down((e, cx) => {
        if (e.modifiers?.control || e.modifiers?.platform) return;
        if (e.key === "down" || e.key === "up") { this.sel = moveSel(rows, this.sel, e.key === "down" ? 1 : -1); this.enterOn = null; cx.stop_propagation(); cx.notify(); return; }
        // Enter runs on its key up, on the row it went down on (a held Enter's repeats don't count).
        if (e.key === "enter") { cx.stop_propagation(); if (!e.is_held) this.enterOn = this.sel; return; }
        if (/^[1-9]$/.test(e.key) && !e.is_held) {
          const r = numberRow(model, Number(e.key));
          if (r) { cx.stop_propagation(); go(r); }
        }
      })
      .on_key_up((e, cx) => {
        if (e.key !== "enter") return;
        cx.stop_propagation();
        const on = this.enterOn;
        this.enterOn = null;
        if (on && on === this.sel) go(rows.find((r) => r.id === on));
      })
      .child(v_flex().id("split-list").flex_1().min_h(0).overflow_y_scrollbar().children(items));
  }
}
