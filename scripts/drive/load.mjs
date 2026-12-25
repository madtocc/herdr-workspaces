// Loads a mod's own files into Node for scripts/drive.mjs. A mod's imports of "herdr", "gpui-kit", "gpui-base" and
// "fs/promises" get the stand-in's (host.mjs, elements.mjs) and nothing else gets in: any other bare import is refused,
// and the names a mod could reach this computer by (process, require, a real fetch …) are gone or the stand-in's own.
// Each run loads its own copies (?drive=<run> on every address), so two runs in one process share no module state.
import * as nodeModule from "node:module";
import { NAMES } from "./names.mjs";
import { TOOL_NAMES } from "./commands.mjs";

const STAND_INS = Object.keys(NAMES);
const KEY = "herdr-workspaces.drive";
// Per run: { get(module, mod), globals(mod), tool(module, call), toolGlobals(call) }.
export const runs = (globalThis[Symbol.for(KEY)] ??= new Map());

const runOf = (url) => /[?&]drive=([\w-]+)/.exec(url ?? "")?.[1] ?? null;
const toolOf = (url) => /&tool=(\d+)/.exec(url ?? "")?.[1] ?? null; // one of the package's own commands (commands.mjs)
const modOf = (url) => /^.*\/mods\/([^/]+)\//.exec(url ?? "")?.[1] ?? "";
// "mods/ws-board/main.js" for a loaded file's address.
export const shortFile = (url) => String(url).replace(/\?drive=[\w-]+(&tool=\d+)?/g, "").replace(/^.*\/(mods\/)/, "$1");

function answer(spec, parent) {
  const run = runOf(parent);
  if (!run || parent.startsWith("drive:")) return null;
  if (spec.startsWith("drive:globals?")) return { url: spec, shortCircuit: true };
  const tool = toolOf(parent);
  if (tool) {
    const node = spec.startsWith("node:") ? spec : `node:${spec}`;
    if (TOOL_NAMES[node]) return { url: `drive:${node}?drive=${run}&call=${tool}`, shortCircuit: true };
    if (/^\.\.?\//.test(spec)) return { url: `${new URL(spec, parent.split("?")[0]).href}?drive=${run}&tool=${tool}`, shortCircuit: true };
  }
  if (STAND_INS.includes(spec)) return { url: `drive:${spec}?drive=${run}&mod=${modOf(parent)}`, shortCircuit: true };
  if (/^\.\.?\//.test(spec)) {
    const url = new URL(spec, parent.split("?")[0]).href;
    if (modOf(url) === modOf(parent)) return { url: `${url}?drive=${run}`, shortCircuit: true };
  }
  throw new Error(`${shortFile(parent)} imports "${spec}", which the stand-in doesn't have (it has ${STAND_INS.join(", ")} and the mod's own files)`);
}

// What a mod's file sees instead of Node's own: gone, as in Herdr, or this run's.
const GONE = ["process", "Buffer", "setImmediate", "clearImmediate", "TextEncoder", "WebSocket", "EventSource", "BroadcastChannel", "Worker", "navigator", "performance", "module", "exports"];
const OURS = ["globalThis", "global", "Date", "fetch", "localStorage", "console", "setTimeout", "setInterval", "clearTimeout", "clearInterval", "require", "Function"];
const declared = new Map(); // a file's own names at its top
// On the file's first line, so its line numbers stay true. A name the file declares itself is left to it.
function dress(source, url) {
  const tool = toolOf(url);
  if (tool) return `import drive_ from "drive:globals?drive=${runOf(url)}&call=${tool}"; const {process, Date, console, fetch, Buffer} = drive_; ${source.replace(/^#!.*/, "").replace(/import\.meta\.url/g, `drive_.here(${JSON.stringify(url.split("?")[0])})`)}`;
  const file = url.split("?")[0];
  if (!declared.has(file)) declared.set(file, new Set([...source.matchAll(/^(?:export\s+)?(?:const|let|var|function|class|async function)\s+(\w+)/gm)].map((m) => m[1]).concat([...source.matchAll(/^import\b([^;"']*)\bfrom\b/gm)].flatMap((m) => m[1].match(/\w+/g) ?? []))));
  const own = (n) => declared.get(file).has(n);
  const gone = GONE.filter((n) => !own(n)), ours = OURS.filter((n) => !own(n));
  return `import drive_ from "drive:globals?drive=${runOf(url)}&mod=${modOf(url)}"; const {${ours.join(",")}} = drive_, ${gone.map((n) => `${n} = undefined`).join(", ")}; ${source.replace(/^#!.*/, "")}`;
}
// The stand-in's module: its names, bound to this run and to the mod that asks.
function standIn(url) {
  const name = url.slice("drive:".length).split("?")[0], call = /call=(\d+)/.exec(url)?.[1];
  if (call) return `const m = globalThis[Symbol.for("${KEY}")].get(${JSON.stringify(runOf(url))}).tool(${JSON.stringify(name)}, ${JSON.stringify(call)});\n${(TOOL_NAMES[name] ?? []).map((k) => `export const ${k} = m.${k};`).join("\n")}\nexport default m;`;
  const mod = /mod=([^&]*)/.exec(url)?.[1] ?? "";
  return `const m = globalThis[Symbol.for("${KEY}")].get(${JSON.stringify(runOf(url))}).get(${JSON.stringify(name)}, ${JSON.stringify(mod)});\n` +
    (NAMES[name] ?? []).map((k) => `export const ${k} = m.${k};`).join("\n") + "\nexport default m;";
}

const text = (s) => (typeof s === "string" ? s : new TextDecoder().decode(s));
export const hooks = {
  resolve: (spec, ctx, next) => answer(spec, ctx.parentURL) ?? next(spec, ctx),
  load(url, ctx, next) {
    if (url.startsWith("drive:")) return { format: "module", shortCircuit: true, source: standIn(url) };
    if (!runOf(url)) return next(url, ctx);
    const done = (r) => ({ ...r, responseURL: url, format: "module", source: dress(text(r.source), url) });
    const r = next(url.split("?")[0], { ...ctx, format: "module" });
    return typeof r?.then === "function" ? r.then(done) : done(r);
  },
};
export const { resolve, load } = hooks; // module.register() (Node before 22.15) reads these in a thread of its own

let on = false;
export function install() {
  if (on) return;
  on = true;
  if (typeof nodeModule.registerHooks === "function") nodeModule.registerHooks(hooks);
  else nodeModule.register("./load.mjs", import.meta.url);
}
