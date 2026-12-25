#!/usr/bin/env node
// Draws a mod's own code and presses its controls, with no window and no Herdr: for trying a change before saying it's
// done, and for the tests in tests/. Nothing real is touched: files, programs, the clock and Herdr itself are stand-ins
// in memory, made anew for each run (scripts/drive/). What the mod asks for is listed, never done.
//
//   node scripts/drive.mjs <mod>                          its words, then its controls: id, kind, words, tooltip
//   node scripts/drive.mjs <mod> <step>...                the same after the steps, and what the mod asked for on the way
//     press <id>          a click                           right <id>    a right-click        double <id>   a double click
//     type <id> <text>    in place of what the box holds    key <name>    enter, escape, down, cmd-enter …
//     wait <ms>           time passing (5 s at most each)   look          print the screen here too
//   --state <file>        a JSON file in place of the demo workspaces (below)
//   --empty               a computer with no workspaces
//   --workspace <id>      the workspace that's shown (acme)
//   --props <json>        the mod's props, for a dialog or a menu (what openOverlay gives it)
//   --size <w>x<h>        the window's size (1280x860)
//   --all                 every call the mod made, reads and background looks included
//   --json                the screen, its controls and the calls as JSON
//
// The demo workspaces are Acme and Blog (scripts/drive/demo.mjs). A time in a screen is the run's own: it stands still
// while nothing waits, and starts at the same moment each run.
// Exit code: 0, or 1 when an id isn't there or can't be pressed (the ids that can are named), or when a draw or a handler
// throws (the error with its file and line); 2 for a wrong command line.
//
// --state <file>: any of these, each in place of the demo's; "~" and $HOME are the run's home.
//   { "now": ms, "workspace": "acme",                 the one that's shown (else the first in files)
//     "files": { "~/.herdr/workspaces/acme/tasks/a.md": "text" | { "text": "…", "at": ms } | { "link": "~/…" }, "~/folder/": null },
//     "repos": { "~/work/acme/api": { "remote", "commits", "branches", "remotes", "worktrees" } },      as in demo.mjs
//     "programs": { "git status": "text" | { "code": 1, "stdout": "…" or JSON, "stderr": "…", "after": ms, "never": true } | [first call's, then …],
//                   "gh pr list in ~/work/acme/api": […], "/^npm (test|run)/": … },   the start of the call's words; longest wins
//     "github": { "user": "sam", "repos": { "acme/api": { "prs": [{ "number", "headRefName", … }] } } },
//     "shared": { "workspaces.…": … }, "localStorage": { "ws-board": { "key": "text" } }, "fetch": { "https://…": "text" | { "status", "json" } },
//     "spaces", "panes", "agents", "terminals", "focused", "machines", "knownAgents", "settings", "keys", "updates":   as herdr.d.ts has them,
//     "pickFolder": "~/x", "pickFiles": ["~/x"], "platform": "macos" | "linux" | "windows", "installed": ["claude", …] on the PATH,
//     "keep": true }                                    laid over the demo (files, repos, programs and shared key by key) instead of replacing it
//
// In a test (tests/*.test.mjs, run by scripts/check.sh):
//   import { open } from "../scripts/drive.mjs";
//   const screen = await open("ws-worktrees", { state, workspace, props, size });   state: as above, { keep: true, … } to add to the demo
//   (mods: another folder of mods, called "mods")
//   await screen.press(id) .right(id) .double(id) .type(id, text) .key(name) .wait(ms)
//   screen.text  screen.controls  screen.control(id)  screen.has(words)  screen.asked(kind?, pattern?)  screen.file(path)  screen.shared(key)
// A step that can't be done, or that makes the mod throw, rejects saying which screen, control and line.
import { readFileSync, readdirSync, existsSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Host } from "./drive/host.mjs";
import { lines } from "./drive/elements.mjs";
import { makeRepos } from "./drive/git.mjs";
import { demo, empty, NOW } from "./drive/demo.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const modsIn = (dir = join(ROOT, "mods")) => readdirSync(dir).filter((m) => existsSync(join(dir, m, "main.js"))).sort();
const KEYED = ["files", "repos", "programs", "shared", "localStorage", "fetch"];
const LISTS = ["agents", "terminals", "panes", "spaces"];

