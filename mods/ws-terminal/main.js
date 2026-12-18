// ws-terminal: the bottom terminal panel's header, its empty slot (props.placeholder) before a terminal is
// bound there, and its popups: a tab's menu (props.tabMenu), the + menu (props.plusMenu) and the Rename
// dialog (props.rename). The panel is the workspaces layout's `drawer` column (drawerfacts.js): this header
// over `drawer-term`, a block that shows one terminal. The tab bar's main copy (ws-tabs' drawer.js) starts,
// binds, closes and hides; everything here only asks it (shared "workspaces.terminal.ask") and draws what it
// sees. Its blocks start hidden, so nothing here runs until the panel first shows.
//
// The header, one strip: the shown workspace's panel terminals as tabs in their order (name; × on the one
// shown and the one under the pointer; a click shows it, a right-click opens its menu: Rename…, Move to tab,
// Close; a run button's tab has its green running or red failed dot), + (a new shell where you're looking; its right-click, or held, opens the + menu: the workspace's
// folders, its root, Choose…), then at the right end Expand / Restore and × (hide; the terminals keep
// running).

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, terminals, layout, props, shared, setShared, spaces, openOverlay, closeOverlay, home, window } from "herdr";
import { boundOf, bucketOf, tabsOf, isExpanded, plusRows, askQueue, NAME } from "./drawerfacts.js";

const ASK = "workspaces.terminal.ask";
let asked = 0;
const ask = (action, extra = {}) => {
  const now = Date.now();
  setShared(ASK, askQueue(shared(ASK), { action, ...extra }, now, `${now}-${++asked}-${Math.random().toString(36).slice(2, 7)}`));
};
const HOLD = 450; // ms a press on + is held to open the + menu
const MENU_W = 240, ROW = 31;

const defHere = () => { const ws = shared("workspaces.active") ?? null; return ws ? (shared("workspaces.defs") ?? []).find((d) => d.id === ws) ?? null : null; };
const bucketHere = () => bucketOf(shared("workspaces.active") ?? null, shared("workspaces.defs") ?? []);
// Move to tab needs a shown space on this computer (the workspace's own).
const localSpace = () => (shared("workspaces.covered") ? null : spaces().find((s) => s.active && !s.machine) ?? null);

const iconBtn = (t, id, icon, tip, action) => h_flex().id(id).size(22).flex_none().items_center().justify_center().rounded(5)
  .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click(() => action())
  .child(svg(icon).size(13));

const menuRows = (t, view, items, prefix) => items.map((it) => h_flex().id(`${prefix}-${it.id}`).h(ROW).px(8).gap(9).flex_none().rounded(7).items_center()
  .text_color(it.off ? t.dim : t.foreground).bg(!it.off && view.sel === it.id ? t.hover : t.popover)
  .when(Boolean(it.tip), (el) => el.tooltip(it.tip))
  .when(!it.off, (el) => el.hover((s) => s.bg(t.hover))
    .on_hover((on, cx) => { if (on && view.sel !== it.id) { view.sel = it.id; cx.notify(); } })
    .on_click((_e, cx) => it.go(cx)))
  .child(svg(it.icon).size(14).flex_none().text_color(it.off ? t.dim : t.muted))
  .child(div().flex_1().min_w(0).truncate().child(it.label))
  .when(Boolean(it.sub), (el) => el.child(div().flex_none().max_w(110).truncate().text_size(11).text_color(t.dim).child(it.sub))));

// Up / down through the rows that aren't off, Enter does the selected one.
const menuKeys = (view, items) => (e, cx) => {
  const ids = items.filter((it) => !it.off).map((it) => it.id);
  if (e.key === "down" || e.key === "up") {
    const at = ids.indexOf(view.sel), n = ids.length;
    if (!n) return;
    view.sel = ids[at < 0 ? (e.key === "down" ? 0 : n - 1) : (at + (e.key === "down" ? 1 : -1) + n) % n];
    cx.stop_propagation(); cx.notify();
  } else if (e.key === "enter") { cx.stop_propagation(); items.find((it) => it.id === view.sel && !it.off)?.go(cx); }
};

