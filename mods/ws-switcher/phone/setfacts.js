// What each setting of a workspace is now, from the files. What a phone is shown (settings.js) and what its change is
// compared with (setting.js) both come from here, so the two can't differ.
//
// Everything is counted among the workspaces that are on. What belongs to one that's off isn't there: not in the row above,
// not in the groups, not among the projects, and nothing says that something was left out.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { projectPaths, projectRows, hiddenNow, isHidden } from "../projfacts.js";
import { parseJsonc } from "../specfacts.js";
import { under, holds } from "./homes.js";
import { fold } from "./book.js";
import { isSecretName } from "./secret.js";
import { fenceOf, isGit, placeKey } from "./fence.js";

export { placeKey }; // a project's key is the one Files has for its folder

const sha = (s) => crypto.createHash("sha256").update(s).digest();

// A workspace that's on and can be read, as it is now, or null. ws: its id, or what the gate gave for it.
function defOf(ws, now) {
  const d = now.on.find((x) => x.id === (ws?.id ?? ws));
  return d && !d.error ? d : null;
}

// Where it is in the list of those that are on: { color (finished), group, place, hidden }, or null for Scratch, which has
// none of these. Without a group, `after` is the row right above it in the whole list, whichever group that one is in.
export function rowOf(def, now, homes) {
  if (def.scratch) return null;
  const list = homes.listed(now.on), i = list.findIndex((r) => r.id === def.id), r = list[i], up = list[i - 1];
  if (!r) return null;
  return { hex: r.color, group: r.group, hidden: r.hidden, place: { group: r.group, after: up && !up.scratch && (r.group === null || up.group === r.group) ? up.id : null } };
}
// The groups that one of those that are on is in, in the list's order.
export const groupsOf = (now, homes) => [...new Set(homes.listed(now.on).map((r) => r.group).filter((g) => g !== null))];

// Where a folder of its really is.
const atOf = (def, homes) => { const { real } = homes.about(def); return (p) => real[p] ?? (def.root && real[def.root] && under(p, def.root) ? real[def.root] + p.slice(def.root.length) : p); };
// All that may be a project of its, and whether it's known of each whose worktree it is.
const mayBe = (def, homes) => [def.root, ...def.listed, ...(def.root ? homes.about(def).children.map((n) => `${def.root}/${n}`) : [])].filter(Boolean).map(atOf(def, homes));
export const foldersSeen = (def, homes) => !homes.strays || mayBe(def, homes).every((p) => homes.strays.has(p));
// Until every workspace's folders are read, and those of this one looked at. age: how old that may be, in ms.
export async function projectsRead(ws, { gate, homes }, age) {
  await homes.settle(() => gate.look().all);
  const def = gate.look().on.find((d) => d.id === ws);
  if (def) await homes.strays?.see(mayBe(def, homes), { age });
}

// Its projects as the Mac's sidebar has them, those hidden there too: { auto, sum, list: [{ place, name, shown, path, at }],
// add: [{ place, name, path, at }] }, or null while its folders, or its file, aren't read. add: the root's own folders that
// aren't in it; none when the root itself is a project, because they are in it then. What belongs to a workspace that's
// off isn't in either, and doesn't count, nor does a worktree of its repo: whoever asks waits for projectsRead() first. path: as the settings say it; at: where it really is. Neither goes to a phone.
export function projectsOf(def, { gate, homes, now = gate.look() }) {
  if (def.scratch || !homes.known(now.all) || !foldersSeen(def, homes)) return null;
  const { children, real } = homes.about(def), auto = !def.listed.length;
  const paths = projectPaths({ folders: homes.foldersOf(def), children: def.root ? children : [], root: def.root, real });
  const at = atOf(def, homes);
  const mine = paths.filter((p) => homes.project(at(p), def, now.all) !== null);
  let text;
  try { text = fs.readFileSync(`${def.dir}/workspace.jsonc`, "utf8"); } catch { return null; }
  const hidden = hiddenNow(text, mine, homes.home)?.all;
  if (!hidden) return null;
  // Two of the same name are told apart by the folder above, unless that one is a switched-off workspace's.
  const theirs = (p) => { const o = homes.owner(at(p), now.all); return Boolean(o && now.isOff(o.id)); };
  const list = projectRows(mine).map((r) => {
    let name = r.label;
    for (let up = r.path.slice(0, r.path.lastIndexOf("/")), n = r.label.split("/").length; n > 1; n--, up = up.slice(0, up.lastIndexOf("/"))) if (theirs(up)) name = r.name;
    return { place: placeKey(def.id, at(r.path)), name, shown: !isHidden(r.path, hidden, real), path: r.path, at: at(r.path) };
  });
  const have = new Set(paths.map(at)), free = (p) => { const o = homes.owner(at(p), now.all); return Boolean(o) && !now.isOff(o.id); };
  const add = !def.root || have.has(at(def.root)) ? [] : children.map((n) => `${def.root}/${n}`).filter((p) => !have.has(at(p)) && free(p));
  return { auto, add: add.map((p) => ({ place: placeKey(def.id, at(p)), name: path.basename(p), path: p, at: at(p) })), sum: sha(JSON.stringify([def.id, auto, list.map((r) => r.place)])).toString("hex"), list };
}

