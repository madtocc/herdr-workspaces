// trylook.js: a card's To try step as Needs you lists it and as the card's dialog on the board shows one that didn't
// work. The whole look of a step that didn't work is here (the red ×, the person's line and its day under the step, the
// red words beside a count), so changing it is a change to this file. The same file in ws-inbox and ws-board
// (scripts/copies.txt); the words are inboxfacts.js failedWords.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { failedWords } from "./inboxfacts.js";

// step: { text, checked, failed } (inboxfacts.js toTryOf). press: { tip, busy, go(cx) } makes its box and words one
// button; null: only shown. The line under a step that didn't work is no part of the button: a click there ticks nothing.
export function tryStep(t, id, step, { now = Date.now(), press = null } = {}) {
  const bad = step.failed, on = step.checked;
  const box = h_flex().size(15).flex_none().rounded(4).border_1().items_center().justify_center()
    .border_color(on ? t.accent : bad ? t.blocked : t.input)
    .when(on, (el) => el.bg(t.accent).text_color(t.accent_foreground).child(svg("mods/workspace-chrome/check.svg").size(11)))
    .when(Boolean(bad), (el) => el.text_color(t.blocked).child(svg("mods/workspace-chrome/x.svg").size(11)));
  const words = div().flex_1().min_w(0).text_size(12).text_color(on ? t.dim : t.foreground);
  // One line of 24px; a step that didn't work has all its words.
  const row = h_flex().id(id).flex_none().min_w(0).gap(8).px(4).rounded(5)
    .when(!bad, (el) => el.h(24).items_center().child(box).child(words.truncate().child(step.text)))
    .when(Boolean(bad), (el) => el.min_h(24).py(4).items_start().child(box).child(words.line_height("16px").child(step.text)))
    .when(Boolean(press), (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).when(press.busy, (x) => x.opacity(0.6)).tooltip(press.tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); press.go(cx); }));
  if (!bad) return row;
  const { line, whole, small } = failedWords(bad, now);
  return v_flex().flex_none().min_w(0).child(row)
    .child(v_flex().id(`${id}-said`).flex_none().min_w(0).ml(27).mb(4).pl(8).border_l(2).border_color(t.blocked)
      .when(line !== whole, (el) => el.tooltip(whole))
      .child(div().min_w(0).text_size(12).line_height("16px").text_color(t.foreground).child(line))
      .child(div().text_size(11).line_height("15px").text_color(t.muted).child(small)));
}

// A count with how many didn't work behind it, those words red: "3 of 5 To try unchecked, 1 didn't work".
export const tryCount = (t, words, failed) => h_flex().min_w(0).gap(4)
  .child(div().min_w(0).truncate().child(failed ? `${words},` : words))
  .when(failed > 0, (el) => el.child(div().flex_none().text_color(t.blocked).child(`${failed} didn't work`)));