function stateOf(given) {
  if (given === "empty") return empty();
  if (!given) return demo();
  const { keep, ...s } = given, base = keep ? demo(s.now ?? NOW) : { ...empty(s.now ?? NOW), files: s.files ? {} : empty().files };
  const out = { ...base, ...s };
  if (keep) for (const k of KEYED) if (base[k] || s[k]) out[k] = { ...base[k], ...s[k] };
  return out;
}
// The places the layout has for a mod: its props and size in each. A pane's header is told its pane, as Herdr does.
function placesOf(layout, mod, pane = null, size = null) {
  const all = [];
  // (box: the room there is, where the window's size is given.)
  const go = (n, box, header = false, id = null, hidden = null) => {
    if (!n || typeof n !== "object") return;
    id = n.id ?? id; // the block's, and the hidden one it's in
    if (n.hidden) hidden = n.id;
    if (n.mod === mod) all.push({ id, hidden, props: header && pane ? { pane, ...n.props } : n.props ?? null, ...box });
    const kids = Array.isArray(n.children) ? n.children : [], side = n.type === "row" ? "width" : n.type === "column" ? "height" : null;
    const taken = kids.reduce((t, c) => t + (c.hidden ? 0 : c.size?.px ?? 0), 0);
    for (const c of kids) go(c, side ? { ...box, [side]: c.size?.px ?? (box[side] === undefined ? undefined : box[side] - taken) } : box, header, id, hidden);
    for (const [k, v] of Object.entries(n)) if (k !== "props" && k !== "children") go(v, box, header || k === "header", id, hidden);
  };
  go(layout, { ...size });
  return all;
}
// Where it's drawn when nobody says: as a full-size screen ({ screen: true }), else its first place.
export const placeOf = (...a) => { const all = placesOf(...a); return all.find((p) => p.props?.screen) ?? all[0] ?? null; };
// The view a full-size screen's block is ("screen-board": board), as shared "workspaces.screen" names it.
export const screenOf = (place) => /^screen-(.+)$/.exec(place?.id ?? "")?.[1] ?? null;
export const layoutIn = (root) => { try { return JSON.parse(readFileSync(join(root, "layouts/workspaces.json"), "utf8")); } catch { return {}; } }; // {}: a mod tried on its own
// The props of a mod's other places in the layout (the sidebar's footer, say): check-screens.mjs draws those too.
export const otherPlaces = (mod) => { const layout = layoutIn(ROOT), first = JSON.stringify(placeOf(layout, mod)?.props ?? null); return [...new Set(placesOf(layout, mod).map((p) => JSON.stringify(p.props)))].filter((p) => p !== first).map((p) => JSON.parse(p)); };

const NAMES_PROJECTS = ["ws-agents", "ws-changes", "ws-files"];

