// ws-terminal: the bottom terminal panel's header, and its empty slot (props.placeholder) before a terminal
// is bound there. The panel is the workspaces layout's `drawer` column (drawerfacts.js): this header over
// `drawer-term`, a block that shows one terminal. The tab bar's main copy (ws-tabs' drawer.js) opens,
// binds and hides it; this header only asks (shared "workspaces.terminal.ask") and draws what it sees
// (the bound terminal's ws.drawer.name label). Its blocks start hidden, so nothing here runs until the
// panel first shows.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, terminals, layout, props, shared, setShared } from "herdr";
import { boundOf, NAME, askQueue } from "./drawerfacts.js";

const ASK = "workspaces.terminal.ask";
let asked = 0;
const ask = (action, extra = {}) => {
  const now = Date.now();
  setShared(ASK, askQueue(shared(ASK), { action, ...extra }, now, `${now}-${++asked}-${Math.random().toString(36).slice(2, 7)}`));
};

const iconBtn = (t, id, icon, tip, action) => h_flex().id(id).size(22).flex_none().items_center().justify_center().rounded(5)
  .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click(() => action())
  .child(svg(icon).size(13));

export default class BottomTerminal extends View {
  render() {
    const t = theme();
    if (props()?.placeholder) return div().size_full().bg(t.background);
    const bound = boundOf(layout());
    const term = bound ? terminals().find((x) => x.address === bound) : null;
    const name = term?.labels?.[NAME] || "Terminal";
    return h_flex().id("root").size_full().px(8).gap(6).items_center().bg(t.chrome).text_size(12).text_color(t.muted)
      .child(h_flex().id("tab").h(22).px(8).gap(6).items_center().rounded(5).bg(t.background).text_color(t.foreground)
        .child(svg("mods/ws-chrome/terminal.svg").size(12).text_color(t.muted))
        .child(div().max_w(220).truncate().child(name)))
      .child(div().flex_1())
      .child(iconBtn(t, "hide", "mods/ws-chrome/x.svg", "Hide the panel (its terminals keep running)", () => ask("hide")));
  }
}
