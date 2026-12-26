// Herdr's elements for scripts/drive.mjs: built and refused as Herdr builds and refuses them, kept as a tree, never
// drawn. words() reads what a person would read off that tree; controls() lists what they could press or type in.
import { COLORS, SLOTS, STATE_STYLES, HANDLERS, BUTTON_HANDLERS, LENGTHS, OTHERS, FAMILIES } from "./names.mjs";

const kindOf = (v) => (v === null ? "null" : Array.isArray(v) ? "a list" : typeof v === "object" ? "an object" : typeof v === "undefined" ? "undefined" : `${typeof v} ${JSON.stringify(String(v)).slice(0, 40)}`);
const refuse = (msg) => { throw new TypeError(msg); };

// Any other name on an element is refused, naming it (a prototype under El's own, so known names cost nothing).
const known = new Set([...OTHERS, ...LENGTHS, ...COLORS]);
const unknown = new Proxy(Object.create(null), {
  get(_t, name, self) {
    if (typeof name === "symbol" || name === "then" || /[A-Z]|_$/.test(name)) return undefined;
    if (!known.has(name) && !FAMILIES.some((f) => f.test(name))) refuse(`an element has no "${name}" in the stand-in (scripts/drive/names.mjs lists what it has)`);
    return function (...args) { return this.style_(name, args); };
  },
  has: () => false,
});

export class El {
  constructor(kind, { id = null, state = null, source = null } = {}) {
    Object.assign(this, { kind_: kind, id_: id == null ? null : String(id), kids_: [], slots_: {}, on_: {}, is_: {}, state_: state, source_: source, parent_: null, used_: false });
  }
  style_(name, args) {
    if (COLORS.includes(name) && !/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(typeof args[0] === "string" ? args[0] : "")) refuse(`${name}(color) expects a color such as "#336699", not ${kindOf(args[0])}`);
    if (LENGTHS.includes(name)) {
      const v = args[0], ok = v === undefined ? /^(border|rounded)/.test(name) && !args.length : typeof v === "number" ? Number.isFinite(v) : typeof v === "string" && /^(auto|-?[\d.]+(px|rem|%))$/.test(v.trim());
      if (!ok) refuse(`${name}(length) expects a number of pixels or a length such as "50%", not ${kindOf(v)}`);
    }
    if (name === "tooltip" && typeof args[0] !== "string") refuse(`tooltip(text) expects words, not ${kindOf(args[0])}`);
    if ((name === "track_focus" || name === "track_scroll") && !args[0]?.handle_) refuse(`${name}(handle) expects a ${name === "track_focus" ? "handle from cx.focus_handle()" : "ScrollHandle"}, not ${kindOf(args[0])}`);
    this.is_[name] = args.length ? args[0] : true;
    return this;
  }
  id(v) { if (v == null) refuse(`id(name) expects a name, not ${kindOf(v)}`); if (!this.fixed_) this.id_ = String(v); return this; }
  take_(c, how) {
    if (c instanceof El) {
      if (c.used_) refuse("this element was already added to a parent; elements are single-use values");
      c.used_ = true; c.parent_ = this; return c;
    }
    if (c?.entity_) return c;
    if (how === "child" && ["string", "number", "boolean"].includes(typeof c)) return String(c);
    return refuse(how === "child" ? `child(value) expects an element, a string, or an entity from cx.new(Class, props), not ${kindOf(c)}` : `${how}(element) expects an element, not ${kindOf(c)}`);
  }
  child(c) { this.kids_.push(this.take_(c, "child")); return this; }
  children(list) {
    if (list == null || typeof list[Symbol.iterator] !== "function") refuse(`children(list) expects a list, not ${kindOf(list)}`);
    for (const c of list) this.kids_.push(this.take_(c, "child"));
    return this;
  }
  when(cond, branch) {
    if (!cond) return this; // Herdr takes anything true or false-like here
    return branch(this) ?? refuse("when(...) must return the element");
  }
  map(f) { return f(this); }
}
for (const s of SLOTS) El.prototype[s] = function (el) { this.slots_[s] = this.take_(el, s); return this; };
for (const s of STATE_STYLES) El.prototype[s] = function (f) { if (typeof f === "function") f(new El("style")); return this; };
let rows = false; // inside a virtual list's rows, where Herdr takes no handlers
const listen = (el, name, f) => {
  if (typeof f !== "function") refuse(`${name}(handler) expects a function, not ${kindOf(f)}`);
  if (rows) refuse(`${name} can't be used inside a virtual list's rows: use on_item_click on the list`);
  el.on_[name] = f;
  if (name === "on_click") el.at_ = new Error("on_click"); // where it was written, for the refusal in finish()
  return el;
};
for (const h of HANDLERS) El.prototype[h] = function (f) { return listen(this, h, f); };
for (const h of BUTTON_HANDLERS) El.prototype[h] = function (button, f) {
  if (!["left", "right", "middle", "back", "forward"].includes(button)) refuse(`${h}(button, handler) expects "left", "right" or "middle" first, not ${kindOf(button)}`);
  return listen(this, `${h}:${button}`, f);
};
El.prototype.on_action = function (action, f) { if (typeof action !== "string" || !action) refuse("on_action(action, handler) expects the action's name first"); return listen(this, `on_action:${action}`, this.on_[`on_action:${action}`] ?? f); }; // (one element, one action twice: the first is asked)
Object.setPrototypeOf(El.prototype, unknown);

