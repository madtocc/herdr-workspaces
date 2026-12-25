// Loads a mod's own files into Node for scripts/drive.mjs. A mod's imports of "herdr", "gpui-kit", "gpui-base" and
// "fs/promises" get the stand-in's (host.mjs, elements.mjs) and nothing else gets in: any other bare import is refused,
// and the names a mod could reach this computer by (process, require, a real fetch …) are gone or the stand-in's own.
// Each run loads its own copies (?drive=<run> on every address), so two runs in one process share no module state.
import * as nodeModule from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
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
  const tool = toolOf(parent);
  if (spec === "drive:globals") return { url: `drive:globals?drive=${run}${tool ? `&call=${tool}` : `&mod=${modOf(parent)}`}`, shortCircuit: true };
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

// What a mod's file sees instead of Node's own: what the engine doesn't have either, and what leads to this computer (the
// engine has a `process` and a `Buffer` too; no mod uses them, and Node's process is the way to everything). Function's other
// way in, (() => {}).constructor, is host.mjs's speak(). It keeps a mod honest; it isn't a wall around a hostile one.
const GONE = ["process", "Buffer", "setImmediate", "clearImmediate", "structuredClone", "TextEncoder", "TextDecoder", "AbortController", "AbortSignal", "Intl", "WebAssembly", "WebSocket", "EventSource", "BroadcastChannel", "MessageChannel", "MessagePort", "MessageEvent", "Event", "EventTarget", "CustomEvent", "Headers", "Request", "Response", "FormData", "ReadableStream", "WritableStream", "TransformStream", "CompressionStream", "DecompressionStream", "Worker", "navigator", "Navigator", "performance", "Performance", "reportError", "module", "exports"];
const OURS = ["globalThis", "global", "window", "Date", "fetch", "localStorage", "console", "setTimeout", "setInterval", "clearTimeout", "clearInterval", "require", "Function"];
// On the file's first line, so its line numbers stay true. A name the file declares itself is left to it (of `window as win`, that's win). The same text for
// every run (a run is told apart by the file's address), kept: a second run in this process reads no file again.
const dressed = new Map();
function dress(url) {
  const file = url.split("?")[0], tool = toolOf(url), key = tool ? `tool ${file}` : file;
  if (!dressed.has(key)) {
    const source = readFileSync(fileURLToPath(file), "utf8").replace(/^#!.*/, "");
    if (tool) dressed.set(key, `import drive_ from "drive:globals"; const {process, Date, console, fetch, Buffer} = drive_; ${source.replace(/import\.meta\.url/g, `drive_.here(${JSON.stringify(file)})`)}`);
    else {
      const own = new Set([...source.matchAll(/^(?:export\s+)?(?:const|let|var|function|class|async function)\s+(\w+)/gm)].map((m) => m[1]).concat([...source.matchAll(/^import\b([^;"']*)\bfrom\b/gm)].flatMap((m) => m[1].replace(/[\w*]+\s+as\s+/g, "").match(/\w+/g) ?? [])));
      dressed.set(key, `import drive_ from "drive:globals"; const {${OURS.filter((n) => !own.has(n)).join(",")}} = drive_, ${GONE.filter((n) => !own.has(n)).map((n) => `${n} = undefined`).join(", ")}; ${source}`);
    }
  }
  return dressed.get(key);
}
// The stand-in's module: its names, bound to this run and to the mod that asks.
function parts(url) {
  const name = url.slice("drive:".length).split("?")[0], call = /call=(\d+)/.exec(url)?.[1], run = runs.get(runOf(url));
  return call ? { names: TOOL_NAMES[name] ?? [], values: run?.tool(name, call) } : { names: NAMES[name] ?? [], values: run?.get(name, /mod=([^&]*)/.exec(url)?.[1] ?? "") };
}
// The same as a text, for Node's own loader (it may read this in a thread of its own, where there are no runs).
function standIn(url) {
  const name = url.slice("drive:".length).split("?")[0], call = /call=(\d+)/.exec(url)?.[1], run = `globalThis[Symbol.for("${KEY}")].get(${JSON.stringify(runOf(url))})`;
  const from = call ? `${run}.tool(${JSON.stringify(name)}, ${JSON.stringify(call)})` : `${run}.get(${JSON.stringify(name)}, ${JSON.stringify(/mod=([^&]*)/.exec(url)?.[1] ?? "")})`;
  return `const m = ${from};\n${((call ? TOOL_NAMES : NAMES)[name] ?? []).map((k) => `export const ${k} = m.${k};`).join("\n")}\nexport default m;`;
}

export const hooks = {
  resolve: (spec, ctx, next) => answer(spec, ctx.parentURL) ?? next(spec, ctx),
  load(url, ctx, next) {
    if (url.startsWith("drive:")) return { format: "module", shortCircuit: true, source: standIn(url) };
    if (!runOf(url)) return next(url, ctx);
    return { format: "module", shortCircuit: true, source: dress(url) };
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

// A mod's or a command's file, imported. In a process started with --experimental-vm-modules (check-screens.mjs, which
// opens hundreds of screens) each file is compiled once and then made again from V8's own cache, in memory: the same files,
// the same rules (answer, dress), a module of its own for every run, for a fraction of the time.
const compiled = new Map(); // a file's text -> V8's cache of it
export async function bring(url) {
  if (!vm.SourceTextModule) return import(url);
  const run = runs.get(runOf(url)), made = (run.made ??= new Map());
  const get = (at) => {
    if (made.has(at)) return made.get(at);
    let m;
    if (at.startsWith("drive:")) {
      const { names, values } = parts(at);
      m = new vm.SyntheticModule([...names, "default"], function () { for (const k of names) this.setExport(k, values[k]); this.setExport("default", values); }, { identifier: at });
    } else {
      const source = dress(at);
      m = new vm.SourceTextModule(source, { identifier: at, cachedData: compiled.get(source), importModuleDynamically: (spec) => { throw new Error(`${shortFile(at)} imports "${spec}" while it runs, which the stand-in doesn't do`); } });
      if (!compiled.has(source)) compiled.set(source, m.createCachedData());
    }
    made.set(at, m);
    return m;
  };
  const m = get(url);
  try {
    if (m.status === "unlinked") await m.link((spec, from) => get(answer(spec, from.identifier).url));
    if (m.status !== "evaluated") await m.evaluate();
  } catch (e) { throw placed(e, [...made.keys()]); }
  return m.namespace;
}
// A name that isn't exported: Node's own loader says which file asked, this one doesn't. Put where a stack has it.
function placed(e, files) {
  const [, spec, name] = /module '([^']+)' does not provide an export named '([^']+)'/.exec(e?.message ?? "") ?? [];
  if (!spec || /\?drive=[\w-]+(&tool=\d+)?:\d+/.test(e.stack ?? "")) return e;
  for (const at of files.filter((f) => !f.startsWith("drive:"))) {
    const text = dress(at);
    for (const m of text.matchAll(/(?<=^|; )(?:import|export)\b([^;"']*?)\bfrom\s*["']([^"']+)["']/gm)) {
      const i = m[1].search(new RegExp(`(^|[^\\w$])${name.replace(/\$/g, "\\$")}(?![\\w$])`));
      if (m[2] === spec && i >= 0) { e.stack = `${at}:${text.slice(0, m.index).split("\n").length + m[1].slice(0, i + 1).split("\n").length - 1}\n${e.stack}`; return e; }
    }
  }
  return e;
}
