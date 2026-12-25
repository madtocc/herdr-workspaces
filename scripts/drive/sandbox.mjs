#!/usr/bin/env node
// `sandbox.sh drive …`: the driver's commands on the sandbox's real window. Run by scripts/sandbox.sh, which gives the
// sandbox's folder and its environment; its help is there.
//
//   sandbox.mjs <root> demo                  the demo workspaces on disk (what `up` shows)
//   sandbox.mjs <root> spaces                their spaces and agents, once the window is there
//   sandbox.mjs <root> drive <mod> <step>…   one screen, its steps, and a picture
//   sandbox.mjs <root> compare [mod]…        every mod, here and in the stand-in
//
// The driver (window.mjs with what it needs, as one file) goes beside each mod in the sandbox's own app folder, and each
// file's imports of Herdr's modules are led through it. `sync` copies the mods in again, which takes all of that away.
// Every name it writes there starts with MARK; scripts/check.sh fails when the package's own mods/ holds one.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { open, report, stepsOf, modsIn, placeOf, screenOf, layoutIn } from "../drive.mjs";
import { isRead } from "./programs.mjs";
import { quoted } from "./host.mjs";
import { AGENT, patched } from "./window.mjs";
import { demo } from "./demo.mjs";
import { bareOf, put as write_, run, writeDemo } from "./disk.mjs";
import { foreign, linked, writes } from "./inside.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), PACKAGE = join(HERE, "../.."), MARK = "ws-drive";
const [ROOT = "", verb, ...argv] = process.argv.slice(2);
class Stop extends Error {}
const stop = (why) => { throw new Stop(why); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = join(ROOT, "home"), app = join(home, ".config/herdr-app"), dir = join(ROOT, "drive"), mods = join(app, "mods");
// Nothing is written outside the sandbox's folder: its home must be this run's, and its app folder really in there.
function mine() {
  if (!ROOT || process.env.HOME !== home || process.env.HERDR_APP_HOME !== app) stop("run it through scripts/sandbox.sh");
  const why = foreign(ROOT) ?? linked(ROOT, writes(ROOT));
  if (why) stop(why);
}
// Before files with names of their own are written or deleted: no link on the way to them either.
const clear = (paths) => { const why = linked(ROOT, paths.map((p) => relative(ROOT, p))); if (why) stop(why); };
const put = (path, ...a) => { clear([path]); write_(path, ...a); };
const short = (s) => String(s).split(join(realpathSync(ROOT), "home")).join("~").split(home).join("~"); // (macOS's /tmp is a link)
const herdr = (...a) => { const r = spawnSync("herdr-app", a, { encoding: "utf8" }); let v = {}; try { v = JSON.parse(r.stdout); } catch { v = { text: r.stdout.trim() }; } if (r.status !== 0 && !v.error) v.error = r.stderr.trim() || "it didn't answer"; return v; };
const shot = (file = join(dir, "frame.png")) => { const r = herdr("shot", file); if (r.error) stop(`no picture: ${r.error}`); return file; };

// --- the driver, laid beside the mods ----------------------------------------------------------------------------------
// The pure files as one: each a function that gives its exports, so none sees another's names.
export function bundle(cfg) {
  const out = [];
  for (const name of ["names", "elements", "person", "window"]) {
    const src = readFileSync(join(HERE, `${name}.mjs`), "utf8"), names = [...src.matchAll(/^export (?:const|class|function\*?|async function) (\w+)/gm)].map((m) => m[1]);
    out.push(`const ${name}_ = (() => {\n${src.replace(/^import \{([^}]*)\} from "\.\/(\w+)\.mjs";$/gm, (_m, n, f) => `const {${n.replace(/ as /g, ": ")}} = ${f}_;`).replace(/^export (?=const|class|function|async)/gm, "")}\nreturn { ${names.join(", ")} };\n})();`);
  }
  return `// ${MARK}: scripts/drive's driver, in the sandbox only.\n${out.join("\n")}\nexport const D = window_.driver(${JSON.stringify(cfg)});\n`;
}
const KIT = ["View", "div", "svg", "image", "h_flex", "v_flex", "Input", "InputState", "Textarea", "TextareaState", "Editor", "EditorState", "Popup", "TextView", "Scrollbar", "h_resizable", "v_resizable", "resizable_panel", "v_virtual_list", "h_virtual_list"];
const HERDR = ["exec", "hc", "run", "openOverlay", "closeOverlay", "notify", "writeTextFile", "readTextFile", "knownAgents", "pickFolder", "pickFiles", "playSound", "setBadge", "window"];
const FS = ["readFile", "writeFile", "readdir", "exists", "unlink", "rmdir", "mkdir"];
const passed = (names, from) => names.map((n) => `export const ${n} = ${from}.${n};`).join("\n");
const files = (mod, core) => ({
  [`${MARK}-core.js`]: core,
  [`${MARK}-kit.js`]: `import * as K from "gpui-kit";\nimport * as B from "gpui-base";\nimport { props } from "herdr";\nimport { D } from "./${MARK}-core.js";\nconst kit = D.kit(K, B);\nexport * from "gpui-kit";\nexport * from "gpui-base";\nexport const View = kit.View(${JSON.stringify(mod)}, props);\n${passed(KIT.slice(1), "kit")}\n`,
  [`${MARK}-herdr.js`]: `import * as H from "herdr";\nimport { D } from "./${MARK}-core.js";\nconst h = D.herdr(H, ${JSON.stringify(mod)});\nexport * from "herdr";\n${passed(HERDR, "h")}\n`,
  [`${MARK}-fs.js`]: `import * as F from "fs/promises";\nimport { D } from "./${MARK}-core.js";\nconst f = D.files(F, ${JSON.stringify(mod)});\nexport * from "fs/promises";\n${passed(FS, "f")}\n`,
});
// Programs that would reach the person or the world: they say they did it, and write down what was asked.
const HELD = ["open", "xdg-open", "explorer.exe", "pbcopy", "gio", "osascript", "launchctl", "security", "curl", "wget", "ssh", "scp"];
function programs() {
  const bin = join(dir, "bin"), real = run("/bin/sh", ["-c", "command -v git; command -v hc"]).trim().split("\n"), sh = (name, body) => { put(join(bin, name), `#!/bin/sh\n${body}\n`); chmodSync(join(bin, name), 0o755); };
  const held = `printf '%s\\n' "\${0##*/} $*" | tr '\\n' ' ' >>'${dir}/held.log'; echo >>'${dir}/held.log'`;
  mkdirSync(bin, { recursive: true });
  for (const p of HELD) sh(p, `${held}\n${p === "pbcopy" ? "cat >/dev/null\n" : ""}exit ${p === "osascript" || p === "launchctl" || p === "security" ? 1 : 0}`);
  for (const p of ["claude", "codex", "agy", "antigravity", "pi", "opencode", "gemini", "grok", "copilot", "cursor-agent", "amp", "droid"]) sh(p, `${held}\necho 'Not logged in' >&2\nexit 1`);
  // What a mod puts in the Trash goes to a folder of the sandbox's, so its screen goes on as it would.
  sh("trash", `${held}\nmkdir -p '${dir}/trash'\nfor f; do case "$(cd "$(dirname "$f")" && pwd -P)/" in '${realpathSync(ROOT)}'/*) mv -f "$f" '${dir}/trash/' || exit 1 ;; esac; done`);
  sh("pbpaste", "exit 0");
  // git: a push is held back; what reads from origin reads the bare repos beside the sandbox's home.
  sh("git", `v=; skip=; for a; do [ -n "$skip" ] && { skip=; continue; }; case $a in -C|-c) skip=1 ;; -*) ;; *) v=$a; break ;; esac; done
case $v in
  push) ${held}; exit 0 ;;
  fetch|pull|ls-remote|clone|submodule) exec '${real[0]}' -c 'url.${join(ROOT, "remotes")}/.insteadOf=https://github.com/' -c protocol.https.allow=never -c protocol.ssh.allow=never "$@" ;;
esac
exec '${real[0]}' "$@"`);
  sh("gh", `WS_DRIVE_DIR='${dir}' exec '${process.execPath}' '${join(HERE, "gh.mjs")}' "$@"`);
  // hc: the sandbox's own core, but no agent is started on it.
  sh("hc", `case $1 in run) for a; do case \${a##*/} in ${String(AGENT.source).replace(/^\^\(|\)\$$/g, "")}) ${held}; echo '{"address":"t0","id":"held"}'; exit 0 ;; esac; done ;; esac\nexec '${real[1]}' "$@"`);
  sh("../run", `PATH='${bin}':"$PATH"; export PATH; HERDR_VAULT_KEY=file; export HERDR_VAULT_KEY; unset CLAUDECODE AI_AGENT CLAUDE_CODE_ENTRYPOINT; exec "$@"`);
}
const walk = (at) => readdirSync(at, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(at, e.name)).map((f) => join(e.name, f)) : [e.name]));
const same = (path, text) => existsSync(path) && readFileSync(path).equals(Buffer.from(text));
// This checkout's mods (or, live, the ones `sync` brought) over the sandbox's copies, each led through the driver. Files
// that are as they should be are left, so a second drive reloads nothing.
function lay({ live }) {
  mine();
  const d = demo(), from = live ? join(dir, "live") : join(PACKAGE, "mods"), // (demo: when it was written. A fresh one makes the driver another, so Herdr starts every mod over with it.)
    cfg = { demo: JSON.parse(readFileSync(join(dir, "demo.json"), "utf8")).now, home, real: realpathSync(home), dir, run: join(dir, "run"), programs: d.programs, knownAgents: [["claude", "Claude Code", "#d97757"], ["codex", "Codex", "#d7dae0"]].map(([key, name, color]) => ({ key, name, icon: `icons/${key}.svg`, tint: true, tile: null, color, shell: false, agent: true, run: [key], installed: true })) };
  if (live && !existsSync(from)) { mkdirSync(dir, { recursive: true }); for (const m of modsIn(mods).filter((x) => x.startsWith("ws-"))) for (const f of walk(join(mods, m))) if (!f.includes(MARK)) { const t = readFileSync(join(mods, m, f)); if (t.includes(`./${MARK}-`)) stop("this checkout's mods are in the sandbox: `sandbox.sh sync` first, then --live"); put(join(from, m, f), t); } }
  cfg.stamp = createHash("sha1").update(bundle(cfg)).digest("hex").slice(0, 10);
  const core = bundle(cfg);
  clear(modsIn(from).flatMap((m) => [...Object.keys(files(m, core)), ...walk(join(from, m))].map((f) => join(mods, m, f)))); // all of them first
  programs();
  let changed = 0;
  const write = (path, text, mode) => { if (same(path, text)) return; put(path, text); if (mode) chmodSync(path, mode); changed++; };
  for (const m of modsIn(from)) {
    const at = join(mods, m), all = walk(join(from, m)).filter((f) => !/(^|\/)\.|\.d\.ts$|jsconfig\.json$/.test(f));
    for (const [f, t] of Object.entries(files(m, core))) write(join(at, f), t);
    for (const f of all) {
      if (m === "ws-settings" && f === "main.js" && existsSync(join(at, f))) { const own = readFileSync(join(at, f), "utf8"); write(join(at, f), patched(own)); continue; } // the switcher writes this one from Herdr's own
      const t = readFileSync(join(from, m, f));
      write(join(at, f), /^[\w-]+\.js$/.test(f) ? patched(t.toString("utf8")) : t, statSync(join(from, m, f)).mode & 0o777);
    }
    if (existsSync(at)) for (const f of walk(at)) if (!all.includes(f) && !f.startsWith(MARK) && !/(^|\/)\.|\.d\.ts$|jsconfig\.json$/.test(f)) { rmSync(join(at, f)); changed++; }
  }
  const layout = readFileSync(join(live ? app : PACKAGE, "layouts/workspaces.json"), "utf8");
  // Only when it's another than the last time: Herdr writes in this file too (a bottom terminal that's open, a sidebar's
  // width), and that stays from one drive to the next.
  const laid = join(dir, "layout.json");
  if (!live && !same(laid, layout)) { write(join(app, "layouts/workspaces.json"), layout); put(laid, layout); }
  return { changed, stamp: cfg.stamp };
}

