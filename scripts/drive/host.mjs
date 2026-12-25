// The Herdr a driven mod runs in (scripts/drive.mjs): views, a clock of its own, what the mod asks for, and what a
// press does. Nothing here reaches this computer: files are files.mjs's, programs are answered by programs.mjs, and
// time only passes while something waits, so five seconds take none.
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { runs, install, bring, shortFile } from "./load.mjs";
import { El, makers, finish, controls, lines, pressHandler, walk } from "./elements.mjs";
import { Files, gone } from "./files.mjs";
import { answer, isRead } from "./programs.mjs";
import { toolModule, toolGlobals } from "./commands.mjs";

export const WAIT = 5000; // how long a step waits for what it started, at most (ms, of the run's own clock)
const PACE = 1000; // …and at least: a person's next press comes no sooner, and a mod's own look around has come by
const ANSWER = 5; // what a program or a file takes
const CANCELLED = Symbol("cancelled");
const COLORS = { background: "#1e2127", surface: "#23272e", canvas: "#1a1d22", chrome: "#21252b", popover: "#282c34", raised: "#2c313a", hover: "#2f343e", selected: "#373e4a", border: "#383e48", input: "#4b5362", foreground: "#d7dae0", muted: "#9da5b4", dim: "#6b7280", accent: "#61afef", accent_foreground: "#10131a", solid: "#d7dae0", solid_foreground: "#1e2127", selection: "#323844", working: "#e5c07b", blocked: "#e06c75", done: "#61afef", idle: "#98c379", unknown: "#6b7280", ring: "#61afef", cursor: "#d7dae0", terminal_background: "#1e2127", terminal_foreground: "#d7dae0" };
["#454c59", "#e06c75", "#98c379", "#e5c07b", "#61afef", "#c678dd", "#56b6c2", "#abb2bf", "#767676", "#e06c75", "#98c379", "#e5c07b", "#61afef", "#c678dd", "#56b6c2", "#ffffff"].forEach((c, i) => { COLORS[`ansi${i}`] = c; });

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
// A value as it comes out of Herdr: a new object each time, as JSON has it (what JSON leaves out is left out).
const plain = (v) => {
  if (v === null || typeof v !== "object") return typeof v === "number" && !Number.isFinite(v) ? null : v;
  if (typeof v.toJSON === "function") return v.toJSON();
  if (Array.isArray(v)) return v.map((x) => (x === undefined || typeof x === "function" ? null : plain(x)));
  if (Object.getPrototypeOf(v) !== Object.prototype) return JSON.parse(JSON.stringify(v));
  const out = {};
  for (const k of Object.keys(v)) { const x = v[k]; if (x !== undefined && typeof x !== "function") out[k] = plain(x); }
  return out;
};
const copy = (v) => (v === undefined || typeof v === "function" ? null : plain(v));
const oneLine = (s, n = 160) => { const l = String(s).replace(/\s+/g, " ").trim(); return l.length > n ? `${l.slice(0, n - 1)}…` : l; };
// A shell word as a person would type it.
export const quoted = (a, i, all) => (all?.[i - 1] === "-c" && a.length > 200 ? `'${a.trim().split("\n")[0].slice(0, 80)}…'` : /^[\w@%+=:,./~^{}-]+$/.test(a) ? a : `'${a}'`);
// Every promise that can go on has gone on: a tick comes only then. Not setImmediate, which goes round Node's event loop
// for each of a screen's hundreds of turns, and waits there on a busy computer.
const drained = () => new Promise((r) => process.nextTick(r));
let count = 0;

export class Host {
  constructor(state, { mods, layout, only = false, size = null } = {}) {
    install();
    this.id = `${process.pid.toString(36)}-${++count}`;
    this.modsDir = mods;
    this.state = state;
    this.home = state.home ?? ["", "home", "sam"].join("/");
    this.app = `${this.home}/.config/herdr-app`;
    this.now = Number(state.now);
    this.window = { width: 1280, height: 860, ...size };
    this.layout = layout;
    this.only = only;
    this.als = new AsyncLocalStorage();
    this.events = []; // what's due: { due, kind, what, fn, bg, mod }
    this.asks = [];
    this.errors = [];
    this.views = []; // bottom first; a view: { mod, props, inst, tree, overlay, … }
    this.sharedKeys = new Map(Object.entries({ layout: "workspaces", ...state.shared }).map(([k, v]) => [k, copy(v)]));
    this.stores = new Map();
    this.commands = new Map(); // mod -> { waiting: [resolve], queue: [command] }
    this.watches = new Set();
    this.bindings = [];
    this.focus = null;
    this.step = 0;
    this.busy = 0; // files of the package being loaded: the run's clock stands still for them
    this.seq = 0;
    this.files = new Files(() => this.now, (p, list) => this.asset(p, list));
    for (const [p, v] of Object.entries(state.files ?? {})) {
      const path = this.full(p), own = v && typeof v === "object", mtime = (own && v.at) || this.now - 3600e3; // (a string has .at and .link too)
      if (own && v.link) this.files.link(this.full(v.link), path);
      else if (p.endsWith("/")) this.files.mkdir(path, mtime);
      else this.files.write(path, typeof v === "string" ? v.replaceAll("$HOME", this.home) : v.text ?? JSON.stringify(v, null, 2), mtime);
    }
    this.files.changed = (p) => { for (const w of this.watches) if (p === w.path || p.startsWith(`${w.path}/`)) w.touch(p); };
    runs.set(this.id, { get: (module, mod) => this.module(module, mod), globals: (mod) => this.globals(mod), tool: (name, n) => (name === "globals" ? toolGlobals(this, this.calls.get(n)) : toolModule(this, name, this.calls.get(n))) });
  }
  full(p) { return String(p).replace(/^~(?=\/|$)/, this.home); }
  short(s) { return String(s).replaceAll(this.home, "~"); }

