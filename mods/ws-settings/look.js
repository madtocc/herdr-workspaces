// The package pages' pieces, drawn as Herdr 0.1.19's own Settings draws its pages
// (frame/settings/main.js: heading(), caption(), rows(), card(), group(), row()), so the window
// reads as one: no page title (the list at the left names the page), a sentence-case heading over
// each section, the section's rows in one rounded card with a line between them, a muted caption
// under a card. Our own copies with Herdr's numbers, not calls into Herdr's methods, so a change
// to Herdr's file can't break these pages (and the fallback window, which has no Herdr methods,
// draws the same). Empty, reading and failed states are a row of their card, as Machines' are.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { withAlpha } from "./alphafacts.js";

// A section's heading: 13px semibold, sentence case; a count beside it (muted), and anything at
// its right (a button, Show / Hide).
export function heading(t, text, count, right) {
  return h_flex().w_full().items_center().gap(6).px(2).pb(8)
    .child(div().text_size(13).font_semibold().text_color(t.foreground).child(text))
    .when(count !== undefined && count !== null && count !== "", (el) => el.child(div().text_size(13).font_medium().text_color(t.muted).child(String(count))))
    .when(Boolean(right), (el) => el.child(div().flex_1()).child(right));
}

// A muted line under a card (Herdr's caption). Several texts: one line each. A line may be { text, link: { id, label,
// onClick } }: the link stands after the words.
export function caption(t, text) {
  const lines = (Array.isArray(text) ? text : [text]).filter(Boolean);
  const words = (l) => div().text_size(12).line_height("17px").text_color(t.muted).child(l);
  return v_flex().px(2).pt(8).gap(2).children(lines.map((l) => (typeof l === "string" ? words(l)
    : h_flex().w_full().flex_wrap().gap_x(5).child(words(l.text).max_w_full()).when(Boolean(l.link), (el) => el.child(textLink(t, l.link.id, l.link.label, l.link.onClick))))));
}

// A link in a line of small text.
export const textLink = (t, id, label, onClick) => div().id(id).flex_none().text_size(12).line_height("17px").text_color(t.accent).cursor_pointer()
  .hover((s) => s.opacity(0.8)).on_click(onClick).child(label);

// A box over the cards: what's wrong ("amber") or what was done ("green"), with a button at its right.
export function box(t, id, tone, title, body, right) {
  return h_flex().id(id).w_full().px(16).py(12).gap(12).items_center().flex_wrap().rounded(11).bg(withAlpha(tone === "green" ? t.ansi2 : t.working, "1f"))
    .child(v_flex().flex_grow(1).flex_basis(130).min_w(0).gap(3)
      .child(div().text_size(13.5).font_medium().text_color(t.foreground).child(title))
      .when(Boolean(body), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.muted).child(body))))
    .when(Boolean(right), (el) => el.child(div().flex_none().child(right)));
}

// The rows of a section in one card: rounded 11, a border, the surface colour, a line between rows.
export function card(t, rows) {
  const list = rows.filter(Boolean);
  return v_flex().w_full().rounded(11).border_1().border_color(t.border).bg(t.surface)
    .children(list.map((r, i) => (i ? r.border_t(1).border_color(t.border) : r)));
}

// Heading, card, caption; the heading and caption are left out when empty.
export function group(t, title, rows, captionText, opts = {}) {
  const lines = (Array.isArray(captionText) ? captionText : [captionText]).filter(Boolean);
  return v_flex().w_full()
    .when(Boolean(title), (el) => el.child(heading(t, title, opts.count, opts.right)))
    .when(Boolean(opts.above), (el) => el.child(opts.above))
    .child(card(t, rows))
    .when(lines.length > 0, (el) => el.child(caption(t, lines)));
}

// The page: its groups 26px apart, as Herdr's pages.
export function page(...children) {
  return v_flex().w_full().gap(26).children(children.flat().filter(Boolean));
}

// One setting: what it is on the left (title, about, and an extra line: a state, red when warn, amber when warn is "amber"),
// the control on the right. quiet: the title muted (an add-on that's off).
export function row(t, id, title, about, extra, control, warn = false, quiet = false) {
  return h_flex().id(id).w_full().min_h(52).px(16).py(12).gap(12).items_center().flex_wrap()
    .child(v_flex().flex_grow(1).flex_basis(130).min_w(0).gap(3)
      .child(div().text_size(13.5).text_color(quiet ? t.muted : t.foreground).child(title))
      .when(Boolean(about), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.muted).child(about)))
      .when(Boolean(extra), (el) => el.child(div().text_size(12).line_height("17px").text_color(warn === "amber" ? t.working : warn ? t.blocked : t.muted).child(extra))))
    .when(Boolean(control), (el) => el.child(div().flex_none().max_w_full().child(control)));
}

// A row of a card that holds anything (a list's row): the card's padding, nothing else.
export function cell(id) {
  return h_flex().id(id).w_full().min_h(52).px(16).py(12).gap(12).items_center();
}

// A state as a row of its card: reading (a spinner), empty (muted) or failed (red), as Machines'.
export function stateRow(t, id, kind, text, right) {
  return h_flex().id(id).w_full().min_h(52).px(16).py(12).gap(8).items_center()
    .when(kind === "reading", (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
    .child(div().flex_1().min_w(0).text_size(12).line_height("17px").text_color(kind === "error" ? t.blocked : t.muted).child(text))
    .when(Boolean(right), (el) => el.child(right));
}