class Failed extends Error {}
class Screen {
  constructor(host, mod) { this.host = host; this.mod = mod; this.main = null; this.said = 0; }
  // What went wrong in the mod, as one line with its place.
  check(step) {
    const e = this.host.errors[0];
    if (!e) return;
    const what = `${this.name()}: ${step ? `${step}: ` : ""}${e.mod && e.mod !== this.mod ? `${e.mod}, ` : ""}${e.doing} threw: ${e.message}${e.at && !e.message.includes(e.at) ? ` (${e.at})` : ""}`;
    this.host.errors = [];
    throw Object.assign(new Failed(what), { cause: e.error });
  }
  name() { const top = this.host.shown().at(-1); return top && !top.main ? `${this.mod} › ${top.mod}` : this.mod; }
  async step(what, act) {
    if (process.env.DRIVE_TRACE) console.log(`drive> ${this.name()} after ${what}`); // for reporter.mjs: where a test had got to
    const from = this.host.asks.length;
    this.seen = new Map();
    this.host.onDraw = () => this.note();
    const r = await this.host.als.run({ view: null, bg: false }, act);
    this.check(what);
    await this.host.settle();
    this.host.onDraw = null;
    this.check(what);
    this.from = from;
    return r;
  }
  note() { for (const l of this.lines()) this.seen?.set(l, this.host.now); }
  cannot(id, verb, r) {
    const on = this.host.ids(), below = !r && this.host.shown().some((v) => this.host.covered(v) && this.host.controls(v).some((c) => c.id === this.host.short(id)));
    const why = r === "off" ? `"${id}" is switched off (disabled)` : r === "button" ? `"${id}" is a button, not a text box` : below ? `a dialog covers "${id}"` : `nothing to ${verb} at "${id}"`;
    const list = verb === "type in" ? this.controls.filter((c) => c.kind === "text box").map((c) => c.id) : on;
    throw new Failed(`${why} in ${this.name()}. On the screen: ${list.length ? list.join(", ") : verb === "type in" ? "no text box" : "nothing that can be pressed"}`);
  }
  async pressed(id, button, count) { await this.step(`press ${id}`, async () => { const r = await this.host.press(id, button, count); if (r !== "ok") this.cannot(id, "press", r); }); return this; }
  press(id) { return this.pressed(id, "left", 1); }
  right(id) { return this.pressed(id, "right", 1); }
  double(id) { return this.pressed(id, "left", 2); }
  async type(id, text) { await this.step(`type ${id}`, () => { const r = this.host.type(id, text); if (r !== "ok") this.cannot(id, "type in", r); }); return this; }
  async key(name) { await this.step(`key ${name}`, () => { this.took = this.host.key(name); }); return this; }
  async wait(ms) { if (!(Number(ms) >= 0)) throw new Failed(`wait takes milliseconds, not "${ms}"`); const until = this.host.now + Number(ms); while (this.host.now < until) { this.host.due(until - this.host.now, "sleep", "wait", () => {}); await this.step("wait", () => {}); } return this; }
  // Everything still due, timers too, 5 s at most; what's left over is in `waiting`.
  async settle() { this.host.onDraw = () => this.note(); await this.host.settle({ full: true }); this.host.onDraw = null; this.check("waiting"); return this; }
  get waiting() { return this.host.waiting ?? []; }

  views() { return this.host.shown(); }
  lines() { return this.views().flatMap((v) => lines(v.tree)); }
  get text() { return this.lines().join("\n"); }
  // The controls that can be reached now: { id, kind, words, tip, off, in }.
  get controls() { return this.views().filter((v) => !this.host.covered(v)).flatMap((v) => this.host.controls(v).map(({ el: _el, ...c }) => ({ ...c, in: v.mod }))); }
  control(id) { const c = this.controls.find((x) => x.id === this.host.short(id)); if (!c) throw new Failed(`${this.name()} has no control "${id}". On the screen: ${this.controls.map((x) => x.id).join(", ") || "none"}`); return c; }
  has(words) { return words instanceof RegExp ? words.test(this.text) : this.text.replace(/\s+/g, " ").includes(words); }
  // What the mods asked for, all of it: exec, write, delete, run (Herdr's commands), dialog, close, toast, open, copy, fetch, log.
  asked(kind = null, pattern = null) { return this.host.asks.filter((a) => (!kind || a.kind === kind) && (!pattern || [a.text, a.full ?? ""].some((t) => (pattern instanceof RegExp ? pattern.test(t) : t.includes(pattern))))); }
  file(path) { return this.host.files.read(this.host.full(path)); }
  shared(key) { const v = this.host.sharedKeys.get(key); return v === undefined ? null : JSON.parse(JSON.stringify(v)); }
  close() { this.host.end(); }
}