  // The package's mods folder, as the app's ("~/.config/herdr-app/mods/…"): read, never written.
  asset(p, list = false) {
    const root = `${this.app}/mods`;
    if (p !== root && !p.startsWith(`${root}/`)) return p === this.app ? (list ? ["mods"] : true) : null;
    const at = join(this.modsDir, p.slice(root.length));
    try { return list ? readdirSync(at) : statSync(at).isDirectory() ? true : readFileSync(at, "utf8"); } catch { return null; }
  }

  // --- what's due -------------------------------------------------------------------------------------------------
  get here() { return this.als.getStore() ?? {}; }
  due(ms, kind, what, fn, more = {}) {
    const { bg = false, view = null } = this.here;
    const e = { step: this.step, due: this.now + Math.max(0, Number(ms) || 0), kind, what, fn, bg, view, n: ++this.seq, at: this.where(new Error()), ...more };
    this.events.push(e);
    return e;
  }
  drop(e) { const i = this.events.indexOf(e); if (i >= 0) this.events.splice(i, 1); }
  // A promise answered in a moment, or refused.
  soon(what, make, ms = ANSWER) {
    return new Promise((yes, no) => this.due(ms, "answer", what, () => { try { yes(make()); } catch (e) { no(e); } }));
  }
  // Waits until nothing the steps started is pending: 5 s at most, at least a second (full: every timer too).
  async settle({ full = false } = {}) {
    const start = this.now;
    this.waiting = [];
    for (let turns = 0; ; turns++) {
      do await (this.busy ? new Promise((r) => setImmediate(r)) : drained()); while (this.busy);
      await this.draw();
      if (this.errors.length) return;
      const mine = this.events.filter((e) => !e.bg && (e.kind === "answer" || e.kind === "sleep" || (full && e.kind === "timer" && e.step)));
      const wait = mine.some((e) => e.due <= start + WAIT) ? WAIT : PACE;
      const next = this.events.reduce((a, b) => (!a || b.due < a.due || (b.due === a.due && b.n < a.n) ? b : a), null);
      if (!next || next.due > start + wait || turns > 20000) {
        this.now = Math.max(this.now, start + wait);
        if (full || mine.some((e) => e.kind !== "timer")) this.waiting = mine.map((e) => `${e.what} (${((e.due - start) / 1000).toFixed(1)} s)${e.at ? `, ${e.at}` : ""}`);
        if (turns > 20000) this.waiting.push("something that starts itself again without end");
        return;
      }
      this.now = Math.max(this.now, next.due);
      this.drop(next);
      next.fn();
    }
  }

  // --- errors -----------------------------------------------------------------------------------------------------
  where(e) { const m = /(file:[^\s()?]+)\?drive=[\w-]+(:\d+)/.exec(String(e?.stack ?? "")); return m ? shortFile(m[1]) + m[2] : null; }
  fail(e, view, doing) {
    if (e === CANCELLED) return;
    const message = shortFile(String(e?.message ?? e));
    this.errors.push({ mod: view?.mod ?? null, doing, message, at: this.where(e) ?? "", error: e });
  }
  // Runs a mod's own code in its view: what it throws now or later is the step's error. phase: render, layout, event, task.
  call(view, phase, doing, fn, bg = this.here.bg) {
    return this.als.run({ view, phase, bg, doing }, () => {
      try {
        const r = fn();
        if (typeof r?.then === "function") Promise.resolve(r).catch((e) => this.fail(e, view, doing));
        return r;
      } catch (e) { this.fail(e, view, doing); return undefined; }
    });
  }

