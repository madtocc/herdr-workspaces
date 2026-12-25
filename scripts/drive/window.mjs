// The driver inside the sandbox's window: what `sandbox.sh drive` puts between the sandbox's copies of the mods and Herdr
// (sandbox.mjs writes it there, in no other place). The mods run in Herdr's own engine and are drawn by it; this keeps a
// tree of what they describe beside it, so a control is found, pressed and printed exactly as in the stand-in
// (person.mjs, elements.mjs). It takes its orders from a file and answers in another.
//
// What a mod asks for is done here, since the sandbox is made for it (its files, its repos, its windows), save what would
// reach the person or the world, which is listed and held back: see HELD here and the programs in sandbox.mjs.
import { El } from "./elements.mjs";

import { Person } from "./person.mjs";

const VALUES = ["tooltip", "accessibility_label", "disabled", "hidden", "invisible", "visible", "opacity", "flex", "flex_col", "flex_row", "frames", "w", "h", "track_focus", "key_context"];
const HANDLERS = ["on_click", "on_hover", "on_key_down", "on_key_up", "on_mouse_move", "on_mouse_down_out", "on_scroll_wheel", "on_drop", "on_size_change", "on_window_mouse_move", "on_resize", "on_change", "on_item_click", "on_link_click", "on_selection_change", "on_token_click", "on_modifiers_changed"];
const NAMED = ["on_mouse_down", "on_mouse_up", "on_window_mouse_up", "on_action"];
const SLOTS = ["content", "trigger", "input", "image", "fallback", "header", "footer", "panel"];
// Herdr's commands that are done; any other is only listed. One that would start an agent never is.
const DONE = /^(layout\.|overlay\.|mod\.open$|ws-[a-z-]+\.|space\.(select|new|close|rename|next|prev)$|tab\.(select|new|close|rename|next|prev)$|pane\.)/;
export const AGENT = /^(claude|codex|agy|antigravity|pi|opencode|gemini|grok|copilot|cursor-agent|amp|droid|herdr-ws-agent)$/;
const startsAgent = (args) => (args?.argv ?? []).some((w) => AGENT.test(String(w).split("/").pop()));
// A mod's file with its imports of Herdr's modules led through the driver's: its lines stay where they are.
export const patched = (text) => text.replace(/^(\s*(?:import|export)\b[^;"']*?from\s*)"(gpui-kit|gpui-base|herdr|fs\/promises)"/gm, (_m, a, name) => `${a}"./ws-drive-${{ "gpui-kit": "kit", "gpui-base": "kit", herdr: "herdr", "fs/promises": "fs" }[name]}.js"`);
const copy = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

export class Driver extends Person {
  constructor(cfg) {
    super();
    Object.assign(this, { cfg, home: cfg.home, views: [], errors: [], asks: [], bindings: [], pending: new Map(), seq: 0, frame: 0, last: 0, clipboard: "", mods: {}, current: null, task: null });
  }
  short(s) { return String(s).split(this.cfg.real).join("~").split(this.home).join("~"); }

  // --- the elements, noted as they're described --------------------------------------------------------------------
  note(real, kind, more) { this.patch(real); real.s_ = new El(kind, more); return real; }
  // Every element of Herdr's shares one prototype: the calls that say what's there and what it does are noted on it.
  patch(real) {
    const p = Object.getPrototypeOf(real), d = this;
    if (p.driven_ === d) return;
    p.driven_ = d;
    const over = (name, f) => { const was = p[name].was_ ?? p[name], now = function (...a) { return this.s_ ? f.call(this, this.s_, was, a) : was.apply(this, a); }; now.was_ = was; p[name] = now; };
    const kid = (s, c) => { if (c?.s_) { c.s_.parent_ = s; return c.s_; } return ["string", "number", "boolean"].includes(typeof c) ? String(c) : null; };
    over("child", function (s, was, [c]) { const k = kid(s, c); if (k !== null) s.kids_.push(k); return was.call(this, c); });
    over("children", function (s, was, [l]) { const all = [...l]; for (const c of all) { const k = kid(s, c); if (k !== null) s.kids_.push(k); } return was.call(this, all); });
    over("id", function (s, was, a) { if (!s.fixed_) s.id_ = String(a[0]); return was.apply(this, a); });
    for (const n of VALUES) if (p[n]) over(n, function (s, was, a) { s.is_[n] = a.length ? a[0] : true; return was.apply(this, a); });
    for (const n of SLOTS) if (p[n]) over(n, function (s, was, a) { const k = kid(s, a[0]); if (k !== null) s.slots_[n] = k; return was.apply(this, a); });
    // Herdr calls some handlers itself (a size), with a cx of its own: the mod gets one that holds back what's held.
    const given = (v, f) => (ev, cx) => f(ev, d.cx(v, cx));
    for (const n of HANDLERS) if (p[n]) over(n, function (s, was, [f]) { s.on_[n] = f; return was.call(this, given(d.current, f)); });
    for (const n of NAMED) if (p[n]) over(n, function (s, was, [b, f]) { if (n !== "on_action" || !s.on_[`${n}:${b}`]) s.on_[`${n}:${b}`] = f; return was.call(this, b, given(d.current, f)); });
  }
  kit(K, B) {
    const d = this, one = (kind, make) => (...a) => d.note(make(...a), kind);
    const fixed = (kind, make, more = () => ({})) => (id, ...a) => { const e = d.note(make(id, ...a), kind, { id, ...more(...a) }); e.s_.fixed_ = true; return e; };
    const field = (kind) => ({ new: (state) => d.note(B[kind].new(state), kind, { state }) });
    const list = (kind) => (id, count, sizes, key, render) => {
      const v = d.current;
      let e = null;
      const rows = (range, cx) => { const was = d.current; d.current = v; try { const l = render(range, d.cx(v, cx)); const s = e?.s_; if (s) { s.kids_ = l.map((r, i) => { const at = range.start + i, k = r?.s_ ?? new El("div"); k.parent_ = s; k.row_ = { key: String(key(at)), index: at }; return k; }); if (range.end < count) s.kids_.push(`(${count - range.end} more rows below)`); } return l; } finally { d.current = was; } };
      e = d.note(B[kind](id, count, sizes, key, rows), "div", { id });
      return e;
    };
    return {
      View: this.view(K.View), div: one("div", K.div), h_flex: one("h_flex", B.h_flex), v_flex: one("v_flex", B.v_flex),
      svg: (p) => d.note(K.svg(p), "svg", { source: p }), image: (p) => d.note(K.image(p), "image", { source: p }),
      Input: field("Input"), Textarea: field("Textarea"), Editor: field("Editor"), InputState: this.state("Input", B.InputState), TextareaState: this.state("Textarea", B.TextareaState), EditorState: this.state("Editor", B.EditorState),
      Popup: { new: (id, t) => { const e = d.note(B.Popup.new(id, t), "Popup", { id }); if (t?.s_) { t.s_.parent_ = e.s_; e.s_.slots_.trigger = t.s_; } return e; } },
      TextView: { markdown: fixed("TextView", B.TextView.markdown, (t) => ({ source: String(t ?? "") })), html: fixed("TextView", B.TextView.html, (t) => ({ source: String(t ?? "").replace(/<[^>]+>/g, "") })) },
      Scrollbar: { new: fixed("Scrollbar", B.Scrollbar.new), vertical: fixed("Scrollbar", B.Scrollbar.vertical), horizontal: fixed("Scrollbar", B.Scrollbar.horizontal) },
      h_resizable: fixed("h_resizable", B.h_resizable), v_resizable: fixed("v_resizable", B.v_resizable), resizable_panel: one("resizable_panel", B.resizable_panel),
      v_virtual_list: list("v_virtual_list"), h_virtual_list: list("h_virtual_list"),
    };
  }
  // A text state, with what a person's typing sends its mod: Herdr sends nothing itself in a window that isn't in front.
  state(kind, Real) {
    const d = this;
    return { new: (o) => {
      const real = Real.new(o), on = {}, v = d.current;
      const s = Object.assign({}, real, {
        kind_: kind, placeholder_: o?.placeholder ?? "",
        on: (e, f) => { (on[e] ??= []).push(f); return real.on(e, (ev, cx) => f(ev, d.cx(v, cx))); },
        fire: (e, ev = {}) => { for (const f of on[e] ?? []) d.brief(v, "event", `${kind} ${e}`, (cx) => f(ev, cx)); return (on[e] ?? []).length > 0; },
        type_: (t) => { const n = String(t).length; real.set_value(String(t)); real.set_selected_range({ start: n, end: n }); s.fire("change"); }, // typed: the cursor is after it
        enter_: () => { real.replace("\n"); s.fire("change"); },
        focus: () => { d.focusOn(s); real.focus(); }, blur: () => { if (d.focus === s) d.focusOn(null); real.blur(); },
      });
      return s;
    } };
  }

  // --- the views ---------------------------------------------------------------------------------------------------
  view(Real) {
    const d = this;
    return (mod, props) => class View extends Real {
      constructor(...a) {
        super(...a);
        const p = copy(props()), v = { mod, inst: this, props: p, key: JSON.stringify(p), overlay: p?.overlay ? { id: p.overlay, kind: d.opened?.[p.overlay]?.kind ?? "dialog", layout: d.opened?.[p.overlay]?.layout } : null, tree: null, dirty: true };
        // A copy that's made again (its file changed) takes the old one's place.
        for (const x of d.views) if (x.mod === mod && x.key === v.key) x.closed = true;
        d.views = d.views.filter((x) => !x.closed);
        d.views.push(v);
        if (["dialog", "popup"].includes(v.overlay?.kind) && mod !== "ws-toast") d.focusOn(null); // as Herdr does: the dialog has the keyboard first
        const init = this.init, render = this.render, close = this.close;
        this.init = (props_, cx) => { v.cx = cx; if (mod === "ws-switcher" && !p) d.listen(v, cx); d.serve(v, cx); return d.within(v, "init()", () => init?.call(this, props_, d.cx(v, cx))); };
        this.render = (cx) => {
          const t = d.within(v, "drawing it", () => render.call(this, d.cx(v, cx)));
          v.tree = t?.s_ ?? null; v.dirty = false; v.frame = ++d.frame;
          return t;
        };
        this.close = (cx) => { v.closed = true; d.views = d.views.filter((x) => x !== v); return close ? d.within(v, "close()", () => close.call(this, d.cx(v, cx))) : undefined; };
      }
    };
  }
  within(v, doing, f) {
    const was = this.current;
    this.current = v;
    try { const r = f(); if (typeof r?.then === "function") r.then(null, (e) => this.fail(e, v, doing)); return r; } catch (e) { this.fail(e, v, doing); throw e; } finally { this.current = was; }
  }
  fail(e, v, doing) {
    const at = /([\w./-]+\/mods\/)?(ws-[\w-]+\/[\w./-]+\.js):(\d+)/.exec(String(e?.stack ?? ""));
    this.errors.push({ mod: v?.mod ?? null, doing, message: String(e?.message ?? e), at: at ? `mods/${at[2]}:${at[3]}` : String(e?.stack ?? "").split("\n")[0].trim() });
  }
  // (mod: who waits. The window has every mod in it; a step waits for its own screen's, and for the switcher's.)
  waits(what, p, mod = this.current?.mod ?? null) { const k = ++this.seq; this.pending.set(k, { what, mod, view: this.current, at: Date.now() }); const end = () => { this.pending.delete(k); }; p.then(end, end); return p; }
  cx(v, raw) {
    const d = this, c = (f, doing) => (r) => d.within(v, doing, () => f(d.cx(v, r)));
    if (raw?.driven_) return raw;
    return {
      driven_: true, theme: () => raw.theme(), phase: () => raw.phase?.() ?? "none",
      notify: (e) => { v.dirty = true; return e === undefined ? raw.notify() : raw.notify(e); },
      stop_propagation: () => { d.stopped = true; try { raw.stop_propagation(); } catch { /* no event of Herdr's own is under way */ } },
      propagate: () => { d.stopped = false; try { raw.propagate(); } catch { /* the same */ } },
      open_url: (u) => { d.ask("open", String(u), { held: true }); },
      write_to_clipboard: (t) => { d.clipboard = String(t); d.ask("copy", String(t).replace(/\s+/g, " ").slice(0, 160), { held: true }); },
      read_from_clipboard: () => d.clipboard,
      focus_handle: () => { const h = raw.focus_handle(), go = h.focus; h.handle_ = true; h.focus = () => { d.focusOn(h); go(); }; h.is_focused = () => d.focus === h; return h; },
      bind_keys: (l) => { d.bindings.push(...l); return raw.bind_keys(l); },
      new: (C, p) => raw.new(C, p),
      spawn: (f, o) => raw.spawn((r) => d.within(v, "cx.spawn", () => f(d.cx(v, r))), o),
      sleep: (ms) => d.waits(`cx.sleep(${ms})`, raw.sleep(ms), v.mod),
      timer: { after: (ms, f, o) => raw.timer.after(ms, c(f, "cx.timer.after"), o), every: (ms, f, o) => raw.timer.every(ms, c(f, "cx.timer.every"), o) },
    };
  }

  // --- what a mod asks for -------------------------------------------------------------------------------------------
  ask(kind, text, more = {}) { const a = { kind, text: this.short(text), mod: this.mod ?? this.current?.mod ?? null, step: this.step, ...more }; this.mod = null; this.asks.push(a); return a; }
  herdr(H, mod) {
    this.H = H;
    this.drop(mod);
    // (by: whose call it is, also after an await, where nothing else says.)
    const d = this, tell = (...a) => { this.mod = mod; return this.ask(...a); }, answer = (r) => Promise.resolve({ stdout: "", stderr: "", code: 0, ...r });
    const exec = (cmd, args = [], o) => {
      const a = tell("exec", "", { cmd, args: copy(args), cwd: d.short(o?.cwd ?? d.home) }), line = [String(cmd).split("/").pop(), ...args].join(" ");
      const known = Object.keys(d.cfg.programs).find((k) => line === k || line.startsWith(`${k} `) || (cmd === "env" && args.some((w) => String(w).split("/").pop() === k)));
      if (known) { const r = d.cfg.programs[known]; a.answered = r.code ?? 0; a.held = true; return answer(r); }
      if (/(^|\/)herdr-app$/.test(cmd) && args[0] === "do") { let p = {}; try { p = JSON.parse(args[2] ?? "{}"); } catch { /* its own words */ } if (startsAgent(p) || !DONE.test(args[1])) { a.answered = 0; a.held = true; return answer({ stdout: "{}\n" }); } }
      // Every other program by a small script of the sandbox's, which puts its held ones before the real ones on the PATH.
      return d.waits(line.slice(0, 160), H.exec(d.cfg.run, [cmd, ...args], o), mod).then((r) => { a.answered = r.code; return r; }, (e) => { a.answered = null; a.note = String(e?.message ?? e); throw e; });
    };
    const run = (name, args = {}) => {
      const held = !DONE.test(name) || startsAgent(args);
      tell("run", `${name}${args && Object.keys(args).length ? ` ${JSON.stringify(args)}` : ""}`, { name, args: copy(args), held });
      if (name === "overlay.close") d.gone(args?.id ?? d.shown().filter((v) => v.overlay).pop()?.overlay.id);
      return held ? null : H.run(name, args);
    };
    const quiet = (name) => (...a) => d.waits(name, H[name](...a), mod);
    return {
      exec, hc: (a) => exec("hc", a), run,
      openOverlay: (s) => {
        const id = H.openOverlay(s);
        (d.opened ??= {})[id] = { kind: s?.kind ?? "dialog", layout: Boolean(s?.layout) };
        for (const v of d.views) if (v.overlay?.id === id) Object.assign(v.overlay, d.opened[id]);
        tell("dialog", `${s?.mod ?? "a layout"} (${s?.kind ?? "dialog"})${s?.props && Object.keys(s.props).length ? ` ${JSON.stringify(s.props).slice(0, 120)}` : ""}`);
        return id;
      },
      closeOverlay: (id) => { const v = d.views.find((x) => x.overlay && x.overlay.id === id); if (v) tell("close", `${v.mod} (${v.overlay.kind})`); d.gone(id); return H.closeOverlay(id); },
      notify: (n) => { tell("toast", `"${n?.title ?? ""}"${n?.body ? ` ${String(n.body).replace(/\s+/g, " ").slice(0, 160)}` : ""}`, { title: n?.title ?? "", body: n?.body ?? "", level: n?.level ?? "info" }); return H.notify(n); },
      // The switcher writes ws-settings' main.js itself: it's driven like the rest.
      writeTextFile: (p, t, e) => { tell("write", p); if (/\/mods\/ws-[\w-]+\/[\w-]+\.js$/.test(p)) t = patched(t); return d.waits(`writing ${d.short(p)}`, H.writeTextFile(p, t, e), mod); },
      readTextFile: quiet("readTextFile"), knownAgents: () => Promise.resolve(copy(d.cfg.knownAgents)),
      pickFolder: () => { tell("dialog", "the system's folder picker", { held: true }); return Promise.resolve(null); }, pickFiles: () => { tell("dialog", "the system's file picker", { held: true }); return Promise.resolve(null); },
      playSound: (s) => { tell("sound", String(s), { held: true }); return null; }, setBadge: () => null,
      // The window sits behind the others: a mod that waits to be seen is told it is.
      window: () => { const w = H.window(); return w && { ...w, active: true, visible: true }; },
    };
  }
  files(F, mod) {
    const d = this, tell = (...a) => { this.mod = mod; return this.ask(...a); }, told = (name, kind) => (p, ...a) => { if (kind) tell(kind, p); return d.waits(`${name} ${d.short(p)}`, F[name](p, ...a), mod); };
    return { readFile: told("readFile"), writeFile: told("writeFile", "write"), readdir: told("readdir"), exists: told("exists"), unlink: told("unlink", "delete"), rmdir: told("rmdir", "delete"), mkdir: told("mkdir") };
  }

  keys() { return this.H.keys(); }
  herdrs(name) { const held = !DONE.test(name); this.ask("run", name, { name, held }); if (!held) this.H.run(name); }

  // --- a person's press ----------------------------------------------------------------------------------------------
  gone(id) { if (id != null) for (const v of this.views.filter((x) => x.overlay?.id === id)) { v.closed = true; this.views = this.views.filter((x) => x !== v); } }
  closeView(v) { this.closeOverlay(v.overlay?.id); }
  closeOverlay(id) { const v = this.views.find((x) => x.overlay && x.overlay.id === id); if (v) { this.mod = v.mod; this.ask("close", `${v.mod} (${v.overlay.kind})`); } this.gone(id); if (id != null) this.H.closeOverlay(id); return null; }
  brief(view, _phase, doing, fn) {
    try { return this.within(view, doing, () => fn(this.cx(view, view === this.task?.view ? this.task.cx : view.cx))); } catch { return undefined; } // noted by within()
  }
  // Between the press and its release the window draws again: it does so only for a picture, which sandbox.mjs takes.
  async draw() {
    const stale = this.shown().filter((v) => v.dirty);
    if (!stale.length) return;
    const from = this.frame;
    await this.say({ frame: true });
    for (let i = 0; i < 60 && this.frame === from; i++) await this.task.cx.sleep(50);
  }
  // (Herdr's own toasts are a mod in an overlay too, and no part of any screen.)
  shown() { return super.shown().filter((v) => v.main || v.mod !== "ws-toast"); }

  // --- orders and answers ----------------------------------------------------------------------------------------------
  async say(o) {
    const text = JSON.stringify({ n: this.n, k: ++this.seq, stamp: this.cfg.stamp, ...o }), at = `${this.cfg.dir}/answer.json`;
    await this.H.writeTextFile(at, text, await this.H.readTextFile(at));
  }
  // A task belongs to the view that starts it, and only that one: so each view looks for a step to do itself.
  serve(v, raw) { raw.timer.every(80, (cx) => { const job = v.job; if (!job) return; v.job = null; cx.spawn(job); }); }
  // One of the switcher's own copies looks for orders; a newer copy takes over from an older one.
  listen(v, raw) {
    this.poller?.cancel?.();
    let busy = false;
    this.poller = raw.timer.every(80, (cx) => {
      if (busy) return;
      busy = true;
      cx.spawn(async (cx) => {
        try {
          const o = JSON.parse((await this.H.readTextFile(`${this.cfg.dir}/ask.json`)) ?? "{}");
          if (o.n && o.n !== this.n) { this.n = o.n; await this.order(o, cx); }
        } catch (e) { if (this.n) await this.say({ error: `${e?.message ?? e}\n${e?.stack ?? ""}` }).catch(() => {}); } finally { busy = false; }
      });
    });
  }
  async order(o, cx) {
    if (o.do === "open") return this.say(await this.open(o, cx));
    if (o.do === "dump") return this.say({ state: this.dump() });
    if (o.do === "read") return this.say(this.read(o));
    // A step, done in the pressed view's own task, so what it starts belongs to that view.
    const at = (o.do === "key" || !o.args[0] ? null : this.find(o.args[0])?.view) ?? this.shown().pop();
    if (!at) return this.say({ result: null, gone: true });
    this.errors = [];
    this.mark = this.seq;
    const from = this.asks.length;
    let result = null, over = false;
    at.job = async (c) => {
      this.task = { view: at, cx: c };
      try {
        const [id, more] = o.args;
        result = o.do === "press" ? await this.press(id) : o.do === "right" ? await this.press(id, "right") : o.do === "double" ? await this.press(id, "left", 2) : o.do === "type" ? this.type(id, more) : o.do === "key" ? this.key(id) : o.do === "wait" ? (await c.sleep(Math.min(5000, Number(id))), "ok") : null;
      } catch (e) { this.fail(e, at, o.do); }
      over = true;
    };
    // A press that closes its own screen ends that screen's tasks, this one too: then it's done all the same.
    for (let t = 0, shut = 0; !over && shut < 6 && t < 12000; t += 50) { await cx.sleep(50); if (at.closed) shut++; }
    if (!over && at.closed) result = "ok";
    this.task = null;
    const waiting = await this.settle(cx);
    return this.say({ result, from, waiting });
  }
  // Only what began since the step did (or, before any, a moment ago): Herdr drops the calls of a copy that closes or is
  // loaded again without a word, and those never end.
  still() {
    const ours = new Set(["ws-switcher", this.wanted?.mod, ...this.shown().map((v) => v.mod)]), old = Date.now() - 8000;
    return [...this.pending].filter(([k, p]) => ours.has(p.mod) && k > (this.mark ?? 0) && !p.view?.closed && (this.mark || p.at > old)).map(([, p]) => p.what);
  }
  // A mod's calls so far, when its file is loaded again.
  drop(mod) { for (const [k, p] of this.pending) if (p.mod === mod) this.pending.delete(k); }
  // Until nothing it started is pending: a second at least, five at most.
  async settle(cx) {
    for (let t = 0, calm = 0; t < 5000; t += 50) { await cx.sleep(50); calm = this.still().length ? 0 : calm + 1; if (t >= 1000 && calm > 4) return []; }
    return this.still().slice(0, 8);
  }
  // Shows a mod where the layout has it, or opens it as the dialog it is, and calls that copy the main one.
  async open(o, cx) {
    this.errors = [];
    this.step = this.mark = 0;
    // What an earlier run left open goes without a word: noted, it would count as a call the screen makes by itself.
    for (const v of [...this.views]) { v.main = false; if (v.overlay) { const { id } = v.overlay; this.gone(id); this.H.closeOverlay(id); } }
    if (o.active && this.H.shared("workspaces.active") !== o.active) { const s = this.H.spaces().find((x) => x.folder.includes(`/work/${o.active}/`)); if (s) this.H.run("space.select", { id: s.id }); this.H.setShared("workspaces.active", o.active); await cx.sleep(300); }
    this.H.setShared("workspaces.screen", !o.screen ? null : { ws: this.H.shared("workspaces.active"), space: this.H.spaces().find((x) => x.active)?.id ?? null, screen: o.screen, at: Date.now() });
    if (o.hidden) this.H.run("layout.show", { id: o.hidden });
    if (o.overlay) { const id = this.H.openOverlay({ kind: "dialog", ...o.overlay, mod: o.mod, props: o.props ?? {} }); (this.opened ??= {})[id] = { kind: o.overlay.kind ?? "dialog" }; this.wanted = { mod: o.mod, id }; } else this.wanted = { mod: o.mod, props: JSON.stringify(o.props ?? null) };
    this.from = this.asks.length;
    return { ok: true };
  }
  pick() {
    const w = this.wanted;
    if (!w || this.views.some((v) => v.main)) return;
    const all = this.views.filter((v) => v.mod === w.mod), one = w.id ? all.find((v) => v.overlay?.id === w.id) : all.find((v) => v.key === w.props) ?? all.find((v) => !v.overlay);
    if (one) one.main = true;
  }
  read(o) {
    this.pick();
    const errors = this.errors, w = this.H.window();
    return { there: this.views.some((v) => v.main && v.tree), pending: this.still().slice(0, 8), errors: errors.slice(0, 3), asks: this.asks.slice(o.from ?? this.from ?? 0), before: this.asks.slice(0, o.from ?? 0).filter((a) => !a.step).map((a) => a.text), window: w && { active: w.active, visible: w.visible }, ids: this.ids(), covered: this.shown().filter((v) => this.covered(v)).flatMap((v) => this.controls(v).map((c) => c.id)), views: this.painted() };
  }
  dump() {
    const H = this.H, size = globalThis.window?.viewport_size?.() ?? null;
    return { now: Date.now(), size, spaces: H.spaces(), agents: H.agents(), panes: H.panes(), terminals: H.terminals(), focused: H.focused(), machines: H.machines(), settings: H.settings(), updates: H.updates(), keys: H.keys(), active: H.shared("workspaces.active"), layout: H.layout(), layouts: H.layouts(), themes: H.themes(), fonts: H.fonts(), layoutOptions: H.layoutOptions() };
  }
}

// One driver for the window, whichever mod's file is loaded first: the engine's globals are every mod's.
export function driver(cfg) {
  const key = Symbol.for("ws-drive"), was = globalThis[key];
  if (was?.cfg.stamp === cfg.stamp) return was;
  was?.poller?.cancel?.();
  return (globalThis[key] = new Driver(cfg));
}
