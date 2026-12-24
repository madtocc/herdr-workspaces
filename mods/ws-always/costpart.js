// What an always-on agent costs, on its page: the line at the top, and Setup's table with what each kind of work runs on. The sums
// come with its row in shared state (costfacts.js costView, which has the words too), so nothing is read or added up here.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { topWords, costRows, noteWords, hasCost, monthName } from "./costfacts.js";
import { runsChecks } from "./alwaysfacts.js";

const TWO = 470; // under this much room what it runs on goes under the work's name

// Whether Setup has the table: while it runs, and in setup once its chat has cost something.
export const showsCost = (a) => Boolean(a?.cost) && (runsChecks(a) || hasCost(a.cost));
// The top line, or null before anything was counted. long: about how wide it is.
export function costLine(t, a, go) {
  const w = topWords(a?.cost);
  if (!w) return null;
  return { long: Math.round(`${w.main} ${w.rest}`.length * 6.6) + 20, el: h_flex().id("cost-line").min_w(0).min_h(28).px(9).gap(4).flex_wrap().items_center().rounded(7).text_size(12.5).text_color(t.muted).cursor_pointer()
    .hover((s) => s.bg(t.raised)).tooltip("What it costs, and what it runs on: opens the table in Setup").on_click((_e, cx) => go(cx))
    .when(Boolean(w.main), (el) => el.child(div().id("cost-today").flex_none().font_medium().text_color(t.foreground).child(w.main))).child(div().id("cost-rest").min_w(0).child(w.rest)) };
}

// The table and what's said under it. room: how wide it can be.
export function costTable(t, a, { assistant, room }) {
  const v = a.cost, { rows, last } = costRows(v, { assistant, sources: a.sources ?? [] }), wide = room >= TWO;
  const cell = (id, text, w = 84) => h_flex().id(id).w(w).flex_none().justify_end().child(text), small = (id, text) => div().id(id).text_size(12).text_color(t.muted).child(text);
  const on = (id, text) => div().id(id).w(124).flex_none().child(text);
  return [div().id("cost-head").mt(22).text_size(13.5).font_medium().child("What it costs, and what it runs on"),
    h_flex().id("cost-cols").mt(10).pb(6).gap(8).text_size(12).text_color(t.muted).child(div().flex_1().min_w(0).child("Work")).when(wide, (el) => el.child(on("cost-col-on", "Runs on"))).child(cell("cost-col-today", "Today")).child(cell("cost-col-month", monthName(v.day))),
    ...rows.map((r) => h_flex().id(`cost-${r.work}`).py(10).gap(8).items_start().border_t(1).border_color(t.border).text_size(13)
      .child(v_flex().flex_1().min_w(0).child(div().id(`cost-${r.work}-name`).font_medium().child(r.name)).child(small(`cost-${r.work}-what`, r.what)).child(small(`cost-${r.work}-times`, r.times)).when(!wide && Boolean(r.on), (el) => el.child(small(`cost-${r.work}-on`, `Runs on ${r.on}`))))
      .when(wide, (el) => el.child(on(`cost-${r.work}-on`, r.on))).child(cell(`cost-${r.work}-today`, r.today)).child(cell(`cost-${r.work}-month`, r.month))),
    h_flex().id("cost-sum").py(10).gap(8).border_t(1).border_color(t.border).text_size(13).font_semibold().child(div().id("cost-sum-name").flex_1().min_w(0).child(last.name)).child(cell("cost-sum-today", last.today)).child(cell("cost-sum-month", last.month)),
    div().id("cost-note").mt(4).text_size(12.5).text_color(t.muted).child(noteWords(v).join(" "))];
}