// Whether a real path lies in the folder Herdr has for a workspace, in ~/.herdr/workspaces.
export const inOwn = (def, at, homes) => holds(homes.ways(def, def.dir).at(-1), at);
// Whether a real path may be read for a workspace, wherever it lies, by the rule of the texts below. It looks first.
export async function mayRead(def, at, { gate, homes }) {
  const own = inOwn(def, at, homes), fence = fenceOf(homes, gate);
  if (!own) await fence.learn(def.id, at);
  const now = gate.look();
  return own ? homes.mayRead(at, def, now.all, now.isOff) : fence.opens(def.id, at) === true;
}

// The file of one of its texts, and whether a real path may be read or written for it: { file, look(at), may(at) }. which:
// brief, pr, guide (what every workspace's agents are told), or instructions, whose file the settings may name anywhere.
// Outside the workspace's own folder in ~/.herdr it's what Files would open, by the same rule (fence.js). look() finds out
// and is waited for first; then may() says it at once: true, false, or undefined while it can't be told.
//
// But never one with a lock in Files, by its name or that of what a link leads to, and not the settings themselves: a phone
// would read and write those as a text. Nor the guide, of which no phone gets a word: a workspace whose root is the home
// folder could name what it's a link to. null while workspace.jsonc doesn't say, or names one of these.
const shut = (at) => isSecretName(at) || path.basename(at).toLowerCase() === "workspace.jsonc" || at.split("/").some(isGit);
const realOf = (f) => { try { return fs.realpathSync.native(f); } catch { try { return `${fs.realpathSync.native(path.dirname(f))}/${path.basename(f)}`; } catch { return f; } } };
export function textFile(def, which, { gate, homes, now = gate.look() }) {
  if (which === "guide") return { file: `${homes.home}/.herdr/AGENTS.md`, look: async () => {}, may: (at) => !shut(at) };
  const guide = fold(realOf(`${homes.home}/.herdr/AGENTS.md`)), fence = fenceOf(homes, gate), here = (at) => inOwn(def, at, homes), bars = (at) => shut(at) || fold(at) === guide;
  const may = (at) => !bars(at) && (here(at) ? homes.mayRead(at, def, now.all, now.isOff) : fence.opens(def.id, at));
  const look = async (at) => { if (!bars(at) && !here(at)) await fence.learn(def.id, at); }, own = { brief: "BRIEF.md", pr: "PR.md" }[which];
  if (own) return { file: `${def.dir}/${own}`, look, may };
  if (which !== "instructions") return null;
  try {
    const told = String(parseJsonc(fs.readFileSync(`${def.dir}/workspace.jsonc`, "utf8")).instructions || "AGENTS.md").trim(); // as defs.js has it
    const file = path.resolve(def.dir, told === "~" || told.startsWith("~/") ? homes.home + told.slice(1) : told);
    return shut(file) ? null : { file, look, may };
  } catch { return null; }
}
// Its brief, as homes.js reads it, or null.
export async function briefOf(def, { gate, homes, now }) {
  const f = textFile(def, "brief", { gate, homes, now }), at = await homes.real(f.file);
  if (at) await f.look(at);
  return homes.brief(def, f.may);
}

// One setting as it is at this moment, in the form that `was` has. what: name, color, group, place, hidden, or project with
// the `place` of one. undefined when that can't be said: it's off, gone or Scratch, its file has a mistake, there's no
// such project, or its folders aren't read yet (`await homes.settle(…)` first). null is an answer: no color of its own, no group.
export function nowOf(what, { ws, gate, homes, place, now = gate.look() }) {
  const def = defOf(ws, now);
  if (!def) return undefined;
  if (what === "name") return def.name;
  if (what === "project") {
    const p = projectsOf(def, { homes, now })?.list.find((x) => x.place === place);
    return p && { place: p.place, shown: p.shown };
  }
  const row = rowOf(def, now, homes);
  if (!row) return undefined;
  if (what === "color") return def.color;
  return ["group", "place", "hidden"].includes(what) ? row[what] : undefined;
}
