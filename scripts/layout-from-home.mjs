// layout-from-home.mjs: the live layouts/workspaces.json as the package ships it (sync-from-home.sh runs it).
//
//   node scripts/layout-from-home.mjs <live workspaces.json> [<package workspaces.json>]   # prints the result
//
// The bottom terminal panel binds its terminal into the live file with layout.set, which writes the person's
// clicks into the file too (each node's size, shown or hidden, a stack's shown child), in Herdr's key order;
// and Herdr takes the terminal's block out again when the terminal ends. None of that belongs in the
// package, so, from the live file:
// - the panel goes back to how it ships (mods/ws-tabs/drawerfacts.js shipped()): `drawer` hidden,
//   `drawer-term` the placeholder (never a live terminal address), `center` shown;
// - every node the package's file has keeps the package's `size`, `hidden`, `active` and `min` (Expand
//   sets `center`'s min to 0 for as long as the panel is expanded). One changed on
//   purpose in the live file is kept back too: each is named on stderr, so make that change in the
//   package's file by hand when it was meant;
// - keys come in the package file's order (then any new ones), so a sync shows only what changed.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { shipped, findNode } = await import(pathToFileURL(join(here, "..", "mods", "ws-tabs", "drawerfacts.js")).href);

const [livePath, pkgPath] = process.argv.slice(2);
if (!livePath) { console.error("usage: layout-from-home.mjs <live> [<package>]"); process.exit(2); }
const live = JSON.parse(readFileSync(livePath, "utf8"));
let pkg = null;
try { pkg = JSON.parse(readFileSync(pkgPath, "utf8")); } catch { /* no package file yet: only the panel is reset */ }

const CLICKS = ["size", "hidden", "active", "min"];
const show = (v) => (v === undefined ? "none" : JSON.stringify(v));
const PANEL = new Set(["drawer", "drawer-term", "center"]); // shipped() sets their state; their size is a click
const QUIET = (id, k) => PANEL.has(id) && (k === "hidden" || (k === "min" && id === "center")); // the panel's own, not an edit

function restore(node) {
  const old = node?.id ? findNode(pkg, node.id) : null;
  if (old) for (const k of CLICKS) {
    if (JSON.stringify(node[k]) === JSON.stringify(old[k])) continue;
    if (!QUIET(node.id, k)) console.error(`layout: ${node.id}.${k}: kept the package's ${show(old[k])} (live has ${show(node[k])})`);
    if (k in old) node[k] = old[k]; else delete node[k];
  }
  for (const c of node?.children ?? []) restore(c);
}

// The same value with its object keys in `like`'s order, then the rest; arrays of nodes matched by id.
function ordered(v, like) {
  if (Array.isArray(v)) return v.map((x, i) => ordered(x, Array.isArray(like) ? (x?.id ? like.find((y) => y?.id === x.id) : like[i]) : undefined));
  if (!v || typeof v !== "object") return v;
  const keys = like && typeof like === "object" && !Array.isArray(like) ? Object.keys(like).filter((k) => k in v) : [];
  for (const k of Object.keys(v)) if (!keys.includes(k)) keys.push(k);
  return Object.fromEntries(keys.map((k) => [k, ordered(v[k], like?.[k])]));
}

if (pkg) for (const c of live.children ?? []) restore(c);
const out = shipped(live) ?? live;
process.stdout.write(JSON.stringify(pkg ? ordered(out, pkg) : out, null, 2) + "\n");
