// "What needs me?" in the assistant's chat: the chip above the box, and the list on its answer. The switcher's store reads Needs you
// and answers (ws-switcher/assistchat.js); here its rows are drawn, and a press opens one as Needs you does.
import { shared, setShared } from "herdr";
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";

const ACT_KEY = "workspaces.notifications.act"; // the switcher's asks from a click (notif.js), shared with Needs you
export const NEEDS_ME = "What needs me?";       // the words the store answers without a model (assistchat.js)

export function openTarget(target, now = Date.now()) {
  const q = (Array.isArray(shared(ACT_KEY)) ? shared(ACT_KEY) : []).filter((x) => x && now - (x.at ?? 0) < 15000);
  setShared(ACT_KEY, [...q, { action: "open", target, from: "assistant", id: `${now}-an-${Math.random().toString(36).slice(2, 7)}`, at: now }].slice(-32));
}
export const needsMe = (t, off, go) => h_flex().pb(4).child(h_flex().id("chat-needs-me").h(26).px(11).flex_none().items_center().rounded(13).border_1().border_color(t.input).text_size(12)
  .text_color(off ? t.dim : t.muted).when(!off, (el) => el.cursor_pointer().hover((s) => s.border_color(t.accent).text_color(t.foreground)).on_click((_e, cx) => go(cx))).child(NEEDS_ME));

// inbox: { at, n, groups: [{ key, title, n, rows: [{ text, ws, target | url }] }], notes }; an older answer has only at and n.
export function needsList(t, id, inbox, { small }) {
  if (!Array.isArray(inbox.groups)) return small(`${id}-needs-old`, inbox.n === 1 ? "One thing did then." : `${inbox.n} things did then.`);
  const open = (r) => (cx) => { if (r.url) cx.open_url(r.url); else openTarget(r.target); };
  // Its words may take two lines, so not the page's own link, which never wraps.
  const press = (key, text, go) => div().id(key).min_w(0).text_size(12.5).text_color(t.accent).cursor_pointer().hover((s) => s.underline()).on_click((_e, cx) => go(cx)).child(text);
  return v_flex().id(`${id}-needs`).gap(10)
    .children(inbox.groups.map((g) => v_flex().id(`${id}-needs-${g.key}`).gap(4).child(small(`${id}-needs-${g.key}-head`, `${g.title} (${g.n})`))
      .children(g.rows.map((r, i) => v_flex().id(`${id}-needs-${g.key}-${i}-row`).min_w(0).child(press(`${id}-needs-${g.key}-${i}`, r.text, open(r))).when(Boolean(r.ws), (el) => el.child(small(`${id}-needs-${g.key}-${i}-ws`, r.ws)))))
      .when(g.n > g.rows.length, (el) => el.child(press(`${id}-needs-${g.key}-more`, `${g.n - g.rows.length} more in Needs you`, () => openTarget({ kind: "action", name: "ws-switcher.show/inbox" }))))))
    .children((inbox.notes ?? []).map((n, i) => small(`${id}-needs-note-${i}`, n)));
}
