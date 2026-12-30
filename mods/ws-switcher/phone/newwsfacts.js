// How a workspace is made: what the window's New workspace (main.js create()) and a phone's write, by the same rules.
// The id, the colour, workspace.jsonc, the starter instructions and the lines of .index. No files are read or written here.
import { PALETTE } from "../notif.js";
export { instructionsStarter } from "../rulesfacts.js";

const base = (p) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop();

// The id of a new workspace: its folder's name in ~/.herdr/workspaces, out of the name of the folder it's made for.
// taken(id): that one is some workspace's, or a folder that's there.
export function idFor(folderName, taken) {
  const slug = folderName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "workspace";
  let id = slug;
  for (let n = 2; taken(id); n++) id = `${slug}-${n}`;
  return id;
}

// The first colour no workspace has (used: their colours), else by how many there are.
export function freeColor(used, count) {
  const has = new Set(used);
  return PALETTE.find((c) => !has.has(c)) ?? PALETTE[count % PALETTE.length];
}

export function configText(name, color, root, folders) {
  return `// A Herdr workspace. The switcher above the spaces list reads this file;
// edits apply at once. Comments and trailing commas are fine.
{
  // Shown in the switcher.
  "name": ${JSON.stringify(name)},
  // Its mark: ansi1..ansi6 (theme colors) or "#rrggbb".
  "color": ${JSON.stringify(color)},
  // The folder the work lives in. A space whose terminal is under it joins
  // this workspace, and so does a space made while this workspace is shown.
  "root": ${JSON.stringify(root)},
  // The repos and folders used here: relative to root, or absolute (~ works)
  // for one that lives elsewhere. The switcher lists them to open as spaces.
  // Empty: the root itself when it's a project (a git repo, or files of its own
  // and no repo inside), else the folders in root, read as the menu opens.
  "folders": [
${folders.map((f) => `    ${JSON.stringify(f)},`).join("\n")}
  ],
  // What every agent started here is told (Claude, Codex, Antigravity, Pi), on top of each
  // repo's own CLAUDE.md / AGENTS.md. Default: AGENTS.md next to this file.
  // "instructions": "AGENTS.md",
  // The task board (ws-board). All optional; these are the defaults.
  // "board": { "columns": ["backlog", "todo", "doing", "review", "done"],
  //            "agent": "claude", "start": "doing", "finish": "review" },
}
`;
}

// What bin/herdr-ws-agent reads (a shell script can't read JSONC): one line per
// fact, tab-separated. ws: id, root, instructions file. dir: id, a root or folder (a root's line
// ends in "root": on a tie with another workspace's listed folder, the root wins).
// repo: id, a repo name a herdr worktree can be named after.
const HEADER = "# Written by the ws-switcher mod for herdr-ws-agent. Don't edit: it's rewritten.";
const KINDS = new Set(["ws", "dir", "repo"]);

// A path or a name that has no line there: it has a tab or a line break in it. An agent in such a folder gets no instructions.
export const indexable = (s) => !/[\t\n]/.test(s);

// One workspace's lines (def: as defs.js loadDefs() gives it); none when its file doesn't read or says no root.
export function indexLines(d) {
  const ok = indexable, lines = [];
  if (d.error || !d.root || !ok(d.root) || !ok(d.instructions)) return lines;
  lines.push(["ws", d.id, d.root, d.instructions].join("\t"));
  for (const f of [d.root, ...d.folders]) if (ok(f)) lines.push(["dir", d.id, f, ...(f === d.root ? ["root"] : [])].join("\t"));
  for (const r of new Set([...d.children, ...d.folders.map(base)])) if (ok(r)) lines.push(["repo", d.id, r].join("\t"));
  return lines;
}

export function indexText(defs) {
  return [HEADER, ...defs.flatMap(indexLines)].join("\n") + "\n";
}

// For whoever writes a workspace without a window: the text of .index (null: there's none yet) without the lines
// of that id, and with that workspace's lines at its end. Unchanged when they're all there.
export function withoutIndex(text, id) {
  return String(text ?? "").split("\n").filter((line) => {
    const [kind, of] = line.split("\t");
    return !(of === id && KINDS.has(kind));
  }).join("\n");
}

export function withIndex(text, def) {
  const lines = indexLines(def), had = new Set(String(text ?? "").split("\n"));
  if (lines.every((line) => had.has(line))) return text ?? "";
  // Other lines under this id are of a workspace that's gone: the launcher would take the first.
  let before = withoutIndex(text || `${HEADER}\n`, def.id);
  if (before && !before.endsWith("\n")) before += "\n";
  return before + lines.join("\n") + "\n";
}