// Draws a mod and waits until it has read what it shows. The package's switcher runs beside it, as in the app, since it's
// what gives every screen its workspaces (alone: true leaves it out: only the state's own shared keys then).
export async function open(mod, { state = null, workspace = null, props, size = null, mods = join(ROOT, "mods"), alone = false } = {}) {
  if (!existsSync(join(mods, mod, "main.js"))) throw new Failed(`there's no mod named ${mod}. In mods/: ${modsIn(mods).join(", ")}`);
  if (basename(realpathSync(mods)) !== "mods") throw new Failed(`the folder of the mods has to be called "mods", not ${mods}`);
  const layout = layoutIn(ROOT), s = stateOf(state), host = new Host(s, { mods: realpathSync(mods), layout, size });
  for (const k of [...LISTS, "focused"]) s[k] = s[k] && JSON.parse(JSON.stringify(s[k]).replaceAll('"~/', `"${host.home}/`));
  host.repos = makeRepos(s.repos, host);
  for (const r of Object.values(s.github?.repos ?? {})) for (const p of r.prs ?? []) if (!p.headRefOid) for (const g of host.repos) { const id = g.refs.get(`refs/remotes/origin/${p.headRefName}`); if (id) p.headRefOid = id; }
  const screen = new Screen(host, mod), place = placeOf(layout, mod, s.focused?.pane, host.window), meta = host.meta(mod), given = props === undefined ? place?.props ?? null : props;
  const active = workspace ?? s.workspace ?? Object.keys(s.files ?? {}).map((f) => /^~\/\.herdr\/workspaces\/([^/.]+)\/workspace\.jsonc$/.exec(f)?.[1]).find(Boolean) ?? null, key = screenOf(place) ?? mod.replace(/^ws-/, "");
  if (active) { host.sharedKeys.set("workspaces.active", active); const sp = s.spaces?.find((x) => x.folder?.includes(`/work/${active}/`)); if (sp) for (const x of s.spaces) x.active = x === sp; }
  return host.als.run({ view: null, bg: false }, async () => {
    const beside = !alone && mod !== "ws-switcher" && existsSync(join(mods, "ws-switcher/main.js"));
    if (beside) {
      // The package's settings as the Agents list reads them for every screen.
      const own = join(mods, "ws-agents/settingsfacts.js");
      if (s.shared?.["workspaces.settings"] === undefined && existsSync(own)) { const { parseSettings } = await host.bring(`${host.modsUrl()}ws-agents/settingsfacts.js?drive=${host.id}`); host.sharedKeys.set("workspaces.settings", parseSettings(host.files.read(`${host.home}/.herdr/settings.jsonc`))); }
      await host.mount("ws-switcher", placeOf(layout, "ws-switcher")?.props ?? null, { width: 260 });
      await host.settle();
      screen.check();
      // A full-size screen is opened as its tab in the bar opens it.
      if (given?.screen) { host.module("herdr", "ws-tabs").setShared("workspaces.view", [{ id: "drive", key, at: host.now }]); await host.settle(); if (screen.shared("workspaces.screen")?.screen !== key) host.module("herdr", "ws-switcher").setShared("workspaces.screen", { ws: screen.shared("workspaces.active"), screen: key, at: host.now }); screen.check(); }
    }
    // The Projects list names the projects the Agents list, Changes and Files show, from the sidebar beside them.
    if (beside && NAMES_PROJECTS.includes(mod) && existsSync(join(mods, "ws-spaces/main.js"))) { await host.mount("ws-spaces", null, { width: 260 }); await host.settle(); screen.check(); }
    host.step = 0;
    // One the layout has no place for is a dialog or a menu: it opens as one, and closes itself.
    const w = place ? null : { kind: "dialog", ...meta?.overlay }, px = (v) => (v > 1 ? v : undefined);
    screen.main = await host.mount(mod, w ? { overlay: "main", ...given } : given, { main: true, ...(w ? { overlay: { id: "main", kind: w.kind } } : {}), width: place?.width ?? px(w?.width), height: place?.height ?? px(w?.height) });
    await host.settle();
    screen.check();
    if (process.env.DRIVE_TRACE) console.log(`drive> ${mod} as it opens`);
    return screen;
  });
}

