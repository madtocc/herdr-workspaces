// Workspaces and agent presets as read from their files: what the switcher shows
// and what the automations runner starts. The switcher (main.js) and the
// background runner (runner/main.js) both load these, so they agree.

import { blockOn } from "./specfacts.js";
import { home, readTextFile, window, shared } from "herdr";
import { exec } from "./posix.js";
import * as fs from "fs/promises";
import { readOrder, sortDefs } from "./arrange.js";
import * as P from "./presetfacts.js";
import { PAUSE_FILE, readPause } from "./pausefacts.js";
export { parsePreset, words } from "./presetfacts.js";

export const dir = () => `${home()}/.herdr/workspaces`;

export function expand(p) {
  const s = String(p ?? "").trim();
  if (!s) return "";
  const full = s === "~" ? home() : s.startsWith("~/") ? home() + s.slice(1) : s;
  return full.length > 1 ? full.replace(/\/+$/, "") : full;
}
export const tilde = (p) => (p === home() ? "~" : p.startsWith(home() + "/") ? "~" + p.slice(home().length) : p);
export const under = (p, d) => Boolean(p && d) && (p === d || p.startsWith(d === "/" ? d : d + "/"));
export const base = (p) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop();

// A folder watch's paths that are all inside workspaces' notes/ folders (ws-notes saves
// there as you type): nothing for a reload, which reads configs, presets and tasks.
export function notesOnly(paths, root) {
  if (!Array.isArray(paths) || !paths.length) return false;
  return paths.every((p) => {
    const rest = String(p).startsWith(root + "/") ? String(p).slice(root.length + 1).split("/") : [];
    return rest.length >= 2 && rest[0] !== "" && rest[1] === "notes";
  });
}

// JSON with // and /* */ comments and trailing commas.
export function parseJsonc(text) {
  const pass = (s, other) => {
    let out = "";
    for (let i = 0; i < s.length;) {
      if (s[i] === '"') {
        let j = i + 1;
        while (j < s.length && s[j] !== '"') j += s[j] === "\\" ? 2 : 1;
        out += s.slice(i, j + 1);
        i = j + 1;
      } else {
        const r = other(s, i);
        out += r.text;
        i = r.next;
      }
    }
    return out;
  };
  const uncommented = pass(text, (s, i) => {
    if (s.startsWith("//", i)) { const e = s.indexOf("\n", i); return { text: "", next: e < 0 ? s.length : e }; }
    if (s.startsWith("/*", i)) { const e = s.indexOf("*/", i + 2); return { text: "", next: e < 0 ? s.length : e + 2 }; }
    return { text: s[i], next: i + 1 };
  });
  return JSON.parse(pass(uncommented, (s, i) => {
    if (s[i] !== ",") return { text: s[i], next: i + 1 };
    let j = i + 1;
    while (j < s.length && /\s/.test(s[j])) j++;
    return { text: s[j] === "}" || s[j] === "]" ? "" : ",", next: i + 1 };
  }));
}

export async function subdirs(path) {
  try {
    return (await fs.readdir(path, { withFileTypes: true }))
      .filter((d) => d.isDirectory() && !d.name.startsWith(".")).map((d) => d.name).sort();
  } catch { return []; }
}

// Whether a root with no "folders" list is the project itself rather than a folder of repos: it's a git repo, or
// none of its subfolders is one and it holds a file of its own. Such a root is the workspace's one folder, so the
// menu opens it, and the board and Specs find a slice's repo by the root's name ("acme" for ~/work/acme).
export async function rootIsProject(root, children) {
  // readdir only (the one fs call this file already relies on); anything unreadable counts as no.
  const list = async (p) => { try { return await fs.readdir(p, { withFileTypes: true }); } catch { return []; } };
  const hasGit = async (p) => (await list(p)).some((d) => d.name === ".git");
  try {
    const own = await list(root);
    if (own.some((d) => d.name === ".git")) return true;
    for (const c of children) if (await hasGit(`${root}/${c}`)) return false;
    return own.some((d) => !d.isDirectory() && !d.name.startsWith("."));
  } catch { return false; }
}

// The menu's order and folded groups (arrange.js).
export const orderFile = () => `${dir()}/.order.json`;
export async function loadOrder() {
  return readOrder(await readTextFile(orderFile()).catch(() => null));
}

// The pause in a workspace's folder (pausefacts.js), null without one. A file that's there and can't be opened is one
// that can't be read: the runner's readTextFile says null for that too, so the folder is asked.
export async function loadPause(at) {
  let text = await readTextFile(`${at}/${PAUSE_FILE}`).catch(() => "");
  if (text === null && (await fs.readdir(at).catch(() => [])).includes(PAUSE_FILE)) text = "";
  return readPause(text);
}

