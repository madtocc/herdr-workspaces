// The Herdr a driven mod runs in (scripts/drive.mjs): views, a clock of its own, what the mod asks for, and what a
// press does. Nothing here reaches this computer: files are files.mjs's, programs are answered by programs.mjs, and
// time only passes while something waits, so five seconds take none.
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { runs, install, bring, shortFile } from "./load.mjs";
import { El, makers, finish, isRow, walk, paintPath } from "./elements.mjs";
import { Person } from "./person.mjs";
import { Files, norm, up } from "./files.mjs";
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
const LIMIT = 1024 * 1024; // of a text file that Herdr reads or writes for a mod
// The engine's own words for a number and a date: it has no languages, so what a mod asks for ("en-GB", { weekday: "short" })
// changes nothing, and names sort by their letters' codes. (Measured in Herdr 0.1.21; tests/engine.test.mjs has the answers.)
const p2 = (n) => String(n).padStart(2, "0");
const WORDS = {
  date: (d) => `${p2(d.getMonth() + 1)}/${p2(d.getDate())}/${String(d.getFullYear()).padStart(4, "0")}`,
  time: (d) => `${p2(d.getHours() % 12 || 12)}:${p2(d.getMinutes())}:${p2(d.getSeconds())} ${d.getHours() < 12 ? "AM" : "PM"}`,
};
const dated = (f) => function () { return Number.isNaN(this.getTime()) ? "Invalid Date" : f(this); };
// One store for every run: whose code is running, which run() below tells apart from this program's own.
const RUNNING = new AsyncLocalStorage();
// These belong to every number and text in the process, so they answer as the engine does only while a mod's code runs.
let spoken = false;
const NoFunction = function () { throw new TypeError("`Function` is not available in Herdr: a mod can't build code at run time"); };
NoFunction.prototype = Function.prototype; // x instanceof Function
function speak() {
  if (spoken) return;
  spoken = true;
  const inMod = () => Boolean(RUNNING.getStore()?.view);
  const over = (proto, name, f) => { const was = proto[name]; Object.defineProperty(proto, name, { configurable: true, writable: true, value: { [name](...a) { return inMod() ? f(this.valueOf(), ...a) : was.apply(this, a); } }[name] }); };
  // Function by its other way in, (() => {}).constructor: Node's own would lead a mod to Node's process.
  for (const f of [function () {}, async () => {}, function* () {}, async function* () {}]) {
    const proto = Object.getPrototypeOf(f), own = proto.constructor;
    Object.defineProperty(proto, "constructor", { configurable: true, get: () => (inMod() ? NoFunction : own), set(v) { Object.defineProperty(this, "constructor", { configurable: true, writable: true, value: v }); } });
  }
  over(Number.prototype, "toLocaleString", String);
  over(BigInt.prototype, "toLocaleString", String);
  over(String.prototype, "localeCompare", (a, b) => { const x = [...String(a).normalize()], y = [...String(b).normalize()]; for (let i = 0; i < x.length && i < y.length; i++) if (x[i] !== y[i]) return x[i].codePointAt(0) < y[i].codePointAt(0) ? -1 : 1; return Math.sign(x.length - y.length); });
  over(String.prototype, "toLocaleUpperCase", (s) => s.toUpperCase());
  over(String.prototype, "toLocaleLowerCase", (s) => s.toLowerCase());
}
const drained = () => new Promise((r) => process.nextTick(r));
let count = 0;

