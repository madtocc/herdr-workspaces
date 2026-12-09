// ws-empty-space: the holder, one hidden tab in every space (holderfacts.js says why and how it's found).
// The tab bar's copy (ws-tabs, in every window's work column) adds one to each space of this computer,
// keeps it last and settled, and everything that lists tabs leaves it out. Props: { space } (the space it holds).
// Its view shows only once the space's last terminal is gone: "No terminals in <space>", New terminal
// (tab.new in the space's folder) and Start agent… (the Agents panel's agents-only + menu), and a line
// saying where the space closes. While the space still has other tabs it draws nothing (the tab bar
// hands the screen back to one of them at once). One static element and no timers: a copy stays alive
// for each space.
// Cmd+W and Cmd+Shift+W on the empty screen close nothing (no "Close space?"): it holds the keyboard
// and claims Herdr's tab.close and pane.close actions. A space closes from its right-click Close.

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, panes, run, openOverlay, props, theme, keys, window, nextCommand, checking, focused, layout, shared } from "herdr";
import { holderTabIds, takesKeyboard } from "./holderfacts.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// A full-size screen (Notes, Board, Specs: the layout's `screens`) covers the terminals.
const screensShown = () => Boolean(shared("workspaces.screen")) || find(layout(), "center")?.active === "screens";

// The key bound to a command, as Herdr's menus write it ("⌘T"), or "" (ws-new-menu's shortcut()).
function shortcut(name) {
  const k = keys().find((b) => b.section === "global" && b.action === name);
  if (!k?.keys.trim()) return "";
  const mac = window()?.platform === "macos";
  const names = mac ? { ctrl: "⌃", alt: "⌥", shift: "⇧", cmd: "⌘", fn: "fn" } : { ctrl: "Ctrl", alt: "Alt", shift: "Shift", cmd: "Super", fn: "Fn" };
  const alias = { secondary: mac ? "cmd" : "ctrl", super: "cmd", win: "cmd" };
  return k.keys.trim().split(/\s+/).map((stroke) => {
    const parts = stroke.split("-");
    let key = parts.pop();
    if (key === "") { key = "-"; parts.pop(); }
    const held = new Set(parts.map((m) => alias[m.toLowerCase()] ?? m.toLowerCase()));
    if (/^[A-Z]$/.test(key)) held.add("shift");
    const label = key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1).toLowerCase();
    return [...Object.keys(names).filter((m) => held.has(m)).map((m) => names[m]), label].join(mac ? "" : "+");
  }).join(" ");
}

export default class EmptySpace extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    // It holds the keyboard while its empty screen shows, so Cmd+W and Cmd+Shift+W reach the actions in
    // render() and never Herdr's own close (which would ask to close the space). "focus" comes from
    // pane.go, a popup over it closing (the + menu), and the tab bar as the empty screen comes up
    // (`ws-empty-space.focus`; focusing can't happen in render). Only the copy whose screen shows takes
    // it, and only while the keyboard is in its space's work area: a pane of this space or none, and no
    // full-size screen over the terminals (the command reaches every shown copy, in every window).
    if (!checking()) cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c !== "focus") continue;
        const { space, alone } = this.where();
        if (alone && takesKeyboard({ was: focused(), spaceId: space.id, screens: screensShown() })) { this.handle.focus(); cx.notify(); }
      }
    });
  }

  // The space this copy holds, and whether its empty screen is what shows: the space has no tab but
  // this one, and this one is the shown tab.
  where() {
    const space = spaces().find((s) => s.id === props()?.space) ?? null;
    if (!space) return { space: null, alone: false };
    const ps = panes();
    const holders = holderTabIds(ps);
    const tabs = space.tabs ?? [];
    const mine = tabs.find((c) => holders.has(c.id)) ?? null;
    return { space, alone: Boolean(space.active && mine?.active) && tabs.every((c) => holders.has(c.id)) };
  }

  newTerminal() {
    const { space } = this.where();
    if (!space) return;
    run("tab.new", { space: space.id, ...(space.folder ? { folder: space.folder } : {}) });
  }

  // The Agents panel's + menu (ws-new-menu, agents and presets only): it starts in the shown space, this one.
  startAgent() {
    openOverlay({ mod: "ws-new-menu", kind: "popup", width: 250, height: 0.85, props: { agentsOnly: true } });
  }

  render(cx) {
    const t = theme();
    const { space, alone } = this.where();
    if (!space || !alone) return div().size_full().bg(t.background);
    const keep = (_e, _cx) => {}; // the space stays: nothing to close here
    const name = space.name || "this space";
    const hint = shortcut("tab.new");
    const button = (id, strong, icon, label, action) => h_flex().id(id).h(28).px(10).gap(8).items_center().rounded(7).flex_none()
      .border(1).border_color(strong ? t.input : t.border).when(strong, (el) => el.bg(t.raised))
      .text_color(strong ? t.foreground : t.muted).cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); action(); })
      .child(svg(icon).size(13).flex_none())
      .child(label);
    return v_flex().id("ws-empty-space").track_focus(this.handle).size_full().bg(t.background)
      .items_center().justify_center().gap(4).px(24).text_size(12.8).text_color(t.muted)
      .on_action("tab.close", keep).on_action("pane.close", keep)
      .on_mouse_down("left", () => this.handle.focus())
      .child(div().font_medium().text_size(14).text_color(t.foreground).text_center().child(`No terminals in ${name}`))
      .child(h_flex().mt(10).gap(8)
        .child(button("es-terminal", true, "icons/shell.svg", "New terminal", () => this.newTerminal())
          .when(Boolean(hint), (el) => el.child(div().text_size(11).text_color(t.dim).child(hint))))
        .child(button("es-agent", false, "mods/ws-empty-space/spark.svg", "Start agent…", () => this.startAgent())))
      .child(div().mt(14).text_size(12).text_color(t.dim).text_center().child(`To close ${name}, right-click it in Spaces and choose Close.`));
  }
}