// The makers a mod imports, except the retained states (host.mjs makes those: they need the run).
const fixed = (kind, id, more) => { if (id == null) refuse(`${kind} needs an id`); const e = new El(kind, { id, ...more }); e.fixed_ = true; return e; };
const field = (kind) => ({ new: (state) => { if (state?.kind_ !== kind) refuse(`${kind}.new(state) expects a ${kind}State, not ${kindOf(state)}`); return new El(kind, { state }); } });
const asset = (kind) => (path) => { if (typeof path !== "string" || !path) refuse(`${kind}(path) expects a file's path, not ${kindOf(path)}`); return new El(kind, { source: path }); };
const virtual = (kind) => (id, count, sizes, key, render) => { const e = fixed(kind, id, { source: { count, key, render } }); return e; };
export const makers = {
  div: () => new El("div"), h_flex: () => new El("h_flex"), v_flex: () => new El("v_flex"), svg: asset("svg"), image: asset("image"),
  Input: field("Input"), Textarea: field("Textarea"), Editor: field("Editor"),
  Popup: { new: (id, trigger) => { const e = fixed("Popup", id); e.slots_.trigger = e.take_(trigger, "Popup.new(id, trigger): trigger"); return e; } },
  TextView: { markdown: (id, t) => fixed("TextView", id, { source: String(t ?? "") }), html: (id, t) => fixed("TextView", id, { source: String(t ?? "").replace(/<[^>]+>/g, "") }) },
  Scrollbar: { new: (id) => fixed("Scrollbar", id), vertical: (id) => fixed("Scrollbar", id), horizontal: (id) => fixed("Scrollbar", id) },
  h_resizable: (id) => fixed("h_resizable", id), v_resizable: (id) => fixed("v_resizable", id), resizable_panel: () => new El("resizable_panel"),
  v_virtual_list: virtual("v_virtual_list"), h_virtual_list: virtual("h_virtual_list"),
};
// A drawn shape: window.paint_path(PathBuilder.fill()….build(), color). Refused as the engine refuses it; it reads as nothing.
const POINTS = { move_to: 2, line_to: 2, curve_to: 4, cubic_bezier_to: 6, arc_to: 7 };
const pathOf = (fill) => {
  const steps = [], b = {};
  const spot = (v, what) => { if (!Number.isFinite(v) && !(typeof v === "string" && /^-?(\d+(\.\d*)?|\.\d+)%$/.test(v))) refuse(`${what} must be a finite pixel number or percentage string, not ${kindOf(v)}`); };
  for (const [name, n] of Object.entries(POINTS)) b[name] = (...a) => {
    if (a.length < n) refuse(`${name} expects at least ${n} argument(s)`);
    if (name === "arc_to" && !Number.isFinite(a[2])) refuse("arc rotation must be finite");
    for (const v of name === "arc_to" ? [a[0], a[1], a[5], a[6]] : a.slice(0, n)) spot(v, `${name} coordinate`);
    steps.push([name, ...a]);
    return b;
  };
  b.close = () => { steps.push(["close"]); return b; };
  b.dash_array = (list) => {
    if (fill) refuse("dash_array is only available on stroke paths");
    if (!Array.isArray(list) || list.some((v) => !Number.isFinite(v) || v <= 0)) refuse("dash_array(values) expects positive finite pixel numbers");
    steps.push(["dash_array", ...list]);
    return b;
  };
  b.add_polygon = (points, closed = true) => {
    if (!Array.isArray(points) || !points.length) refuse("add_polygon(points) expects a non-empty array");
    points.forEach((p, i) => { if (!Array.isArray(p) || p.length < 2) refuse("each polygon point must be [x, y]"); b[i ? "line_to" : "move_to"](p[0], p[1]); });
    return closed ? b.close() : b;
  };
  b.build = () => Object.freeze({ path_: Object.freeze(steps.slice()) });
  return b;
};
makers.PathBuilder = { fill: () => pathOf(true), stroke: (width) => { if (!Number.isFinite(width) || width <= 0) refuse("stroke width must be a finite positive number"); return pathOf(false); } };
export const paintPath = (path) => { if (!path?.path_) refuse("window.paint_path(path, background) expects a Path built by PathBuilder"); return new El("path", { source: path.path_ }); };
const LIST_ROWS = 60; // the rows of a virtual list that are drawn, as a tall window shows