// --- the command -----------------------------------------------------------------------------------------------------
const pad = (s, n) => (s.length >= n ? `${s} ` : s.padEnd(n));
function controlLines(all) {
  const w = Math.min(44, Math.max(0, ...all.map((c) => c.id.length)) + 2);
  return all.map((c) => `  ${pad(c.id, w)}${pad(c.kind, 10)}"${c.words}"${c.tip ? `    tooltip "${c.tip}"` : ""}${c.off ? "    (disabled)" : ""}`);
}
const answered = (a) => (a.kind !== "exec" && a.kind !== "fetch" ? (a.note ? `   (${a.note})` : "") : a.answered === null ? `   nobody gave it an answer${a.note ? ` (${a.note})` : ""}` : `   answered: ${a.answered}${a.note ? ` (${a.note})` : ""}`);
// What's printed: { views (Person.painted()), asks, brief (words that came and went), waiting }, from the stand-in or from
// the sandbox's window (drive/sandbox.mjs), in the same words.
export function report({ mod, views, asks = [], brief = [], waiting = [] }, { all = false, steps = true, done = "nothing was run" } = {}) {
  const out = [];
  for (const v of views) {
    if (v !== views[0] || !v.main) out.push(...(v !== views[0] ? [""] : []), `${v.kind === "popup" ? "Menu" : v.kind === "window" ? "Window" : "Dialog"}: ${v.mod}`);
    out.push(...v.lines);
    if (v.covered) out.push(`(${v.controls.length} controls, under the dialog)`);
    else out.push("Controls", ...(v.controls.length ? controlLines(v.controls) : ["  none"]));
  }
  if (!views.length) out.push("(closed: nothing is on the screen)");
  if (brief.length) out.push("Shown for a moment", ...brief.slice(0, 12).map((l) => `  ${l}`), ...(brief.length > 12 ? [`  … ${brief.length - 12} more lines`] : []));
  const told = asks.filter((a) => (steps || all || a.mod === mod) && (all || !a.quiet || (a.kind === "exec" && a.answered === null && !a.bg)));
  const label = (a) => `${a.mod && a.mod !== mod ? `   [${a.mod}]` : ""}${all && a.bg ? "   [background]" : ""}`;
  if (told.length) out.push(`${steps ? "Asked for" : "Asked for while opening"} (${done})`, ...told.map((a) => `  ${pad(a.kind, 7)}${a.text.length > 400 ? `${a.text.slice(0, 399)}…` : a.text}${answered(a)}${a.held ? "   held back" : ""}${label(a)}`));
  const more = asks.length - told.length;
  if (more && steps) out.push(`${told.length ? "" : "Asked for nothing. "}${more} read${more > 1 ? "s" : ""} and background call${more > 1 ? "s" : ""} not listed (--all lists them)`);
  if (waiting.length) out.push("Still waiting after 5 s", ...waiting.slice(0, 8).map((w) => `  ${w}`));
  return out.join("\n");
}
// The same for a screen of the stand-in's. brief: what showed after the last step and went again on its own.
function told(screen, { from = 0, steps = true, ...more } = {}) {
  const now = new Set(screen.lines()), brief = steps ? [...(screen.seen ?? [])].filter(([l]) => !now.has(l) && !screen.first?.has(l)).map(([l]) => l) : [];
  return report({ mod: screen.mod, views: screen.host.painted(), asks: screen.host.asks.slice(from), brief, waiting: screen.waiting }, { steps, ...more });
}