export class Host extends Person {
  constructor(state, { mods, layout, only = false, size = null } = {}) {
    super();
    install();
    speak();
    this.id = `${process.pid.toString(36)}-${++count}`;
    this.modsDir = mods;
    this.state = state;
    this.home = state.home ?? ["", "home", "sam"].join("/");
    this.app = `${this.home}/.config/herdr-app`;
    this.now = Number(state.now);
    this.made = Number(state.made ?? state.now); // when the repos' commits are counted back from
    this.window = { width: 1280, height: 860, ...size };
    this.layout = layout;
    this.only = only;
    this.als = RUNNING;
    this.events = []; // what's due: { due, kind, what, fn, bg, mod }
    this.asks = [];
    this.errors = [];
    this.views = []; // bottom first; a view: { mod, props, inst, tree, overlay, … }
    this.sharedKeys = new Map(Object.entries({ layout: "workspaces", ...state.shared }).map(([k, v]) => [k, copy(v)]));
    this.stores = new Map();
    this.commands = new Map(); // mod -> { waiting: [resolve], queue: [command] }
    this.watches = new Set();
    this.bindings = [];
    this.busy = 0; // files of the package being loaded: the run's clock stands still for them
    this.seq = 0;
    this.files = new Files(() => this.now, (p, list) => this.asset(p, list));
    this.files.mkdir("/tmp", this.now - 3600e3); // every computer has it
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
    // A dialog or popup takes the keyboard as it opens; a mod that takes it while it loads has it then.
    if (["dialog", "popup"].includes(view.overlay?.kind)) this.focusOn(null);
    this.busy++;
    try {
      if (!existsSync(join(this.modsDir, mod, "main.js"))) throw new Error(`there's no mod named ${mod} in mods/`);
      const m = await this.als.run({ ...this.here, view }, () => bring(`${this.modsUrl()}${mod}/main.js?drive=${this.id}`));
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
  // How big an element is, near enough: what it says itself, else what its parent has, less what the parts beside it say
  // they take. (In the window's own pixels, as Herdr tells it: the mod's times the zoom.)
  sizeOf(el, view) {
    const zoom = this.state.settings?.zoom ?? 1, set = (e, name) => (typeof e.is_[name] === "number" && e.is_[name] > 1 ? e.is_[name] * zoom : null);
    const side = (e, name, across) => {
      const own = set(e, name);
      if (own !== null) return own;
      const p = e.parent_;
      if (!p) return view[across ? "width" : "height"] ?? this.window[across ? "width" : "height"];
      const beside = isRow(p) === across ? p.kids_.reduce((n, k) => n + (k instanceof El && k !== e ? set(k, name) ?? 0 : 0), 0) : 0;
      return Math.max(0, side(p, name, across) - beside);
    };
    return { width: side(el, "w", true), height: side(el, "h", false) };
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
    const cwd = opts?.cwd ?? this.home;
    const a = this.ask("exec", [cmd, ...args].map(quoted).join(" "), { cmd, args, full: this.short([cmd, ...args].join(" ")), cwd: this.short(cwd), on: opts?.on ?? null });
    // No "~" here, nor a folder that isn't there: Herdr can't start a program in it. What another machine has isn't known.
    const nowhere = !opts?.on && (!String(cwd).startsWith("/") || !this.files.isDir(cwd));
    this.busy++;
    let r;
    try { r = await answer(this, cmd, args, { cwd, on: opts?.on ?? null, nowhere }); } finally { this.busy--; }
    if (r.nowhere) { a.answered = null; a.note = `it can't start in ${this.short(cwd) || "no folder"}`; throw new Error(`\`herdr.exec\`: cannot run ${cmd}: No such file or directory (os error 2)`); }
    a.read = !r.wrote && isRead(cmd, args);
    if (a.read) a.quiet = true;
    a.answered = r.none ? null : r.code;
    a.note = r.note ?? (nowhere && !String(cwd).startsWith("/") ? `the answer is --state's: Herdr can't start it in "${cwd}"` : null);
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
    const more = { overlay: { id, kind, key: spec.key, modal: Boolean(spec.modal), layout: Boolean(spec.layout) }, width: px(spec.width, this.window.width), height: px(spec.height, this.window.height) };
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
  keys() { return this.state.keys ?? []; }
  herdrs(name) { this.run(name); }
  block(id, f) { const go = (n) => { if (!n || typeof n !== "object") return; if (n.id === id) f(n); for (const v of Object.values(n)) go(v); }; if (id) go(this.layout); }
  meta(mod) { try { return JSON.parse(readFileSync(join(this.modsDir, String(mod), "mod.json"), "utf8")); } catch { return null; } }
  command(mod, c) {
    const q = this.commands.get(mod) ?? { waiting: [], queue: [] };
    this.commands.set(mod, q);
    if (q.waiting.length) for (const r of q.waiting.splice(0)) this.due(1, "answer", `${mod}.${c}`, () => r(c));
    else q.queue.push(c);
  }

  // --- text ---------------------------------------------------------------------------------------------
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
      enter_: () => { s.replace("\n"); s.fire("change"); },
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
    // The run's clock, for the package's own commands (Node runs those) and, with the engine's words, for the mods.
    this.NodeClock ??= class Date extends Real { constructor(...a) { if (a.length) super(...a); else super(host.now); } static now() { return host.now; } };
    if (!this.Clock) {
      const { toDateString: day, toTimeString: hour } = Real.prototype, time = function () { return hour.call(this).replace(/ \(.*\)$/, ""); };
      this.Clock = class Date extends this.NodeClock {};
      const words = { toLocaleDateString: dated(WORDS.date), toLocaleTimeString: dated(WORDS.time), toLocaleString: dated((d) => `${WORDS.date(d)}, ${WORDS.time(d)}`), toTimeString: dated((d) => time.call(d)), toString: dated((d) => `${day.call(d)} ${time.call(d)}`) };
      for (const [name, value] of Object.entries(words)) Object.defineProperty(this.Clock.prototype, name, { configurable: true, writable: true, value });
    }
    const no = (name, use) => () => { throw new TypeError(`\`${name}\` is not available in Herdr: ${use}`); };
    const log = (...a) => { this.ask("log", oneLine(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "), 400)); };
    this.world ??= { Date: this.Clock, console: { log, info: log, warn: log, error: log, debug: log }, window: { viewport_size: () => ({ ...this.window }), mouse_position: () => ({ x: this.window.width / 2, y: this.window.height / 2 }), paint_path: paintPath } };
    const g = this.world;
    g.global = g.globalThis = g;
    return {
      globalThis: g, global: undefined, window: g.window, Date: this.Clock, console: g.console, localStorage: this.stores.get(mod),
      fetch: async (url) => { const a = this.ask("fetch", String(url)); const f = this.state.fetch?.[String(url)]; a.answered = f ? f.status ?? 200 : null; if (!f) throw new Error(`drive: nobody gave an answer for ${url}`); const t = typeof f === "string" ? f : f.text ?? JSON.stringify(f.json ?? null); return { ok: (f.status ?? 200) < 400, status: f.status ?? 200, url: String(url), text: async () => t, json: async () => JSON.parse(t) }; },
      setTimeout: no("setTimeout", "use cx.timer.after(ms, callback)"), setInterval: no("setInterval", "use cx.timer.every(ms, callback)"), clearTimeout: no("clearTimeout", "cancel the handle cx.timer.after returns"), clearInterval: no("clearInterval", "cancel the handle cx.timer.every returns"),
      require: no("require", "use import"), Function: NoFunction,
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
    // What a mod's own file calls can reach: they read in the home and write in the app's folder, and nowhere else. A path
    // that isn't absolute counts from there: "~/x" is a folder named "~", as in Herdr.
    if (name === "fs/promises") {
      const at = (p, access) => {
        const root = access === "read" ? this.home : this.app, path = norm(String(p).startsWith("/") ? String(p) : `${root}/${p}`);
        if (path !== root && !path.startsWith(`${root}/`)) throw new TypeError(`\`${path}\` is outside every granted ${access} root; add its directory to capabilities.fs.${access} in the manifest`);
        return path;
      };
      const cannot = (what, path, access, why = "No such file or directory (os error 2)") => new Error(`cannot ${what} \`${path.slice((access === "read" ? this.home : this.app).length + 1)}\`: ${why}`);
      const change = (kind, p, content) => { const path = at(p, "write"); this.ask(kind, path, { content }); return path; };
      return {
        readFile: (p, enc) => { const path = at(p, "read"); return this.soon(`reading ${this.short(path)}`, () => { const t = files.read(path); if (t === null) throw cannot("read", path, "read", files.isDir(path) ? "Is a directory (os error 21)" : undefined); return enc ? t : new TextEncoder().encode(t); }); },
        writeFile: (p, t) => { const path = change("write", p, String(t)); return this.soon(`writing ${this.short(path)}`, () => { if (!files.isDir(up(path))) throw cannot("write", path, "write"); files.write(path, t); }); },
        readdir: (p, o) => { const path = at(p, "read"); return this.soon(`listing ${this.short(path)}`, () => { const l = files.list(path); if (!l) throw cannot("list", path, "read", files.has(path) ? "Not a directory (os error 20)" : undefined); return o?.withFileTypes ? l.map((n) => ({ name: n, isDirectory: () => files.isDir(`${path}/${n}`) })) : l; }); },
        exists: (p) => { const path = at(p, "read"); return this.soon(`looking for ${this.short(path)}`, () => files.has(path)); },
        unlink: (p) => { const path = change("delete", p); return this.soon(`deleting ${this.short(path)}`, () => { if (!files.has(path)) throw cannot("remove", path, "write"); if (files.isDir(path)) throw cannot("remove", path, "write", "Operation not permitted (os error 1)"); files.remove(path); }); },
        rmdir: (p) => { const path = change("delete", p); return this.soon(`deleting ${this.short(path)}`, () => { const l = files.list(path); if (!l || l.length) throw cannot("remove", path, "write", l ? "Directory not empty (os error 66)" : undefined); files.remove(path); }); },
        mkdir: (p, o) => { const path = at(p, "write"); return this.soon(`making ${this.short(path)}`, () => { if (o?.recursive) { files.mkdir(path); return; } if (files.has(path)) throw cannot("create", path, "write", "File exists (os error 17)"); if (!files.isDir(up(path))) throw cannot("create", path, "write"); files.mkdir(path); }); },
      };
    }
    const live = (k) => () => copy(this.state[k] ?? []);
    const agent = (key, label, color) => ({ key, name: label, icon: `icons/${key}.svg`, tint: true, tile: null, color, shell: false, agent: true, run: [key], installed: true });
    return {
      exec: (c, a, o) => this.exec(c, a, o), hc: (a) => this.exec("hc", a),
      home: () => this.home, appHome: () => this.app, checking: () => false,
      // Herdr's own two take a path as it is, from anywhere: one with "~" or a relative one finds nothing, and can't be written.
      readTextFile: (p) => this.soon(`reading ${this.short(p)}`, () => {
        const path = String(p);
        if (!path.startsWith("/")) return null;
        if (files.isDir(path)) throw new Error("`herdr.readTextFile`: Not a regular file");
        const t = files.read(path);
        if (t !== null && Buffer.byteLength(t) > LIMIT) throw new Error("`herdr.readTextFile`: Text file exceeds 1 MiB");
        return t;
      }),
      writeTextFile: (p, text, expected) => {
        const path = String(p), a = this.ask("write", path, { content: String(text) }), no = (why, note) => { a.note = `refused: ${note}`; return new Error(`\`herdr.writeTextFile\`: ${why}`); };
        return this.soon(`writing ${this.short(path)}`, () => {
          if (Buffer.byteLength(String(text)) > LIMIT) throw no("Text file exceeds 1 MiB", "it's over 1 MiB");
          if (!path.startsWith("/")) throw no("Read-only file system (os error 30)", "the path isn't absolute (Herdr doesn't know ~)");
          if (files.read(path) !== (expected ?? null)) throw no("The file changed outside Herdr. Reload before saving; your draft is still here.", "the file isn't what it was");
          files.write(path, text);
          return null;
        });
      },
      knownAgents: () => this.soon("the installed agents", () => copy(this.state.knownAgents ?? [agent("claude", "Claude Code", "#d97757"), agent("codex", "Codex", "#d7dae0")])),
      pickFolder: (o) => { this.ask("dialog", "the system's folder picker", { spec: copy(o ?? {}) }); return this.soon("the folder picker", () => (this.state.pickFolder ? full(this.state.pickFolder) : null)); },
      pickFiles: (o) => { this.ask("dialog", "the system's file picker", { spec: copy(o ?? {}) }); return this.soon("the file picker", () => (this.state.pickFiles ?? null)?.map(full) ?? null); },
      playSound: (s) => { this.ask("sound", String(s)); return null; },
      run: (n, a) => this.run(n, a), machines: () => copy(this.state.machines ?? [{ name: null, layout: "ready" }]),
      spaces: live("spaces"), agents: live("agents"), panes: live("panes"), terminals: live("terminals"),
      setAgentOrder: () => null, terminalRows: () => null, focused: () => copy(this.state.focused ?? null),
      layout: () => copy(this.layout), layoutOptions: () => copy(this.state.layoutOptions ?? {}), layouts: () => copy(this.state.layouts ?? ["workspaces"]), commands: () => [],
      window: () => ({ platform: this.state.platform ?? "macos", titlebar: "none", buttons: false, maximized: false, fullscreen: false, active: true, visible: true }),
      setWindowTitle: () => null, setBadge: () => null, placement: () => null,
      theme: () => ({ ...COLORS }), themes: () => copy(this.state.themes ?? [{ name: "one-dark", light: false, colors: { ...COLORS } }]), fonts: () => copy(this.state.fonts ?? ["Menlo", "Monaco"]),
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
        if (!String(path).startsWith("/") || !files.has(path)) { const p = this.soon("watching a folder", () => { throw new Error(`\`herdr.watchFolder\`: ${path}: No such file or directory (os error 2)`); }); p.cancel = () => {}; return p; }
        const p = new Promise((r) => { done = r; }), seen = new Set();
        const w = { path: String(path).replace(/\/$/, ""), touch(f) { if (!seen.size) host.due(50, "answer", `changes under ${host.short(path)}`, () => { host.watches.delete(w); done([...seen]); }); seen.add(f); } };
        this.watches.add(w);
        p.cancel = () => { this.watches.delete(w); done([]); };
        return p;
      },
    };
  }

  end() { runs.delete(this.id); this.events = []; for (const v of this.views) v.closed = true; this.views = []; }
}