export default class BottomTerminal extends View {
  init(_props, cx) {
    const p = props() ?? {};
    if (p.tabMenu || p.plusMenu) { this.handle = cx.focus_handle(); this.handle.focus(); this.sel = null; return; }
    if (p.rename) {
      this.handle = cx.focus_handle();
      this.input = InputState.new({ value: p.rename.name ?? "", placeholder: "Tab name" });
      this.input.on("submit", () => this.saveName());
      this.input.focus();
      cx.timer.after(300, () => this.input.focus());
      return;
    }
    this.hover = null;
  }

  saveName() {
    const p = props();
    const name = this.input.value().trim();
    if (name) ask("rename", { terminal: p.rename.terminal, name });
    closeOverlay(p.overlay);
  }

  // The + menu, at the pointer.
  openPlus() {
    const def = defHere();
    const rows = plusRows(def, home());
    openOverlay({ mod: "ws-terminal", kind: "popup", width: MENU_W, height: 10 + 24 + ROW * rows.length + (rows.length > 1 ? 11 : 0), props: { plusMenu: { ws: def?.id ?? null } } });
  }

  header(t) {
    const tree = layout(), bound = boundOf(tree);
    const tabs = tabsOf(terminals(), bucketHere(), bound);
    const expanded = isExpanded(tree);
    // A run button's tab: green while its command runs, red once it failed (until its tab is focused).
    const dots = shared("workspaces.terminal.state")?.dots ?? {};
    const dot = (d) => div().size(6).flex_none().rounded(3).bg(d === "failed" ? t.blocked : t.ansi2 ?? t.done);
    const tab = (x) => {
      const showX = x.active || this.hover === x.address;
      // The × slot is always there (empty when the × isn't shown), so a hovered tab keeps its width.
      return h_flex().id(`tab-${x.address}`).h(24).pl(8).pr(3).gap(6).flex_none().items_center().rounded(5).cursor_pointer()
        .bg(x.active ? t.background : t.chrome).text_color(x.active ? t.foreground : t.muted)
        .when(!x.active, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground)))
        .on_hover((on, cx) => { const h = on ? x.address : this.hover === x.address ? null : this.hover; if (h !== this.hover) { this.hover = h; cx.notify(); } })
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => ask("focus", { terminal: x.address }))
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "ws-terminal", kind: "popup", width: 220, height: 10 + 24 + ROW * 3, props: { tabMenu: { terminal: x.address, name: x.name } } });
        })
        .child(svg("mods/ws-chrome/terminal.svg").size(12).flex_none().text_color(t.muted))
        .child(div().max_w(180).truncate().child(x.name))
        .when(Boolean(dots[x.address]), (el) => el.child(dot(dots[x.address])))
        .child(!showX ? div().w(18).flex_none() : h_flex().id(`close-${x.address}`).size(18).flex_none().items_center().justify_center().rounded(4)
          .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close (ends its terminal)")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); ask("close", { terminal: x.address }); })
          .child(svg("mods/ws-chrome/x.svg").size(11)));
    };
    const plus = h_flex().id("plus").size(24).flex_none().items_center().justify_center().rounded(5).text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("New terminal here (right-click or hold: pick a folder)")
      .on_mouse_down("left", (_e, cx) => {
        cx.stop_propagation();
        const press = {};
        this.held = press;
        this.overPlus = true;
        // Only a press still held on + opens the menu: letting go or moving off it before HOLD ends it.
        cx.timer.after(HOLD, () => { if (this.held === press && this.overPlus) { this.held = { opened: true }; this.openPlus(); } });
      })
      .on_hover((on) => { this.overPlus = on; if (!on && this.held && !this.held.opened) this.held = null; })
      .on_mouse_up("left", () => { if (this.held && !this.held.opened) { this.held = null; ask("start"); } else this.held = null; })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.held = null; this.openPlus(); })
      .child(svg("mods/ws-chrome/plus.svg").size(13));
    return h_flex().id("root").size_full().pl(6).pr(8).gap(4).items_center().bg(t.chrome).text_size(12)
      .child(h_flex().id("tabs").flex_1().min_w(0).gap(2).items_center().overflow_x_scroll().children(tabs.map(tab)).child(plus))
      .child(iconBtn(t, "expand", `mods/ws-chrome/chevron-${expanded ? "down" : "up"}.svg`, expanded ? "Restore the panel's height" : "Expand the panel", () => ask("expand")))
      .child(iconBtn(t, "hide", "mods/ws-chrome/x.svg", "Hide the panel (its terminals keep running)", () => ask("hide")));
  }

  tabMenu(t) {
    const p = props(), { terminal, name } = p.tabMenu;
    const close = () => closeOverlay(p.overlay);
    const space = localSpace();
    const items = [
      { id: "rename", icon: "mods/ws-tabs/edit.svg", label: "Rename…", go: () => { close(); openOverlay({ mod: "ws-terminal", kind: "dialog", width: 360, height: 150, props: { rename: { terminal, name } } }); } },
      { id: "move", icon: "mods/ws-tabs/show-tab.svg", label: "Move to tab", off: !space, tip: space ? `A new tab in ${space.name}, still running` : "Open a space on this computer to move it to a tab", go: () => { close(); ask("move", { terminal }); } },
      { id: "close", icon: "mods/ws-chrome/x.svg", label: "Close", go: () => { close(); ask("close", { terminal }); } },
    ];
    return v_flex().id("tab-menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down(menuKeys(this, items))
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(name))
      .children(menuRows(t, this, items, "tab-menu"));
  }

  plusMenu(t) {
    const p = props(), def = defHere();
    const close = () => closeOverlay(p.overlay);
    const rows = plusRows(def, home()).map((r) => ({
      id: r.id, icon: r.choose ? "mods/ws-chrome/folder-plus.svg" : "mods/ws-files/folder.svg", label: r.label, sub: r.root ? "root" : null,
      go: () => { close(); ask("start", r.choose ? { pick: true } : { folder: r.path }); },
    }));
    return v_flex().id("plus-menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down(menuKeys(this, rows))
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(def ? `New terminal in ${def.name}` : "New terminal"))
      .children(menuRows(t, this, rows.slice(0, -1), "plus"))
      .when(rows.length > 1, (el) => el.child(div().h(1).mx(4).my(5).flex_none().bg(t.border)))
      .children(menuRows(t, this, rows.slice(-1), "plus"));
  }

  renameDialog(t) {
    const p = props();
    return v_flex().id("rename").size_full().p(16).gap(12).bg(t.popover).text_size(13)
      .child(h_flex().items_center().child(div().flex_1().font_medium().child("Rename tab"))
        .child(iconBtn(t, "rename-x", "mods/ws-chrome/x.svg", "Close", () => closeOverlay(p.overlay))))
      .child(Input.new(this.input).h(32).px(10).rounded(7).border_1().border_color(t.input).bg(t.background).text_color(t.foreground))
      .child(h_flex().gap(8).justify_end()
        .child(h_flex().id("rename-cancel").h(28).px(12).items_center().rounded(6).text_color(t.muted).hover((s) => s.bg(t.hover)).on_click(() => closeOverlay(p.overlay)).child("Cancel"))
        .child(h_flex().id("rename-save").h(28).px(12).items_center().rounded(6).bg(t.solid).text_color(t.solid_foreground).on_click(() => this.saveName()).child("Rename")));
  }

  render() {
    const t = theme();
    const p = props() ?? {};
    if (p.placeholder) return div().size_full().bg(t.background);
    if (p.tabMenu) return this.tabMenu(t);
    if (p.plusMenu) return this.plusMenu(t);
    if (p.rename) return this.renameDialog(t);
    return this.header(t);
  }
}