// In the menu's order (arrange.js), Scratch last. saved: the order, read here if not given.
// noFile: gets the id of every folder there that has no workspace.jsonc (now), which is in no list.
export async function loadDefs(saved, noFile = []) {
  const defs = [];
  for (const id of await subdirs(dir())) {
    const at = `${dir()}/${id}`;
    const text = await readTextFile(`${at}/workspace.jsonc`);
    if (text === null) { noFile.push(id); continue; }
    try {
      const c = parseJsonc(text);
      const root = expand(c.root);
      const folders = (Array.isArray(c.folders) ? c.folders : []).map((f) => {
        const e = expand(f);
        // "." is the root itself (written so when the root is one of the folders: it moves with the root).
        return e.startsWith("/") ? e : e === "." ? root : `${root}/${e}`;
      });
      const told = expand(c.instructions || "AGENTS.md");
      const children = root ? await subdirs(root) : [];
      // No "folders" list and a root that is the project itself (rootIsProject): the root is its one folder.
      const rootFolder = !folders.length && Boolean(root) && c.scratch !== true && await rootIsProject(root, children).catch(() => false);
      defs.push({
        id, dir: at, name: String(c.name || id), color: c.color ? String(c.color) : null, root, folders: rootFolder ? [root] : folders,
        rootFolder, children, instructions: told.startsWith("/") ? told : `${at}/${told}`,
        board: c.board && typeof c.board === "object" ? c.board : null,
        scratch: c.scratch === true, // the Scratch workspace (scratch.js)
        group: typeof c.group === "string" && c.group.trim() ? c.group.trim().replace(/\s+/g, " ").slice(0, 40) : null, // its group in the menu
        // Folders kept out of the sidebar's Projects list only ("hiddenProjects", as written): ws-spaces reads them;
        // the workspace menu, Agents and Specs keep every folder.
        hidden: Array.isArray(c.hiddenProjects) ? c.hiddenProjects.filter((e) => typeof e === "string") : [],
        // Specs' per-workspace switch: a "decisions" block is there (even a mistaken one, which
        // herdr-ws-spec status names). What the block says, the view asks herdr-ws-spec.
        // Off with the block kept ("on": false) counts as off, by the command's own rule (specfacts blockOn).
        specs: blockOn(c),
        // Its automations' pause, the one going on or the last one (pausefacts.js); null: never paused.
        paused: await loadPause(at),
      });
    } catch (e) {
      defs.push({ id, dir: at, name: id, color: null, root: "", folders: [], children: [], hidden: [], instructions: "", error: String(e?.message ?? e) });
    }
  }
  // Where each root and folder really is, when a symlink leads there (macOS's /tmp
  // is /private/tmp): terminals report the real path. `real`: path -> real path.
  const paths = [...new Set(defs.flatMap((d) => [d.root, ...d.folders]).filter(Boolean))];
  let real = {};
  if (paths.length && window()?.platform !== "windows") {
    try {
      const r = await exec("sh", ["-c", 'for p; do (cd "$p" 2>/dev/null && pwd -P) || printf "%s\\n" "$p"; done', "sh", ...paths]);
      const out = r.stdout.split("\n");
      paths.forEach((p, i) => { if (out[i] && out[i] !== p) real[p] = out[i]; });
    } catch {}
  }
  // The Scratch workspace comes last in the lists, the rest as the menu has them.
  defs.sort((a, b) => Number(Boolean(a.scratch)) - Number(Boolean(b.scratch)));
  for (const d of defs) d.real = Object.fromEntries([d.root, ...d.folders].filter((p) => real[p]).map((p) => [p, real[p]]));
  return sortDefs(defs, saved ?? (await loadOrder()));
}

// --- agent presets ---
// herdr-core's templates are the global presets (`hc run <name> "<task>"` starts
// one too); a workspace's own are ~/.herdr/workspaces/<id>/agents/<name>.md and
// win by name. Same format as hc's: front matter `description` and `command` (a
// shell line, values taken as written), instructions as the body.
// `account: <id>` (optional) pins the account it starts on (pinfacts.js).
// herdr-core's own folder (templates, config.toml): %APPDATA%\herdr-core on Windows.
const coreDir = () => window()?.platform === "windows" ? `${home()}/AppData/Roaming/herdr-core` : `${home()}/.config/herdr-core`;
export const templatesDir = () => `${coreDir()}/templates`;

export async function loadPresetDir(path, scope) {
  let names = [];
  try { names = (await fs.readdir(path)).filter((n) => n.endsWith(".md") && !n.startsWith(".")).sort(); } catch { return []; }
  const out = [];
  for (const n of names) {
    const text = await readTextFile(`${path}/${n}`);
    if (text !== null) out.push(P.parsePreset(n.slice(0, -3), `${path}/${n}`, text, scope));
  }
  return out;
}

// The presets a workspace offers: its own, then the global ones it doesn't override.
export function presetsFor(id) {
  const p = shared("workspaces.presets") ?? {};
  const own = (id && p.workspaces?.[id]) || [];
  return [...own, ...(p.global ?? []).filter((g) => !own.some((o) => o.name === g.name))].filter((x) => !x.error);
}

// What a start makes of a preset (presetfacts.js), with what this window says.
export const presetLaunch = (preset, task) => P.presetLaunch(preset, task, { launcher: shared("workspaces.launcher") === true });
export const withTask = (argv, task) => P.withTask(argv, task, { platform: window()?.platform });