// A drawn view's tree, ready to read: its virtual lists' rows made, its entities' own trees in place. draw(entity) is its tree.
export function finish(root, draw) {
  const go = (el) => {
    if (el.on_.on_click && el.id_ == null && !idle(el.on_.on_click)) throw Object.assign(new Error(`something that can be pressed has no id ("${words(el).slice(0, 60)}"): give it .id("…"). Herdr would know it only by its place, which moves, and nothing here could name it`), { stack: el.at_.stack });
    if (el.kind_.endsWith("virtual_list")) {
      const { count, key, render } = el.source_, end = Math.min(count, LIST_ROWS);
      rows = true;
      try { el.kids_ = [...render({ start: 0, end })].map((r, i) => { const row = r instanceof El ? r : new El("div").child(r); row.parent_ = el; row.row_ = { key: String(key(i)), index: i }; return row; }); } finally { rows = false; }
      if (end < count) el.kids_.push(`(${count - end} more rows below)`);
    }
    el.kids_ = el.kids_.map((k) => { if (!k?.entity_) return k; const t = draw(k); if (t instanceof El) t.parent_ = el; return t; });
    for (const k of [...Object.values(el.slots_), ...el.kids_]) if (k instanceof El) go(k);
  };
  if (root instanceof El) go(root);
  return root;
}

const hidden = (el) => el.is_.hidden || (el.is_.invisible && !el.is_.visible) || el.is_.opacity === 0;
const parts = (el) => (el.slots_.trigger ? [el.slots_.trigger] : []).concat(el.kids_, Object.entries(el.slots_).filter(([k]) => k !== "trigger").map(([, v]) => v));
export function* walk(el) { if (!(el instanceof El) || hidden(el)) return; yield el; for (const k of parts(el)) yield* walk(k); }

export const isRow = (el) => Boolean((el.kind_ === "h_flex" || el.kind_ === "h_resizable" || el.is_.flex || el.is_.flex_row) && !el.is_.flex_col);
// The words of an element as lines: a row's parts side by side, anything else one under the other.
export function lines(el) {
  if (!(el instanceof El)) return String(el).split("\n").map((l) => l.trimEnd()).filter((l) => l.trim());
  if (hidden(el)) return [];
  if (el.kind_ === "TextView") return el.source_.split("\n").filter((l) => l.trim());
  if (el.state_) { const v = el.state_.value(); return v ? (el.kind_ === "Input" ? [`[${v}]`] : v.split("\n").map((l) => `| ${l}`)) : el.state_.placeholder_ ? [`[${el.state_.placeholder_}]`] : ["[ ]"]; }
  if (Array.isArray(el.is_.frames)) return [String(el.is_.frames[0])];
  const row = isRow(el);
  const all = parts(el).map(lines).filter((l) => l.length);
  if (!row) return all.flat();
  const out = [];
  for (const l of all) {
    if (l.length === 1 && out.length && !out.at(-1).block && out.at(-1).text.length + l[0].length < 160) out.at(-1).text += `  ${l[0]}`;
    else for (const [i, text] of l.entries()) out.push({ text, block: l.length > 1 && i < l.length });
  }
  return out.map((o) => o.text);
}
export const words = (el) => lines(el).join(" ").replace(/\s+/g, " ").trim();

// A handler that only keeps the press to itself does nothing a person would notice.
const idle = (f) => /^(async\s*)?\(?[^()]*\)?\s*=>\s*\{?\s*(\w+\??\.stop_propagation\(\);?)?\s*\}?$/.test(String(f).trim());
export const pressHandler = (el) => {
  for (const h of ["on_click", "on_mouse_down:left", "on_mouse_up:left"]) if (el.on_[h] && !idle(el.on_[h])) return el.on_[h];
  return null;
};
const holds = (el) => { for (const e of walk(el)) if (e !== el && (e.state_ || pressHandler(e))) return true; return false; };
// What can be pressed or typed in: { id, kind, words, tip, el }. An id drawn twice gets "#2" on its second. nameOf(state)
// names a text box with no id of its own by the field the mod keeps it in.
export function controls(root, nameOf) {
  const out = [], seen = new Map();
  const add = (id, kind, el, more = {}) => {
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    out.push({ id: n > 1 ? `${id}#${n}` : id, kind, words: kind === "text box" ? (el.state_.value() || el.state_.placeholder_ || "").replace(/\s+/g, " ").slice(0, 80) : words(el).slice(0, 80), tip: String(el.is_.tooltip ?? el.is_.accessibility_label ?? "").replace(/\s*\n\s*/g, " · ") || null, off: Boolean(el.is_.disabled), el, ...more });
  };
  for (const el of walk(root)) {
    if (el.state_) add(el.id_ ?? nameOf(el.state_) ?? "text", "text box", el);
    else if (el.row_ && el.parent_?.on_.on_item_click) add(`${el.parent_.id_}:${el.row_.key}`, "row", el);
    else if (pressHandler(el)) {
      // A part of the screen that only follows the mouse (a drop, a click beside something) isn't a control of its own.
      if ((!el.on_.on_click || idle(el.on_.on_click)) && holds(el)) continue;
      if (el.id_ == null) continue; // it only follows the mouse (a drag's start): a click with no id was refused as it was drawn
      add(el.id_, "button", el);
    }
  }
  return out;
}