// --- talking to it --------------------------------------------------------------------------------------------------------
let stamp = null, n = Date.now();
// An order, and its answer; a picture is taken whenever the driver waits for the window to draw.
async function ask(o, { limit = 20000, quiet = false } = {}) {
  const file = join(dir, "answer.json"), id = ++n, until = Date.now() + limit;
  put(join(dir, "ask.new"), JSON.stringify({ n: id, ...o }));
  renameSync(join(dir, "ask.new"), join(dir, "ask.json"));
  let k = 0;
  while (Date.now() < until) {
    await sleep(60);
    let a = null;
    try { a = JSON.parse(readFileSync(file, "utf8")); } catch { continue; }
    if (a.n !== id || a.k === k || (stamp && a.stamp !== stamp)) continue;
    k = a.k;
    if (a.frame) { shot(); continue; }
    if (a.error) stop(`the driver in the window failed: ${a.error}`);
    return a;
  }
  if (quiet) return null;
  const why = herdr("status");
  return stop(`the window didn't answer (${o.do}). Its status: ${JSON.stringify(why.errors ?? why.error ?? why).slice(0, 600)}`);
}
async function ready(o) {
  mine();
  if (!existsSync(join(dir, "demo.json"))) stop("this sandbox has no demo of the driver's: `sandbox.sh down`, then `up`");
  const l = lay(o);
  stamp = l.stamp;
  if (l.changed) await sleep(1500); // Herdr reads changed mods again within a second
  for (let i = 0; i < 12; i++) { shot(); if (await ask({ do: "read" }, { limit: 2500, quiet: true })) return; }
  await ask({ do: "read" }, { limit: 2500 });
}
// What the screen holds once it's still: the window draws only for a picture, so a few are taken, and the last one counts.
async function settled(o = {}, picture = null) {
  let last = null, r = null;
  for (let i = 0; i < 24; i++) {
    shot(picture ?? undefined);
    r = await ask({ do: "read", ...o });
    const now = JSON.stringify([r.views, r.pending.length]);
    if (r.errors.length || (i >= 2 && r.there && !r.pending.length && now === last)) break;
    last = now;
    await sleep(i < 4 ? 250 : 500);
  }
  return r;
}
const heldNow = () => { const f = join(dir, "held.log"), t = existsSync(f) ? readFileSync(f, "utf8") : ""; if (t) rmSync(f); return t.split("\n").map((l) => l.trim()).filter(Boolean); };
// The window's calls as the stand-in words them.
function calls(asks, before = []) {
  const seen = new Set(before), tilde = short;
  return asks.map((a) => {
    const text = a.kind === "exec" ? tilde([a.cmd, ...a.args].map(quoted).join(" ")) : a.text, read = a.kind === "exec" && isRead(a.cmd, a.args);
    return { ...a, text, read, quiet: read || (!a.step && a.kind !== "dialog") || seen.has(text) };
  });
}
function opening(mod, props) {
  const layout = layoutIn(PACKAGE), place = placeOf(layout, mod), meta = JSON.parse(readFileSync(join(PACKAGE, "mods", mod, "mod.json"), "utf8")), own = props ?? place?.props ?? null;
  return { do: "open", mod, props: own, active: "acme", screen: own?.screen ? screenOf(place) : null, hidden: place?.hidden ?? null, ...(place && props === undefined ? {} : { overlay: { ...meta.overlay } }) };
}
const threw = (mod, step, r) => { const e = r.errors[0]; if (e) stop(`${mod}: ${step ? `${step}: ` : ""}${e.mod && e.mod !== mod ? `${e.mod}, ` : ""}${e.doing} threw: ${e.message}${e.at ? ` (${e.at})` : ""}`); };

