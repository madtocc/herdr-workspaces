// What an always-on agent costs, on its page: the line at the top, and Setup's table with what each kind of work runs on, where
// that's changed. The sums come with its row in shared state (costfacts.js costView, which has the words too), so nothing is read
// or added up here.
import { div } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { topWords, costRows, noteWords, hasCost, monthName, defaultWords, READING_WHY } from "./costfacts.js";
import { runsChecks, PROVIDER_NAMES } from "./alwaysfacts.js";
import { KNOBS, shownModels, SHORT_LIST } from "./knobs.js";

const TWO = 530; // under this much room what it runs on, and its Change, go under the work's name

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

// A kind of work's model and effort being picked, as the page keeps it (host.form): what it has now.
export function workForm(a, work) {
  const r = a?.cost?.runs?.[work];
  return r ? { kind: "work", work, provider: r.provider, model: r.pick?.model ?? null, effort: r.pick?.effort ?? null } : null;
}
// From when a pick counts, by the kind of work.
const FROM = { sorting: "From its next check", writing: "From its next reply or answer", research: "From the next thing it looks up" };
function changing(t, a, f, h, { btn, busy }) {
  const r = a.cost.runs[f.work], id = `cost-${f.work}`, k = KNOBS[f.provider], label = (key, text) => div().id(`${id}-${key}`).mb(5).text_size(12).text_color(t.muted).child(text);
  const chip = (key, text, what, value) => ({ id: `${id}-${key}`, label: text, on: f[what] === value, go: () => { f[what] = value; } });
  // One that's picked and isn't in the list any more, or never was, shows all the same.
  const all = [...new Set([...h.modelsOf(f.provider), ...(f.model ? [f.model] : [])])], { shown, more } = shownModels(all, h.modelIn.value(), f.model, SHORT_LIST), typed = f.provider !== "claude";
  return v_flex().id(`${id}-form`).mb(12).px(15).pt(13).pb(15).rounded(9).bg(t.raised)
    .child(label("model-head", "Model"))
    .child(h_flex().gap(6).flex_wrap().items_center().child(h.chips(t, [chip("model-default", defaultWords(r), "model", null), ...shown.map((m) => chip(`model-${m}`, m, "model", m))]))
      .when(typed, (el) => el.child(div().w(200).child(Input.new(h.modelIn).h(26).px(8).rounded(13).border_1().border_color(t.input).bg(t.background).text_size(11.5).text_color(t.foreground)))))
    .when(typed && more > 0, (el) => el.child(div().id(`${id}-model-more`).mt(4).text_size(12).text_color(t.muted).child(String(h.modelIn.value() ?? "").trim() ? `${more} more like that: type more of the name.` : `${PROVIDER_NAMES[f.provider]} lists ${all.length} models: type part of a name to find one.`)))
    .when(Boolean(k?.effort), (el) => el.child(div().h(11)).child(label("effort-head", "Effort")).child(h.chips(t, [chip("effort-default", r.def.effort ? `Default (${r.def.effort})` : "Default", "effort", null), ...k.effort.levels.map((l) => chip(`effort-${l}`, l, "effort", l))])))
    .child(h_flex().mt(12).gap(9).flex_wrap().items_center().child(btn(`${id}-use`, "Use this", false, (cx) => h.useWork(a, cx), { off: busy })).child(btn(`${id}-cancel`, "Cancel", false, (cx) => h.closeForm(cx)))
      .child(div().id(`${id}-from`).min_w(0).text_size(12.5).text_color(t.muted).child(`${FROM[f.work]}. What it cost so far stays as it was.`)));
}

// The table and what's said under it. room: how wide it can be. started: the agents it started (startedpart.js), or null. h: the page (main.js), which keeps what's being changed.
export function costTable(t, a, { assistant, room, h, ui, started = null }) {
  const v = a.cost, { rows, last } = costRows(v, { assistant, sources: a.sources ?? [] }), wide = room >= TWO, f = h.form?.kind === "work" ? h.form : null;
  const cell = (id, text, w = 84) => h_flex().id(id).w(w).flex_none().justify_end().child(text), small = (id, text) => div().id(id).text_size(12).text_color(t.muted).child(text), end = () => div().w(52).flex_none();
  const change = (r) => ui.link(`cost-${r.work}-change`, "Change", (cx) => { if (f?.work === r.work) h.closeForm(cx); else h.changeWork(a, r.work, cx); });
  const model = (r, el) => el.when(r.work === "reading" && r.on === "Haiku", (x) => x.tooltip(READING_WHY));
  const on = (r) => v_flex().w(124).flex_none().child(model(r, div().id(`cost-${r.work}-on`)).child(r.on)).when(Boolean(r.effort), (el) => el.child(small(`cost-${r.work}-effort`, r.effort)));
  const under = (r) => h_flex().gap(10).flex_wrap().items_center().child(model(r, small(`cost-${r.work}-on`, `Runs on ${r.on}${r.effort ? `, ${r.effort}` : ""}`))).when(r.change, (el) => el.child(change(r)));
  return [div().id("cost-head").mt(22).text_size(13.5).font_medium().child("What it costs, and what it runs on"),
    h_flex().id("cost-cols").mt(10).pb(6).gap(8).text_size(12).text_color(t.muted).child(div().flex_1().min_w(0).child("Work")).when(wide, (el) => el.child(div().id("cost-col-on").w(124).flex_none().child("Runs on"))).child(cell("cost-col-today", "Today")).child(cell("cost-col-month", monthName(v.day))).when(wide, (el) => el.child(end())),
    ...rows.flatMap((r) => [h_flex().id(`cost-${r.work}`).py(10).gap(8).items_start().border_t(1).border_color(t.border).text_size(13)
      .child(v_flex().flex_1().min_w(0).child(div().id(`cost-${r.work}-name`).font_medium().child(r.name)).child(small(`cost-${r.work}-what`, r.what)).child(small(`cost-${r.work}-times`, r.times)).when(!wide && Boolean(r.on), (el) => el.child(under(r))))
      .when(wide, (el) => el.child(on(r))).child(cell(`cost-${r.work}-today`, r.today)).child(cell(`cost-${r.work}-month`, r.month)).when(wide, (el) => el.child(end().when(r.change, (x) => x.child(h_flex().justify_end().child(change(r)))))),
    ...(f?.work === r.work && r.change ? [changing(t, a, f, h, ui)] : [])]),
    h_flex().id("cost-sum").py(10).gap(8).border_t(1).border_color(t.border).text_size(13).font_semibold().child(div().id("cost-sum-name").flex_1().min_w(0).child(last.name)).child(cell("cost-sum-today", last.today)).child(cell("cost-sum-month", last.month)).when(wide, (el) => el.child(end())),
    ...(started ? [started] : []),
    div().id("cost-note").mt(4).text_size(12.5).text_color(t.muted).child(noteWords(v).join(" "))];
}