  // --- cx ---------------------------------------------------------------------------------------------------------
  cx(view, live = () => true) {
    const host = this;
    const ok = (name, ...not) => {
      const l = live();
      if (l === CANCELLED || view.closed) throw CANCELLED;
      if (!l) throw new Error(`cx.${name}: this cx is from a call that has returned; use the one cx.spawn or cx.timer gives`);
      if (not.includes(host.here.phase)) throw new Error(`cx.${name}() can't run during ${host.here.phase}`);
    };
    const task = () => { const t = { off: false, done: false, cancel() { t.off = true; if (t.e) host.drop(t.e); }, is_done: () => t.done }; return t; };
    const cx = {
      notify: (entity) => { ok("notify", "render", "layout"); (entity?.view_ ?? view).dirty = true; },
      stop_propagation: () => { ok("stop_propagation"); host.stopped = true; },
      propagate: () => { ok("propagate"); host.stopped = false; },
      phase: () => host.here.phase ?? "none",
      open_url: (url) => { ok("open_url"); if (!/^https?:\/\/[^/]/.test(String(url))) throw new TypeError("cx.open_url(url) expects an absolute HTTP(S) URL with a host"); host.ask("open", String(url)); },
      write_to_clipboard: (t) => { ok("write_to_clipboard"); host.clipboard = String(t); host.ask("copy", oneLine(t), { content: String(t) }); },
      read_from_clipboard: () => host.clipboard,
      focus_handle: () => { ok("focus_handle", "render", "layout"); const h = { handle_: true, focus: () => host.focusOn(h), is_focused: () => host.focus === h, release: () => true }; return h; },
      bind_keys: (list) => { ok("bind_keys", "render"); host.bindings.push(...list); return list.length; },
      new: (Class, props) => { ok("new", "render", "layout"); const v = host.make(Class, view.mod, props, { nested: true }); return { entity_: true, view_: v, set_props: (p) => { v.props = p; v.inst.update?.(p); v.dirty = true; }, release: () => true }; },
      sleep: (ms) => { ok("sleep"); return new Promise((r) => host.due(ms ?? 0, "sleep", `cx.sleep(${ms})`, r)); },
      spawn: (body) => {
        ok("spawn");
        const t = task(), acx = host.cx(view, () => (t.off ? CANCELLED : true));
        const r = host.call(view, "task", "cx.spawn", () => body(acx));
        Promise.resolve(r).then(() => { t.done = true; }, () => { t.done = true; });
        return t;
      },
      timer: {
        after: (ms, f) => { ok("timer.after"); const t = task(); t.e = host.due(ms, "timer", `cx.timer.after(${ms})`, () => { t.done = true; host.call(view, "task", "cx.timer.after", () => f(host.cx(view)), !t.e.step && host.step > 0 ? "old" : t.e.bg); }); return t; },
        every: (ms, f) => {
          ok("timer.every");
          const t = task(), acx = host.cx(view, () => (t.off ? CANCELLED : true));
          const again = () => { t.e = host.due(Math.max(ms, 16), "every", `cx.timer.every(${ms})`, () => { if (t.off || view.closed) return; host.call(view, "task", "cx.timer.every", () => f(acx), true); if (!t.off) again(); }, { bg: true }); };
          again();
          return t;
        },
      },
    };
    return new Proxy(cx, { get: (o, k) => { if (k in o || typeof k === "symbol" || k === "then") return o[k]; throw new TypeError(`cx has no "${k}" in the stand-in (scripts/drive/host.mjs)`); } });
  }
  // A cx that's good for this one call only, as Herdr's is.
  brief(view, phase, doing, fn) {
    let on = true;
    try { return this.call(view, phase, doing, () => fn(this.cx(view, () => on))); } finally { on = false; }
  }