async function drive(args) {
  const o = {}, words = [];
  for (let i = 0; i < args.length; i++) { const a = args[i]; if (["--shot", "--props", "--workspace"].includes(a)) o[a.slice(2)] = args[++i] ?? stop(`${a} needs a value`); else if (["--all", "--json", "--live", "--fresh", "--compare"].includes(a)) o[a.slice(2)] = true; else words.push(a); }
  if (o.compare) return compare(words, o);
  const [mod, ...rest] = words, steps = stepsOf(rest);
  if (!mod) stop("which mod? sandbox.sh drive <mod> [press <id>] …");
  if (!existsSync(join(PACKAGE, "mods", mod, "main.js"))) stop(`there's no mod named ${mod}. In mods/: ${modsIn().join(", ")}`);
  if (typeof steps === "string") stop(steps);
  if (o.shot && !/\.png$/.test(o.shot)) stop("--shot takes a file that ends in .png");
  await ready(o);
  heldNow();
  await ask({ ...opening(mod, o.props ? JSON.parse(o.props) : undefined), ...(o.workspace ? { active: o.workspace } : {}) });
  let r = await settled();
  threw(mod, null, r);
  if (!r.there) stop(`${mod} doesn't show in this window's layout`);
  let from = null, waiting = [];
  const opened = calls(r.asks).map((a) => a.text);
  for (const [v, ...a] of steps) {
    if (v === "look") { console.log(`${report({ mod, views: r.views })}\n`); continue; }
    const s = await ask({ do: v, args: a }, { limit: 30000 });
    from ??= s.from ?? null;
    const was = r;
    r = await settled({ from: from ?? undefined });
    if (r.errors.length) { const did = calls(r.asks, [...opened, ...(r.before ?? [])]).filter((x) => !x.quiet); if (did.length) console.log(["Asked for before that", ...did.map((x) => `  ${x.kind}  ${x.text}`)].join("\n")); }
    threw(mod, `${v} ${a[0]}`, r);
    if (s.result === "nothing") console.log(`(key ${a[0]}: nothing on the screen took it)`);
    else if (s.result !== "ok") stop(`${s.result === "off" ? `"${a[0]}" is switched off (disabled)` : s.result === "button" ? `"${a[0]}" is a button, not a text box` : was.covered.includes(a[0]) ? `a dialog covers "${a[0]}"` : `nothing to ${v} at "${a[0]}"`} in ${mod}. On the screen: ${was.ids.join(", ") || "nothing that can be pressed"}`);
    waiting = s.waiting ?? [];
  }
  if (o.shot) { const at = resolve(process.env.OLDPWD_ ?? process.cwd(), o.shot); mkdirSync(dirname(at), { recursive: true }); for (let i = 0; i < 3; i++) { shot(at); await sleep(300); } }
  const held = heldNow().map((l) => ({ kind: "held", text: short(l), step: 1, held: true, mod, answered: 0 }));
  const data = { mod, views: r.views, asks: [...calls(r.asks, [...opened, ...(r.before ?? [])]), ...held], waiting };
  console.log(o.json ? JSON.stringify(data, null, 2) : report(data, { all: o.all, steps: steps.length > 0, done: "in the sandbox; “held back” wasn't done" }));
  if (o.shot) console.log(`Picture: ${o.shot}`);
}

