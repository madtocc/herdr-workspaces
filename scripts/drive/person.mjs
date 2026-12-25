// What a person does to the screens a mod has drawn: finds a control, presses it, types, uses a key. The stand-in
// (host.mjs) and the driver in the sandbox's window (window.mjs) both are one, so a press means the same in both. Plain
// JavaScript with nothing of Node's, since the second runs in Herdr's own engine.
//
// Whoever extends it has: views [{ main, overlay: { id, kind }, tree, inst, mod, closed }], errors, bindings (cx.bind_keys'),
// short(text), brief(view, phase, doing, fn(cx)), draw(), closeView(view), closeOverlay(id),
// keys() (Herdr's keys.json, as a mod gets it), herdrs(name) (a command of Herdr's, by a key).
import { El, controls, lines, walk } from "./elements.mjs";

export class Person {
  constructor() { this.focus = null; this.step = 0; this.stopped = false; }
  focusOn(x) {
    if (this.focus === x) return;
    const was = this.focus;
    this.focus = x;
    was?.fire?.("blur");
    x?.fire?.("focus");
  }
  // What's on the screen: the driven view, or the dialogs over it; the top one last.
  shown() { return this.views.filter((v) => v.main || v.overlay).filter((v) => v.tree); }
  covered(v) { const all = this.shown(), i = all.indexOf(v); return all.slice(i + 1).some((x) => x.overlay?.kind === "dialog"); }
  // An id with the run's home in it is shown, and taken, with "~".
  controls(v) { return controls(v.tree, (state) => fieldName(v.inst, state)).map((c) => ({ ...c, id: this.short(c.id) })); }
  // What's on the screen, to print or compare: each view's words and controls, the bottom one first.
  painted() { return this.shown().map((v) => ({ mod: v.mod, main: Boolean(v.main), kind: v.overlay?.kind ?? null, covered: this.covered(v), lines: lines(v.tree).map((l) => this.short(l)), controls: this.controls(v).map(({ el: _el, ...c }) => c) })); }
  // The control an id names, in the top view that has it.
  find(name) {
    const id = this.short(name);
    for (const v of this.shown().reverse()) {
      if (this.covered(v)) continue;
      const c = this.controls(v).find((x) => x.id === id);
      if (c) return { view: v, ...c };
    }
    return null;
  }
  ids() { return this.shown().filter((v) => !this.covered(v)).reverse().flatMap((v) => this.controls(v).filter((c) => !c.off).map((c) => c.id)); }
  // One event from an element up to its view's root, until a handler stops it.
  // (only: that element alone.)
  bubble(view, el, name, ev, only = false) {
    this.stopped = false;
    let any = false;
    for (let e = el; e && !this.stopped; e = only ? null : e.parent_) {
      const f = e.on_[name];
      if (!f || (name === "on_click" && e.is_.disabled)) continue;
      any = true;
      if (name.startsWith("on_action:")) this.stopped = true;
      this.brief(view, "event", `${name.split(":")[0]} on ${e.id_ ? `"${e.id_}"` : "an element"}`, (cx) => f(name === "on_click" ? ev : { ...ev, bounds: this.box(e) }, cx));
      if (this.errors.length) break;
    }
    return any;
  }
  box(el) { const w = typeof el.is_.w === "number" ? el.is_.w : 120, h = typeof el.is_.h === "number" ? el.is_.h : 28; return { x: 200, y: 200, width: w, height: h }; }
  // (count: a double click is a whole press, its click with it, and then a second one that says it's the second.)
  async press(id, button = "left", count = 1) {
    for (let n = 1; n <= count; n++) {
      const r = await this.once(id, button, n);
      if (r !== "ok" || this.errors.length) return n > 1 && !r ? "ok" : r;
      if (n < count) await this.draw();
    }
    return "ok";
  }
  async once(id, button, count) {
    const at = this.find(id), mods = { cmd: false, ctrl: false, alt: false, shift: false, platform: false, control: false, function: false };
    if (!at || at.off) return at ? "off" : null;
    if (count === 1) this.step++;
    const { view } = at;
    const ev = { button, click_count: count, position: { x: 210, y: 210 }, local_position: { x: 10, y: 10 }, modifiers: mods };
    // A popup closes on a press beside it.
    for (const v of this.shown().slice(this.shown().indexOf(view) + 1)) if (v.overlay?.kind === "popup") this.closeView(v);
    const path = new Set();
    for (let e = at.el; e; e = e.parent_) path.add(e);
    const inside = new Set(walk(at.el));
    for (const v of this.shown()) for (const e of walk(v.tree)) if (e.on_.on_mouse_down_out && !path.has(e) && !inside.has(e)) this.brief(v, "event", "on_mouse_down_out", (cx) => e.on_.on_mouse_down_out(ev, cx));
    // From the control outwards, each element's own on_mouse_down and then its focus, as gpui does: a handler that stops
    // the press keeps the keyboard where it was, and the first one that takes the keyboard is the only one.
    let taken = false;
    this.stopped = false;
    for (let e = at.el; e && !this.stopped && !this.errors.length; e = e.parent_) {
      this.bubble(view, e, `on_mouse_down:${button}`, ev, true);
      const to = e.state_ ?? e.is_.track_focus;
      if (to && !taken && !this.stopped) { this.focusOn(to); taken = true; }
    }
    // A left press nobody stopped, where nothing takes the keyboard, takes it from what had it (Herdr's root does).
    if (button === "left" && !taken && !this.stopped) this.focusOn(null);
    await this.draw();
    // It's drawn again between the press and its release, as in the window: the release goes to what has the id now.
    const now = view.closed ? null : this.find(id);
    if (now && !this.errors.length) {
      this.bubble(view, now.el, `on_mouse_up:${button}`, ev);
      for (const v of this.shown()) for (const e of walk(v.tree)) if (e.on_[`on_window_mouse_up:${button}`]) this.brief(v, "event", "on_window_mouse_up", (cx) => e.on_[`on_window_mouse_up:${button}`](ev, cx));
      if (button === "left" && !this.errors.length) {
        if (now.kind === "row") { const list = now.el.parent_; this.brief(view, "event", `on_item_click on "${list.id_}"`, (cx) => list.on_.on_item_click({ key: now.el.row_.key, index: now.el.row_.index, click_count: count, modifiers: mods }, cx)); }
        else this.bubble(view, now.el, "on_click", { click_count: count, modifiers: mods, position: ev.position });
      }
    }
    return "ok";
  }
  type(id, text) {
    const at = this.find(id) ?? this.box1(id);
    if (!at) return null;
    if (at.kind !== "text box") return "button";
    this.step++;
    this.focusOn(at.el.state_);
    at.el.state_.type_(text);
    return "ok";
  }
  // A text box is also known by the id of what's drawn around it, when it's the only one in there.
  box1(id) {
    for (const v of this.shown().reverse()) {
      if (this.covered(v)) continue;
      const all = this.controls(v).filter((c) => { if (c.kind !== "text box") return false; for (let e = c.el; e; e = e.parent_) if (this.short(e.id_) === this.short(id)) return true; return false; });
      if (all.length === 1) return { view: v, ...all[0] };
    }
    return null;
  }
  // The dialog or popup on top: it has the keyboard while it's open, itself when nothing inside took it.
  modal() { return this.shown().findLast((v) => v.overlay && ["dialog", "popup"].includes(v.overlay.kind) && !v.closed) ?? null; }
  // An action, from where the keyboard is, outwards. A mod's on_action ends it, also without stop_propagation(), unless
  // it says propagate(). One that nobody ends is Herdr's: it closes the top dialog, else its tab or pane, else runs it.
  action(view, el, name) {
    if (el && this.bubble(view, el, `on_action:${name}`, { action: name }) && this.stopped) return;
    const top = ["overlay.close", "tab.close", "pane.close"].includes(name) ? this.modal() : null;
    if (top) this.closeOverlay(top.overlay.id); else if (name !== "overlay.close") this.herdrs(name);
  }
  // What Herdr itself does with a key: Esc in a dialog or popup (not in a window, nor in one with a layout of its own),
  // and the keys that close a tab or a pane, as keys.json has them. (Its other keys aren't pressed for it.)
  bound(keystroke, view) {
    if (keystroke === "escape") return view.overlay && ["dialog", "popup"].includes(view.overlay.kind) && !view.overlay.layout ? "overlay.close" : null;
    const own = this.keys().filter((b) => /^(global$|layout:)/.test(b.section ?? "global")), all = own.length ? own : [{ keys: "cmd-w", action: "tab.close" }, { keys: "cmd-shift-w", action: "pane.close" }];
    const is = all.findLast((b) => typeof b.keys === "string" && chord(b.keys) === chord(keystroke))?.action;
    return ["tab.close", "pane.close"].includes(is) ? is : null;
  }
  // A key, where the keyboard is: the focused text box or element, else the dialog on top itself, else the view's own (as
  // after a click on it). A key that's bound to an action is that action, and no on_key_down hears it.
  key(name) {
    this.step++;
    const all = String(name).toLowerCase().split("-"), key = all.pop() || "-", has = (...k) => k.some((x) => all.includes(x));
    const modifiers = { cmd: has("cmd", "platform"), platform: has("cmd", "platform"), ctrl: has("ctrl"), control: has("ctrl"), alt: has("alt", "option"), shift: has("shift"), function: has("fn") };
    const ev = { key, keystroke: [modifiers.ctrl && "ctrl", modifiers.alt && "alt", modifiers.shift && "shift", modifiers.cmd && "cmd", key].filter(Boolean).join("-"), modifiers, is_held: false, ...(key.length === 1 && !modifiers.cmd && !modifiers.ctrl ? { key_char: modifiers.shift ? key.toUpperCase() : key } : key === "space" ? { key_char: " " } : {}) };
    let view = null, el = null;
    for (const v of this.shown().reverse()) { el = [...walk(v.tree)].find((e) => this.focus && (e.state_ === this.focus || e.is_.track_focus === this.focus)); if (el) { view = v; break; } }
    if (!view && (view = this.modal())) el = null;
    else if (!view) {
      view = this.shown().at(-1);
      el = view && ([...walk(view.tree)].find((e) => e.is_.track_focus) ?? [...walk(view.tree)].find((e) => e.on_.on_key_down) ?? view.tree);
      if (el?.is_.track_focus) this.focusOn(el.is_.track_focus);
    }
    if (!view) return "nothing";
    // A key bound with cx.bind_keys goes to the element that takes its action.
    const contexts = new Set(["Input"].filter(() => el?.state_));
    for (let e = el; e; e = e.parent_) if (e.is_.key_context) contexts.add(e.is_.key_context);
    const bound = this.bindings.filter((b) => chord(b.keystroke) === chord(ev.keystroke) && (b.context ?? "").split(/\s*(?:>|&&)\s*/).filter(Boolean).every((c) => contexts.has(c)));
    const does = bound[0]?.action ?? this.bound(ev.keystroke, view);
    if (does) { this.action(view, el, does); return "ok"; }
    if (!el) return "nothing";
    // Enter is the text box's own key. One line lets it through to the elements around it; more lines take it, as a new
    // line. Either way the box then says "submit": once the key is done with, so also when a handler stopped it.
    const s = el.state_, enter = s && key === "enter" && !modifiers.ctrl && !modifiers.alt && !(modifiers.cmd && modifiers.shift);
    let took = false;
    if (enter && s.kind_ !== "Input") { this.stopped = true; s.enter_(); took = true; } else took = this.bubble(view, el, "on_key_down", ev);
    const stopped = this.stopped;
    if (enter) took = s.fire("submit", { secondary: modifiers.cmd, shift: modifiers.shift }) || took;
    this.stopped = stopped;
    return took ? "ok" : "nothing";
  }
}

// "shift-cmd-w" and "cmd-shift-w" are one.
const chord = (k) => { const s = String(k).toLowerCase().replace("secondary-", "cmd-"), key = s.at(-1) === "-" ? "-" : s.split("-").at(-1); return [...s.slice(0, s.length - key.length).split("-").filter(Boolean).sort(), key].join("-"); };

// A text box with no id goes by the field its mod keeps it in: this.query -> "query", this.boxes.name -> "boxes.name".
function fieldName(inst, state) {
  const own = (o) => (o instanceof Map ? [...o.entries()] : o && typeof o === "object" && !Array.isArray(o) ? Object.entries(o) : []);
  for (const [k, v] of own(inst)) if (v === state) return k;
  for (const [k, v] of own(inst)) if (v && typeof v === "object" && !(v instanceof El)) for (const [k2, v2] of own(v)) if (v2 === state) return `${k}.${k2}`;
  for (const [k, v] of own(inst)) if (v && typeof v === "object") for (const [k2, v2] of own(v)) if (v2 && typeof v2 === "object") for (const [, v3] of own(v2)) if (v3 === state) return `${k}.${k2}`;
  return null;
}
