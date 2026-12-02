// mdpreview.js: Write | Preview for a box of Markdown, drawn the same way wherever text is written
// (the Open a pull request dialog's Description, the PR rules editor). Two pieces, no state of their
// own: the caller keeps its mode ("write" or "preview") and the text's sequence number (the
// TextView's id changes with its text, or it keeps drawing what it first parsed).
//
// - writePreviewToggle(): Files' Source | Preview control, 22px segments in a 1px border frame with
//   7px corners, the lit one on `selected` and medium weight.
// - markdownPreview(): the text as Markdown (gpui-base's TextView, as Files draws it) in a scrolling
//   box; only https links open, anything else is refused with its scheme (prdrafter.js previewLink).
//   A caller's own empty state goes in `note` (prdrafter.js previewState words it).
//
// A copy in another mod brings previewLink and PREVIEW_EMPTY with it (both pure), or passes its own
// onLink and emptyText.

import { div } from "gpui-kit";
import { h_flex, v_flex, TextView } from "gpui-base";
import { notify } from "herdr";
import { previewLink, PREVIEW_EMPTY } from "./prdrafter.js";

// The Write | Preview segments. mode: "write" or "preview"; onChange(mode, cx) on a press of the
// other one; disabled: dimmed and deaf. Ids: <idPrefix>-mode-write and <idPrefix>-mode-preview.
export function writePreviewToggle({ t, idPrefix, mode, onChange, disabled = false, tips = {} }) {
  const seg = (m, label, tip) => div().id(`${idPrefix}-mode-${m}`).h(22).px(8).flex().items_center().rounded(5).text_size(12)
    .text_color(mode === m ? t.foreground : t.muted).when(mode === m, (el) => el.bg(t.selected).font_medium())
    .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)).tooltip(tip))
    .on_click((_e, cx) => { if (!disabled && mode !== m) onChange(m, cx); })
    .child(label);
  return h_flex().flex_none().p(2).gap(1).rounded(7).border_1().border_color(t.border).when(disabled, (el) => el.opacity(0.5))
    .child(seg("write", "Write", tips.write ?? "Edit the text"))
    .child(seg("preview", "Preview", tips.preview ?? "The text as Markdown"));
}

// A link clicked in a preview: https in the browser, anything else refused with a word.
export function openPreviewLink(url, cx) {
  const l = previewLink(url);
  if (l.open) { cx.open_url(l.open); return; }
  notify({ title: "Only https links open from the preview", body: `This one starts with ${l.blocked}`, level: "info", timeout: 4000 });
}

// The preview box. id: the TextView's (change it with the text); scrollId: the scrolling box's,
// steady; note: shown in `dim` in place of the Markdown (a caller's own empty state), else emptyText
// when the text is blank; box(el): the frame, the one the text is written in (default: 9px corners,
// an `input` border on `background`).
export function markdownPreview({ t, id, text, emptyText = PREVIEW_EMPTY, note = null, box = null, scrollId = null, onLink = openPreviewLink }) {
  const s = String(text ?? "");
  const shown = note ?? (s.trim() ? null : emptyText);
  const frame = box ?? ((el) => el.rounded(9).border_1().border_color(t.input).bg(t.background).text_color(t.foreground));
  const inner = shown == null
    ? div().px(12).py(10).text_size(13).child(TextView.markdown(id, s).selectable(true).scrollable(false).on_link_click((url, cx) => onLink(url, cx)))
    : div().px(12).py(10).text_size(12.5).text_color(t.dim).child(shown);
  return frame(v_flex().id(scrollId ?? `${id}-scroll`).size_full().min_h(0).overflow_y_scrollbar().child(inner));
}