  // --- views ------------------------------------------------------------------------------------------------------
  async mount(mod, props = null, more = {}) {
    const view = { mod, props, dirty: true, sizes: new Map(), closed: false, ...more };
    this.views.push(view);
    this.busy++;
    try {
      if (!existsSync(join(this.modsDir, mod, "main.js"))) throw new Error(`there's no mod named ${mod} in mods/`);
      const m = await bring(`${this.modsUrl()}${mod}/main.js?drive=${this.id}`);
      if (typeof m.default !== "function") throw new Error(`mods/${mod}/main.js has no default export`);
      if (view.closed) return view;
      this.make(m.default, mod, props, view);
    } catch (e) { this.fail(this.loadError(e), view, "loading it"); } finally { this.busy--; }
    return view;
  }
  bring(url) { return bring(url); }
  modsUrl() { return new URL(`file://${this.modsDir.replace(/%/g, "%25").replace(/\?/g, "%3F").replace(/#/g, "%23")}/`).href; }
  // Node says which file and name of a failed import only in its stack's first lines.
  loadError(e) {
    const m = /module '([^']+)' does not provide an export named '([^']+)'/.exec(e?.message ?? ""), at = /(file:[^\s()?]+)\?drive=[\w-]+:(\d+)/.exec(e?.stack ?? "");
    if (!m) { if (at && e instanceof SyntaxError) e.message += ` (${shortFile(at[1])}:${at[2]})`; return e; }
    const file = at ? `${shortFile(at[1])}:${at[2]}` : "a mod's file", src = /^drive:/.test(m[1]) || !/^\./.test(m[1]);
    return new Error(src ? `${file} imports ${m[2]} from "${m[1].replace(/^drive:|\?.*$/g, "")}", a name the stand-in doesn't have (scripts/drive/names.mjs)` : `${file} imports ${m[2]} from "${m[1]}", which doesn't export it`);
  }
  make(Class, mod, props, view = {}) {
    Object.assign(view, { mod, props, dirty: true, sizes: view.sizes ?? new Map() });
    this.call(view, "task", "init()", () => {
      const inst = new Class(props ?? undefined);
      view.inst = inst;
      return inst.init?.(props ?? undefined, this.cx(view));
    });
    if (view.nested) this.nested = [...(this.nested ?? []), view];
    return view;
  }
  closeView(view) {
    if (!view || view.closed) return;
    view.closed = true;
    this.views = this.views.filter((v) => v !== view);
    if (view.inst?.close) this.call(view, "task", "close()", () => view.inst.close(this.cx({ ...view, closed: false })));
    for (const e of [...this.events]) if (e.view === view && e.kind !== "answer") this.drop(e);
  }
  redraw() { for (const v of [...this.views, ...(this.nested ?? [])]) v.dirty = true; }
  render(view) {
    view.dirty = false;
    const tree = this.brief(view, "render", "drawing it", (cx) => {
      const t = view.inst.render(cx);
      if (!(t instanceof El) && !t?.entity_ && typeof t !== "string") throw new TypeError("render(cx) must return an element");
      const root = t instanceof El ? t : new El("div").child(t);
      return this.als.run({ ...this.here, phase: "layout" }, () => finish(root, (entity) => { this.render(entity.view_); return entity.view_.tree; }));
    });
    if (tree) { view.tree = tree; view.missing = null; }
  }
  // Draws what changed, and tells the elements that asked how big they are, until nothing changes.
  async draw() {
    for (let i = 0; ; i++) {
      const stale = this.views.filter((v) => v.inst && (v.dirty || (this.nested ?? []).some((n) => n.dirty && !n.closed && v.mod === n.mod)));
      if (!stale.length || this.errors.length) return;
      if (i > 100) { this.fail(new Error("it draws itself again without end"), stale[0], "drawing it"); return; }
      for (const v of stale) {
        this.render(v);
        if (this.errors.length) return;
        this.onDraw?.(v);
        let n = 0;
        for (const el of walk(v.tree)) {
          if (!el.on_.on_size_change) continue;
          const key = el.id_ ?? `#${n++}`, size = this.sizeOf(el, v);
          if (same(v.sizes.get(key), size)) continue;
          v.sizes.set(key, size);
          this.brief(v, "event", "on_size_change", (cx) => el.on_.on_size_change(size, cx));
        }
      }
      await drained();
    }
  }
  sizeOf(el, view) {
    const side = (name, all) => { for (let e = el; e; e = e.parent_) if (typeof e.is_[name] === "number") return e.is_[name]; return all; };
    return { width: side("w", view.width ?? this.window.width), height: side("h", view.height ?? this.window.height) };
  }

  // --- what a mod asks for ----------------------------------------------------------------------------------------
  // Everything the mods asked for, in order: { kind, text, mod, step, bg, … }. bg: from a repeating timer, no press's doing.
  ask(kind, text, more = {}) {
    const a = { kind, text: this.short(text), mod: this.here.view?.mod ?? null, step: this.step, bg: this.here.bg ?? false, ...more };
    a.quiet = Boolean(more.read) || kind === "log" || a.bg === "old" || (a.bg && (!this.step || this.asks.some((x) => !x.step && x.text === a.text)));
    this.asks.push(a);
    return a;
  }
  async exec(cmd, args = [], opts = {}) {
    if (typeof cmd !== "string" || !Array.isArray(args) || args.some((a) => typeof a !== "string")) throw new TypeError(`exec(command, args) expects words, not ${oneLine(JSON.stringify([cmd, args]))}`);
    const cwd = opts?.cwd ? this.full(opts.cwd) : this.home;
    const a = this.ask("exec", [cmd, ...args].map(quoted).join(" "), { cmd, args, full: this.short([cmd, ...args].join(" ")), cwd: this.short(cwd), on: opts?.on ?? null });
    this.busy++;
    let r;
    try { r = await answer(this, cmd, args, { cwd, on: opts?.on ?? null }); } finally { this.busy--; }
    a.read = !r.wrote && isRead(cmd, args);
    if (a.read) a.quiet = true;
    a.answered = r.none ? null : r.code;
    a.note = r.note ?? null;
    if (r.never) return new Promise(() => this.due(Infinity, "answer", a.text, () => {}));
    return this.soon(oneLine(a.text), () => ({ code: r.code, stdout: r.stdout, stderr: r.stderr }), r.after ?? ANSWER);
  }
  overlay(spec) {
    const id = `o${++this.seq}`, own = spec?.mod && !existsSync(join(this.modsDir, spec.mod, "main.js"));
    const px = (v, all) => (typeof v === "number" ? (v <= 1 ? v * all : v) : undefined);
    if (spec?.key) for (const v of this.views.filter((x) => x.overlay?.key === spec.key)) this.closeView(v);
    const kind = spec?.kind ?? "dialog", mod = spec?.mod ?? JSON.stringify(spec?.layout ?? null).match(/"mod":"([^"]+)"/)?.[1] ?? null;
    this.ask("dialog", `${mod ?? "a layout"} (${kind})${spec?.props && Object.keys(spec.props).length ? ` ${oneLine(JSON.stringify(spec.props), 120)}` : ""}`, { spec: copy(spec), note: own ? "Herdr's own, not drawn here" : null });
    if (!mod || own) return id;
    const more = { overlay: { id, kind, key: spec.key, modal: Boolean(spec.modal) }, width: px(spec.width, this.window.width), height: px(spec.height, this.window.height) };
    this.soon(`the ${mod} ${kind}`, () => { this.als.run({ view: null, bg: false }, () => this.mount(mod, { ...copy(spec.props ?? {}), overlay: id }, more)); }, 1);
    return id;
  }
  closeOverlay(id) { if (id != null) for (const v of this.views.filter((x) => x.overlay?.id === id)) { this.ask("close", `${v.mod} (${v.overlay.kind})`); this.closeView(v); } return null; }
  // A command of Herdr's: listed, never done, save a mod's own command, a mod's window and which space is shown.
  run(name, args = {}, listed = false) {
    if (!listed) this.ask("run", `${name}${args && Object.keys(args).length ? ` ${JSON.stringify(args)}` : ""}`, { name, args: copy(args) });
    const [mod, ...rest] = String(name).split("."), m = this.meta(mod);
    if (m && rest.length) this.command(mod, rest.join("."));
    else if (name === "mod.open" && this.meta(args?.name)) this.overlay({ kind: "dialog", ...this.meta(args.name).overlay, mod: args.name });
    else if (name === "overlay.close") this.closeOverlay(args?.id ?? this.views.findLast((v) => v.overlay)?.overlay.id);
    else if (name === "layout.resize") this.block(args?.id, (n) => { n.size = { ...n.size, ...(args.px !== undefined ? { px: args.px } : { weight: args.weight }) }; });
    else if (name === "layout.select") this.block(args?.stack, (n) => { n.active = args.child; });
    else if (name === "space.select") { const all = this.state.spaces ?? [], s = all.find((x) => x.id === args?.id) ?? all[(args?.index ?? 0) - 1]; if (s) { for (const x of all) x.active = x === s; this.redraw(); } }
    return null;
  }
  block(id, f) { const go = (n) => { if (!n || typeof n !== "object") return; if (n.id === id) f(n); for (const v of Object.values(n)) go(v); }; if (id) go(this.layout); }
  meta(mod) { try { return JSON.parse(readFileSync(join(this.modsDir, String(mod), "mod.json"), "utf8")); } catch { return null; } }
  command(mod, c) {
    const q = this.commands.get(mod) ?? { waiting: [], queue: [] };
    this.commands.set(mod, q);
    if (q.waiting.length) for (const r of q.waiting.splice(0)) this.due(1, "answer", `${mod}.${c}`, () => r(c));
    else q.queue.push(c);
  }

  // --- focus and keys ---------------------------------------------------------------------------------------------
  focusOn(x) {
    if (this.focus === x) return;
    const was = this.focus;
    this.focus = x;
    was?.fire?.("blur");
    x?.fire?.("focus");
  }
  field(kind, o = {}) {
    if (["render", "layout"].includes(this.here.phase)) throw new Error(`${kind}State.new(...) cannot run during render; create it in init() or in an event handler`);
    const host = this, view = this.here.view, on = {};
    // Text the mod sets puts the cursor at its end in an Input, at its start in the others; typed text, after it.
    const at = (n) => ({ start: n, end: n }), set = (v) => { value = v; sel = at(kind === "Input" ? v.length : 0); };
    let value, sel;
    set(String(o.value ?? ""));
    const s = {
      kind_: kind, placeholder_: o.placeholder ?? "",
      value: () => value, set_value: (v) => set(typeof v === "object" && v ? String(v.text ?? "") : String(v ?? "")),
      on: (e, f) => { if (!["change", "submit", "focus", "blur", "paste_other"].includes(e)) throw new TypeError(`${kind}State has no "${e}" event`); (on[e] ??= []).push(f); return true; },
      fire: (e, ev = {}) => { for (const f of on[e] ?? []) host.brief(view, "event", `${kind} ${e}`, (cx) => f(ev, cx)); return (on[e] ?? []).length > 0; },
      type_: (t) => { value = String(t); sel = at(value.length); s.fire("change"); },
      focus: () => host.focusOn(self), blur: () => { if (host.focus === self) host.focusOn(null); }, release: () => true,
      selected_range: () => ({ ...sel }), set_selected_range: (r) => { sel = { start: r.start, end: r.end }; },
      replace: (t) => { value = value.slice(0, sel.start) + t + value.slice(sel.end); sel = { start: sel.start + t.length, end: sel.start + t.length }; },
    };
    const quiet = { Input: ["set_step", "set_min", "set_max", "set_masked", "set_loading"], Textarea: ["set_rows", "set_auto_grow", "set_soft_wrap"], Editor: ["set_soft_wrap", "set_tab_size"] }[kind];
    for (const q of quiet) s[q] = () => {};
    if (kind !== "Editor") Object.assign(s, { content: () => ({ text: value, tokens: [] }), tokens: () => [], replace_with_token: (k) => s.replace(k.text), replace_range_with_token: (r, k) => { sel = r; s.replace(k.text); } });
    const self = new Proxy(s, { get: (t, k) => { if (k in t || typeof k === "symbol" || k === "then" || k === "handle_" || k === "entity_") return t[k]; throw new TypeError(`${kind}State has no "${k}" in the stand-in (scripts/drive/host.mjs)`); } });
    return self;
  }

  // --- the modules a mod imports, and the globals it sees ----------------------------------------------------------
  globals(mod) {
    if (!this.stores.has(mod)) {
      const m = new Map(Object.entries(this.state.localStorage?.[mod] ?? {}));
      this.stores.set(mod, { getItem: (k) => m.get(String(k)) ?? null, setItem: (k, v) => { m.set(String(k), String(v)); }, removeItem: (k) => { m.delete(String(k)); }, clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; }, flush: async () => {} });
    }
    const host = this, Real = Date;
    this.Clock ??= class Date extends Real { constructor(...a) { if (a.length) super(...a); else super(host.now); } static now() { return host.now; } };
    const no = (name, use) => () => { throw new TypeError(`\`${name}\` is not available in Herdr: ${use}`); };
    const log = (...a) => { this.ask("log", oneLine(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "), 400)); };
    this.world ??= { Date: this.Clock, console: { log, info: log, warn: log, error: log, debug: log }, window: { viewport_size: () => ({ ...this.window }), mouse_position: () => ({ x: this.window.width / 2, y: this.window.height / 2 }) } };
    const g = this.world;
    g.global = g.globalThis = g;
    return {
      globalThis: g, global: undefined, Date: this.Clock, console: g.console, localStorage: this.stores.get(mod),
      fetch: async (url) => { const a = this.ask("fetch", String(url)); const f = this.state.fetch?.[String(url)]; a.answered = f ? f.status ?? 200 : null; if (!f) throw new Error(`drive: nobody gave an answer for ${url}`); const t = typeof f === "string" ? f : f.text ?? JSON.stringify(f.json ?? null); return { ok: (f.status ?? 200) < 400, status: f.status ?? 200, url: String(url), text: async () => t, json: async () => JSON.parse(t) }; },
      setTimeout: no("setTimeout", "use cx.timer.after(ms, callback)"), setInterval: no("setInterval", "use cx.timer.every(ms, callback)"), clearTimeout: no("clearTimeout", "cancel the handle cx.timer.after returns"), clearInterval: no("clearInterval", "cancel the handle cx.timer.every returns"),
      require: no("require", "use import"), Function: no("Function", "a mod can't build code at run time"),
    };
  }
  module(name, mod) {
    const host = this;
    if (name === "globals") return this.globals(mod);
    if (name === "gpui-kit" || name === "gpui-base") {
      const scroll = { new: () => ({ handle_: true, scroll_to_item() {}, scroll_to_bottom() {}, offset: () => ({ x: 0, y: 0 }), content_size: () => ({ width: 0, height: 0 }), viewport_size: () => ({ width: 0, height: 0 }), release: () => true }) };
      const state = (k) => ({ new: (o) => this.field(k, o) });
      return { ...makers, View: class View {}, ScrollHandle: scroll, VirtualListScrollHandle: scroll, InputState: state("Input"), TextareaState: state("Textarea"), EditorState: state("Editor") };
    }
    const files = this.files, full = (p) => this.full(p);
    if (name === "fs/promises") {
      const wrote = (kind, p, content) => this.ask(kind, full(p), { content });
      const m = {
        readFile: (p, enc) => this.soon(`reading ${this.short(p)}`, () => { const t = files.read(full(p)); if (t === null) throw gone(p); return enc ? t : new TextEncoder().encode(t); }),
        writeFile: (p, t) => { wrote("write", p, String(t)); return this.soon(`writing ${this.short(p)}`, () => files.write(full(p), t)); },
        readdir: (p, o) => this.soon(`listing ${this.short(p)}`, () => { const l = files.list(full(p)); if (!l) throw gone(p); return o?.withFileTypes ? l.map((n) => ({ name: n, isDirectory: () => files.isDir(`${full(p)}/${n}`) })) : l; }),
        exists: (p) => this.soon(`looking for ${this.short(p)}`, () => files.has(full(p))),
        unlink: (p) => { wrote("delete", p); return this.soon(`deleting ${this.short(p)}`, () => { if (!files.remove(full(p))) throw gone(p); }); },
        rmdir: (p) => { wrote("delete", p); return this.soon(`deleting ${this.short(p)}`, () => { if (files.list(full(p))?.length) throw new Error(`Directory not empty: ${p}`); if (!files.remove(full(p))) throw gone(p); }); },
        mkdir: (p) => this.soon(`making ${this.short(p)}`, () => { files.mkdir(full(p)); }),
      };
      return m;
    }
    const live = (k) => () => copy(this.state[k] ?? []);
    const agent = (key, label, color) => ({ key, name: label, icon: `icons/${key}.svg`, tint: true, tile: null, color, shell: false, agent: true, run: [key], installed: true });
    return {
      exec: (c, a, o) => this.exec(c, a, o), hc: (a) => this.exec("hc", a),
      home: () => this.home, appHome: () => this.app, checking: () => false,
      readTextFile: (p) => this.soon(`reading ${this.short(p)}`, () => files.read(full(p))),
      writeTextFile: (p, text, expected) => {
        const a = this.ask("write", full(p), { content: String(text) });
        return this.soon(`writing ${this.short(p)}`, () => { if (files.read(full(p)) !== (expected ?? null)) { a.note = "refused: the file isn't what it was"; throw new Error(`stale snapshot: ${p}`); } files.write(full(p), text); return null; });
      },
      knownAgents: () => this.soon("the installed agents", () => copy(this.state.knownAgents ?? [agent("claude", "Claude Code", "#d97757"), agent("codex", "Codex", "#d7dae0")])),
      pickFolder: (o) => { this.ask("dialog", "the system's folder picker", { spec: copy(o ?? {}) }); return this.soon("the folder picker", () => (this.state.pickFolder ? full(this.state.pickFolder) : null)); },
      pickFiles: (o) => { this.ask("dialog", "the system's file picker", { spec: copy(o ?? {}) }); return this.soon("the file picker", () => (this.state.pickFiles ?? null)?.map(full) ?? null); },
      playSound: (s) => { this.ask("sound", String(s)); return null; },
      run: (n, a) => this.run(n, a), machines: () => copy(this.state.machines ?? [{ name: null, layout: "ready" }]),
      spaces: live("spaces"), agents: live("agents"), panes: live("panes"), terminals: live("terminals"),
      setAgentOrder: () => null, terminalRows: () => null, focused: () => copy(this.state.focused ?? null),
      layout: () => copy(this.layout), layoutOptions: () => copy(this.state.layoutOptions ?? {}), layouts: () => ["workspaces"], commands: () => [],
      window: () => ({ platform: this.state.platform ?? "macos", titlebar: "none", buttons: false, maximized: false, fullscreen: false, active: true, visible: true }),
      setWindowTitle: () => null, setBadge: () => null, placement: () => null,
      theme: () => ({ ...COLORS }), themes: () => [{ name: "one-dark", light: false, colors: { ...COLORS } }], fonts: () => ["Menlo", "Monaco"],
      updates: () => copy(this.state.updates ?? { app: { version: "0.1.21", available: null, ready: null, updates: true, downloading: false, error: null }, notes: [], core: { version: "0.1.21", managed: null, ready: null, updating: false, error: null }, mode: "auto", off_because: null, checked: Math.floor(this.now / 1000) - 600, check_failed: false, checks: true, checking: false }),
      presentUpdateNotes: () => null, telemetry: () => null,
      settings: () => ({ zoom: 1, dark: true, theme: "one-dark", theme_dark: "one-dark", theme_light: "one-light", font_family: "Menlo", font_size: 14, font_weight: 500, font_weight_bold: 700, ui_font_family: "Geist", ui_font_size: 13, terminal_line_height: 1, terminal_cell_width: 1, terminal_scroll_speed: 1, terminal_padding: [10, 6], terminal_opacity: 1, sounds: { enabled: true, done: null, blocked: null }, ...copy(this.state.settings ?? {}) }),
      keys: () => copy(this.state.keys ?? []),
      openOverlay: (s) => this.overlay(s), closeOverlay: (id) => this.closeOverlay(id),
      notify: (n) => { this.ask("toast", `"${n?.title ?? ""}"${n?.body ? ` ${oneLine(n.body)}` : ""}`, { title: n?.title ?? "", body: n?.body ?? "", level: n?.level ?? "info", action: copy(n?.action ?? null) }); return `n${++this.seq}`; },
      props: () => this.here.view?.props ?? null,
      shared: (k) => copy(this.sharedKeys.get(k)),
      setShared: (k, v) => { const c = copy(v); if (!same(this.sharedKeys.get(k) ?? null, c)) { this.sharedKeys.set(k, c); this.redraw(); } return null; },
      nextCommand: () => { const q = this.commands.get(mod) ?? { waiting: [], queue: [] }; this.commands.set(mod, q); return q.queue.length ? this.soon("a command", () => q.queue.shift()) : new Promise((r) => q.waiting.push(r)); },
      watchFolder: (path) => {
        let done;
        const p = new Promise((r) => { done = r; }), seen = new Set();
        const w = { path: this.full(path).replace(/\/$/, ""), touch(f) { if (!seen.size) host.due(50, "answer", `changes under ${host.short(path)}`, () => { host.watches.delete(w); done([...seen]); }); seen.add(f); } };
        this.watches.add(w);
        p.cancel = () => { this.watches.delete(w); done([]); };
        return p;
      },
    };
  }

  // --- a person ---------------------------------------------------------------------------------------------------
  // What's on the screen: the driven view, or the dialogs over it; the top one last.
  shown() { return this.views.filter((v) => v.main || v.overlay).filter((v) => v.tree); }
  covered(v) { const all = this.shown(), i = all.indexOf(v); return all.slice(i + 1).some((x) => x.overlay?.kind === "dialog"); }
  // An id with the run's home in it is shown, and taken, with "~".
  controls(v) { return controls(v.tree, (state) => fieldName(v.inst, state)).map((c) => ({ ...c, id: this.short(c.id) })); }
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
      this.brief(view, "event", `${name.split(":")[0]} on ${e.id_ ? `"${e.id_}"` : "an element"}`, (cx) => f(name === "on_click" ? ev : { ...ev, bounds: this.box(e) }, cx));
      if (this.errors.length) break;
    }
    return any;
  }
  box(el) { const w = typeof el.is_.w === "number" ? el.is_.w : 120, h = typeof el.is_.h === "number" ? el.is_.h : 28; return { x: 200, y: 200, width: w, height: h }; }
  async press(id, button = "left", count = 1) {
    const at = this.find(id), mods = { cmd: false, ctrl: false, alt: false, shift: false, platform: false, control: false, function: false };
    if (!at || at.off) return at ? "off" : null;
    this.step++;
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
    if (!taken && !this.stopped && this.focus?.kind_) this.focusOn(null);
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
  // A key, where the keyboard is: the focused text box or element, else the top view's own (as after a click on it).
  key(name) {
    this.step++;
    const all = String(name).toLowerCase().split("-"), key = all.pop() || "-", has = (...k) => k.some((x) => all.includes(x));
    const modifiers = { cmd: has("cmd", "platform"), platform: has("cmd", "platform"), ctrl: has("ctrl"), control: has("ctrl"), alt: has("alt", "option"), shift: has("shift"), function: has("fn") };
    const ev = { key, keystroke: [modifiers.ctrl && "ctrl", modifiers.alt && "alt", modifiers.shift && "shift", modifiers.cmd && "cmd", key].filter(Boolean).join("-"), modifiers, is_held: false, ...(key.length === 1 && !modifiers.cmd && !modifiers.ctrl ? { key_char: modifiers.shift ? key.toUpperCase() : key } : key === "space" ? { key_char: " " } : {}) };
    let view = null, el = null;
    for (const v of this.shown().reverse()) { el = [...walk(v.tree)].find((e) => this.focus && (e.state_ === this.focus || e.is_.track_focus === this.focus)); if (el) { view = v; break; } }
    if (!view) {
      view = this.shown().at(-1);
      el = view && ([...walk(view.tree)].find((e) => e.is_.track_focus) ?? [...walk(view.tree)].find((e) => e.on_.on_key_down) ?? view.tree);
      if (el?.is_.track_focus) this.focusOn(el.is_.track_focus);
    }
    if (!view) return "nothing";
    // A key bound with cx.bind_keys goes to the element that takes its action.
    const contexts = new Set(["Input"].filter(() => el.state_));
    for (let e = el; e; e = e.parent_) if (e.is_.key_context) contexts.add(e.is_.key_context);
    const bound = this.bindings.filter((b) => b.keystroke === ev.keystroke && (b.context ?? "").split(/\s*(?:>|&&)\s*/).filter(Boolean).every((c) => contexts.has(c)));
    for (const b of bound) if (this.bubble(view, el, `on_action:${b.action}`, { action: b.action }) && this.stopped !== false) return "ok";
    let took = false;
    if (el.state_ && key === "enter" && (el.state_.kind_ === "Input" || modifiers.cmd || modifiers.ctrl)) took = el.state_.fire("submit", { secondary: modifiers.cmd || modifiers.ctrl, shift: modifiers.shift });
    took = this.bubble(view, el, "on_key_down", ev) || took;
    const top = this.shown().at(-1);
    if (key === "escape" && !this.stopped && top?.overlay && top.overlay.kind !== "window" && !top.closed) { this.closeOverlay(top.overlay.id); took = true; }
    return took ? "ok" : "nothing";
  }
  end() { runs.delete(this.id); this.events = []; for (const v of this.views) v.closed = true; this.views = []; }
}

// A text box with no id goes by the field its mod keeps it in: this.query -> "query", this.boxes.name -> "boxes.name".
function fieldName(inst, state) {
  const own = (o) => (o instanceof Map ? [...o.entries()] : o && typeof o === "object" && !Array.isArray(o) ? Object.entries(o) : []);
  for (const [k, v] of own(inst)) if (v === state) return k;
  for (const [k, v] of own(inst)) if (v && typeof v === "object" && !(v instanceof El)) for (const [k2, v2] of own(v)) if (v2 === state) return `${k}.${k2}`;
  for (const [k, v] of own(inst)) if (v && typeof v === "object") for (const [k2, v2] of own(v)) if (v2 && typeof v2 === "object") for (const [, v3] of own(v2)) if (v3 === state) return `${k}.${k2}`;
  return null;
}
export { lines, pressHandler };