// --- both ways --------------------------------------------------------------------------------------------------------------
async function compare(only, o) {
  await ready(o);
  const made = JSON.parse(readFileSync(join(dir, "demo.json"), "utf8"));
  // The stand-in on what the window has at that moment: its files, its clock, its spaces, agents and terminals. (Not what
  // its switcher keeps for itself: the stand-in's own would take the window's for another window, in charge.)
  const read = (at, out = {}) => { for (const e of readdirSync(at, { withFileTypes: true })) { const p = join(at, e.name); if (e.isDirectory()) { if (!["runner", "windows", "cache"].includes(e.name)) read(p, out); } else if (e.isFile()) out[p.replace(home, "~")] = { text: readFileSync(p, "utf8"), at: statSync(p).mtimeMs }; } return out; };
  const back = (v) => JSON.parse(short(JSON.stringify(v ?? null)));
  const like = async () => {
    const { state } = await ask({ do: "dump" }), d = demo(made.now);
    return [state, { ...d, now: state.now, made: made.now, files: { ...d.files, ...read(join(home, ".herdr")), ...read(join(home, ".config/herdr-core/templates")) }, ...Object.fromEntries(["spaces", "agents", "panes", "terminals", "focused", "machines", "settings", "updates", "keys", "layouts", "themes", "fonts", "layoutOptions"].map((k) => [k, back(state[k])])) }];
  };
  let differ = 0;
  const less = (a, b, k) => [...a[k].keys()].filter((x) => !b[k].has(x));
  const both = async (mod) => {
    await ask(opening(mod));
    const r = await settled(), [state, s] = await like();
    const there = { ids: new Set(), words: new Set() }, here = { ids: new Set(), words: new Set() };
    const take = (into, views) => { for (const v of views.filter((x) => x.main)) { for (const c of v.controls) into.ids.add(c.id); for (const l of v.lines) for (const w of l.split(/ {2,}/)) { const t = w.replace(/\s+/g, " ").trim(); if (t) into.words.add(t); } } };
    take(there, r.views);
    let bad = r.errors[0] ? `the window's threw: ${r.errors[0].message} (${r.errors[0].at})` : r.there ? null : "the window doesn't show it";
    try { const screen = await open(mod, { state: s, workspace: "acme", size: state.size ? { width: Math.round(state.size.width), height: Math.round(state.size.height) } : null }); await screen.settle(); take(here, screen.host.painted()); screen.close(); } catch (e) { bad = `the stand-in's: ${e.message}`; }
    const lists = [["ids only in the window", less(there, here, "ids")], ["ids only in the stand-in", less(here, there, "ids")], ["words only in the window", less(there, here, "words")], ["words only in the stand-in", less(here, there, "words")]].filter(([, l]) => l.length);
    return { bad, lists, s, size: there };
  };
  for (const mod of only.length ? only : modsIn()) {
    let { bad, lists, s, size } = await both(mod);
    // One may still have been reading: looked at again before it's said to differ.
    if (bad || lists.length) { await sleep(1500); ({ bad, lists, s, size } = await both(mod)); }
    if (!bad && !lists.length) { console.log(`${mod}: the same (${size.ids.size} controls, ${size.words.size} words)`); continue; }
    differ++;
    put(join(dir, `state-${mod}.json`), JSON.stringify({ ...s, workspace: "acme" })); // the same again: node scripts/drive.mjs <mod> --state <this>
    console.log(`${mod}:${bad ? ` ${bad}` : ""}`);
    for (const [what, l] of lists) console.log(`  ${what}: ${l.slice(0, o.all ? 1e3 : 12).map((x) => (x.length > 90 ? `${x.slice(0, 89)}…` : x)).join(" | ")}${!o.all && l.length > 12 ? ` | … ${l.length - 12} more (--all)` : ""}`);
  }
  console.log(differ ? `${differ} differ` : "all the same");
}

