// The names scripts/drive.mjs's stand-in has, taken from what Herdr offers mods (herdr.d.ts and gpui-kit.d.ts beside
// the app's own guide). A mod that uses a name that isn't here fails with that name, its file and line: add it here
// and to host.mjs or elements.mjs when Herdr has it.
const words = (s) => s.trim().split(/\s+/);

export const NAMES = {
  "gpui-kit": words("View div svg image PathBuilder"),
  "gpui-base": words(`h_flex v_flex Input InputState Textarea TextareaState Editor EditorState Popup TextView ScrollHandle
    VirtualListScrollHandle Scrollbar h_resizable v_resizable resizable_panel v_virtual_list h_virtual_list`),
  herdr: words(`exec hc home appHome checking readTextFile writeTextFile knownAgents pickFolder pickFiles playSound run machines
    spaces agents panes setAgentOrder terminals terminalRows focused layout layoutOptions layouts commands window setWindowTitle
    setBadge placement theme themes fonts updates presentUpdateNotes telemetry settings keys openOverlay closeOverlay notify
    props shared setShared nextCommand watchFolder`),
  "fs/promises": words("readFile writeFile readdir exists unlink rmdir mkdir"),
};

// What an element takes, by the kind of argument it needs.
export const COLORS = words("bg text_color text_bg border_color");
export const SLOTS = words("content trigger input decrement_button increment_button image fallback header footer panel");
export const STATE_STYLES = words("hover focus active");
export const HANDLERS = words(`on_click on_hover on_key_down on_key_up on_modifiers_changed on_mouse_move on_mouse_down_out
  on_scroll_wheel on_pinch on_drop on_size_change on_window_mouse_move on_resize on_change on_open_change on_dismiss
  on_confirm on_step on_item_click on_item_secondary_click on_link_click on_selection_change on_token_click on_token_hover`);
export const BUTTON_HANDLERS = words("on_mouse_down on_mouse_up on_window_mouse_up"); // (button, handler)
const SIZES = words(`w h size min_w min_h min_size max_w max_h max_size m mx my mt mb ml mr p px py pt pb pl pr gap gap_x gap_y
  top left right bottom inset`);
export const LENGTHS = words(`${SIZES.join(" ")} border border_t border_b border_l border_r border_x border_y rounded rounded_t
  rounded_b rounded_l rounded_r rounded_tl rounded_tr rounded_bl rounded_br text_size line_height flex_basis scroll_size`);
// Anything goes in, nothing is drawn from it (words() reads the few it needs by name).
export const OTHERS = words(`id key_context tooltip accessibility_label role aria_selected aria_level aria_active_descendant
  disabled selected checked pressed open default_open anchor mode opacity font_family font_weight flex_grow flex_shrink
  tab_index tab_stop drag_paths frames loop spin spring transition size_range viewport_from_layout with_item_to_measure_index
  selectable scrollable raw_html highlight_range token track_focus track_scroll content_focus_handle href value start
  indeterminate set_position axis overlay_closable keep_mounted open_delay close_delay mouse_button frame_budget
  absolute relative block hidden visible invisible flex flex_col flex_col_reverse flex_row flex_row_reverse flex_wrap
  flex_nowrap flex_wrap_reverse flex_1 flex_auto flex_none flex_initial grid italic not_italic underline line_through truncate
  text_left text_center text_right text_ellipsis text_ellipsis_start text_ellipsis_middle whitespace_normal whitespace_nowrap
  aspect_square border_dashed debug_red debug_green debug_blue`);
// Families of ready-made sizes and looks: gap_2, px_1p5, h_full, rounded_lg, text_sm, items_center, cursor_pointer …
export const FAMILIES = [
  new RegExp(`^(${SIZES.join("|")})_(neg_)?(\\d+(p5)?|px|full|auto|\\d+_\\d+)$`),
  /^border(_[trblxy])?_\d+$/, /^flex_(grow|shrink)_[01]$/, /^text_decoration_(none|solid|wavy|\d)$/,
  /^rounded(_[trbl]|_tl|_tr|_bl|_br)?_(none|xs|sm|md|lg|xl|2xl|3xl|full)$/, /^shadow_(none|2xs|xs|sm|md|lg|xl|2xl)$/,
  /^text_(xs|sm|base|lg|xl|2xl|3xl)$/, /^font_(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)$/,
  /^items_(start|end|center|baseline|stretch)$/, /^justify_(start|end|center|between|around|evenly)$/,
  /^content_(normal|start|end|center|between|around|evenly|stretch)$/, /^self_(start|end|center|baseline|stretch|flex_start|flex_end)$/,
  /^overflow(_[xy])?_(hidden|scroll|scrollbar)$/, /^(row|col)_(start|end|span)(_\w+)?$/,
  /^cursor_(default|pointer|text|move|not_allowed|copy|alias|no_drop|crosshair|context_menu|vertical_text|grab|grabbing|(col|row|n|e|s|w|ew|ns|nesw|nwse)_resize)$/,
];