const ARGS = { press: 1, right: 1, double: 1, type: 2, key: 1, wait: 1, look: 0 };
// "press a type b text" as [["press", "a"], …], or what's wrong with it.
export function stepsOf(rest) {
  const steps = [];
  while (rest.length) {
    const verb = rest.shift(), n = ARGS[verb];
    if (n === undefined) return `"${verb}" isn't a step: ${Object.keys(ARGS).join(", ")}`;
    if (rest.length < n) return `${verb} needs ${n > 1 ? "an id and the text" : verb === "wait" ? "milliseconds" : verb === "key" ? "a key's name" : "an id"}`;
    if (verb === "wait" && !(/^\d+$/.test(rest[0]) && Number(rest[0]) <= 5000)) return `wait takes milliseconds, 5000 at most, not "${rest[0]}"`;
    steps.push([verb, ...rest.splice(0, n)]);
  }
  return steps;
}
async function main(argv) {
  const usage = (why) => { console.error(`drive: ${why}`); return 2; };
  const o = {}, words = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (["--state", "--workspace", "--props", "--size"].includes(a)) { if (argv[i + 1] === undefined) return usage(`${a} needs a value`); o[a.slice(2)] = argv[++i]; } else if (["--all", "--json", "--empty", "--help"].includes(a)) o[a.slice(2)] = true;
    else if (a.startsWith("--") && ARGS[words.at(-2)] !== 2) return usage(`there's no ${a} (node scripts/drive.mjs --help)`); else words.push(a);
  }
  const [mod, ...rest] = words;
  if (o.help || !mod) { console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1).filter((l, i, all) => all.slice(0, i + 1).every((x) => x.startsWith("//"))).map((l) => l.slice(3)).join("\n")); return o.help ? 0 : 2; }
  const steps = stepsOf(rest);
  if (typeof steps === "string") return usage(steps);
  let state = o.empty ? "empty" : null, props, size = null;
  try { if (o.state) state = JSON.parse(readFileSync(resolve(o.state), "utf8")); } catch (e) { return usage(`--state ${o.state}: ${e.message}`); }
  try { if (o.props) props = JSON.parse(o.props); } catch (e) { return usage(`--props: ${e.message}`); }
  if (o.size) { const m = /^(\d+)x(\d+)$/.exec(o.size); if (!m) return usage("--size takes 1280x860"); size = { width: Number(m[1]), height: Number(m[2]) }; }
  let screen;
  try {
    screen = await open(mod, { state, workspace: o.workspace, props, size });
    if (!steps.length) await screen.settle();
    const from = steps.length ? screen.host.asks.length : 0;
    for (const [verb, ...a] of steps) {
      if (verb === "look") { console.log(`${told(screen, { from: screen.host.asks.length, steps: false })}\n`); continue; }
      screen.first = new Set(screen.lines());
      await screen[verb](...a);
      if (verb === "key" && screen.took === "nothing") console.log(`(key ${a[0]}: nothing on the screen took it)`);
    }
    if (steps.length) { screen.seen ??= new Map(); screen.note(); await screen.settle(); }
    if (o.json) console.log(JSON.stringify({ mod, text: screen.lines(), controls: screen.controls, asked: screen.host.asks.slice(from).map(({ spec: _s, ...a }) => a), waiting: screen.waiting }, null, 2));
    else console.log(told(screen, { from, all: o.all, steps: steps.length > 0 }));
    return 0;
  } catch (e) {
    if (!(e instanceof Failed)) throw e;
    if (screen) { const asks = screen.host.asks.filter((a) => a.step === screen.host.step && a.step && !a.quiet); if (asks.length) console.log(["Asked for before that (nothing was run)", ...asks.map((a) => `  ${pad(a.kind, 7)}${a.text}`)].join("\n")); }
    console.error(`drive: ${e.message}`);
    return 1;
  } finally { screen?.close(); }
}
// A loop a mod leaves behind never keeps the command from ending.
if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