// --- the demo in the sandbox ----------------------------------------------------------------------------------------------
function writeAll() {
  mine();
  if (existsSync(join(home, ".herdr/workspaces/acme"))) return;
  const at = Date.now(), d = demo(at), remotes = join(ROOT, "remotes"), repos = Object.entries(d.repos);
  clear([...repos.flatMap(([p, r]) => [p, ...Object.keys(r.worktrees ?? {})]), ...Object.keys(d.files)].map((p) => p.replace(/^~/, home).replace(/\/$/, "")).concat(repos.filter(([, r]) => r.remote).map(([, r]) => bareOf(remotes, r.remote))));
  const { github, now } = writeDemo(home, remotes, at);
  put(join(dir, "github.json"), JSON.stringify(github));
  put(join(dir, "demo.json"), JSON.stringify({ now }));
}
// The demo as it was before anything was pressed: its workspaces, repos and pull requests written again (sandbox.sh's
// fresh() closes the window first, and opens it after).
function again() {
  mine();
  const was = JSON.parse(readFileSync(join(dir, "demo.json"), "utf8"));
  for (const p of ["work", ".herdr/workspaces", ".herdr/notifications.json", ".herdr/runner", ".herdr/windows", ".herdr/cache", ".config/herdr-app/shared.json", ".config/herdr-app/data"]) rmSync(join(home, p), { recursive: true, force: true });
  rmSync(join(dir, "layout.json"), { force: true });
  rmSync(join(ROOT, "remotes"), { recursive: true, force: true });
  writeAll();
  put(join(dir, "demo.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, "demo.json"), "utf8")), tabs: was.tabs }));
  cards(was.tabs ?? {});
}
// The cards name their agent's tab as Herdr called it.
function cards(tabs) {
  for (const ws of ["acme", "blog"]) for (const f of readdirSync(join(home, ".herdr/workspaces", ws, "tasks"))) { const at = join(home, ".herdr/workspaces", ws, "tasks", f), t = readFileSync(at, "utf8"), to = t.replace(/^tab: (\S+)$/m, (m, id) => (tabs[id] ? `tab: ${tabs[id]}` : m)); if (to !== t) put(at, to, statSync(at).mtimeMs); }
}
// The demo's spaces, each with its program: an agent is a shell line that says what an agent would say of itself.
async function spaces() {
  mine();
  const file = join(dir, "demo.json"), made = JSON.parse(readFileSync(file, "utf8"));
  if (made.tabs) return;
  const d = demo(made.now), b64 = (s) => Buffer.from(s).toString("base64");
  const word = { working: "state=working", blocked: "state=blocked:kind=permission" };
  for (const s of d.spaces) {
    const p = d.panes.find((x) => x.tab === s.tabs[0].id), folder = s.folder.replace(/^~/, home);
    const r = herdr("do", "space.new", JSON.stringify({ name: s.name, folder, focus: false, ...(p.status ? { argv: ["sh", "-c", `printf '\\033]7501;${word[p.status]}:app=${p.app}:title=${b64(p.title)}\\033\\\\'; exec sleep 86400`] } : {}) }));
    if (r.error) stop(`couldn't make the space ${s.name}: ${r.error}`);
  }
  await sleep(800);
  const tabs = Object.fromEntries(d.spaces.map((s) => [s.tabs[0].id, herdr("ls").spaces?.find((x) => x.name === s.name)?.tabs[0]?.id]));
  cards(tabs);
  put(file, JSON.stringify({ ...made, tabs }));
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) try {
  if (verb === "demo") writeAll();
  else if (verb === "again") again();
  else if (verb === "spaces") await spaces();
  else if (verb === "drive") await drive(argv);
  else stop("run it through scripts/sandbox.sh");
} catch (e) {
  if (!(e instanceof Stop)) throw e;
  console.error(`sandbox: ${e.message}`);
  process.exitCode = 1;
}
