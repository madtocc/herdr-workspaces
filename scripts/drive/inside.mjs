// Two questions scripts/sandbox.sh asks before it does anything, and scripts/drive/sandbox.mjs before it writes:
//   whether the folder is a sandbox's (what `down` deletes, so it's all that asks), and
//   whether a link stands on the way to something we write there ourselves: writing follows it, out of the sandbox.
// Only our own paths are looked at. What a repo, a program or a mod keeps in there is its own business, and deleting the
// folder takes a link away, never what it leads to.
//   node scripts/drive/inside.mjs <folder> [writes | <path in it>...]      exits 1 and says why
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Something of ours that's there from a sandbox's first command on: `up`'s note, Herdr's folder, or its core's.
const MARKS = ["owner", "home/.config/herdr-app", "home/.local/state/herdr-core"];
// What sandbox.sh and sandbox.mjs write to by a fixed name. (sandbox.mjs asks for each other file as it comes to it.)
const under = (dir, names) => names.split(" ").map((n) => `${dir}/${n}`);
const WRITES = ["owner", "long.made", "window.log", "remotes", "home/work",
  ...under("home/.config/herdr-app", "mods layouts layouts/workspaces.json themes icons keys.json settings.json programs.json installed.json seen.json shared.json"),
  ...under("home/.herdr", "automations notify/switch runner/switch settings.jsonc notifications.json"),
  ...under("home/.herdr/workspaces/acme", "tasks specs decisions docs maps workspace.jsonc workspace.jsonc.tmp"), "home/.herdr/workspaces/blog/tasks",
  ...under("drive", "bin live trash held.log ask.new answer.json frame.png")];
const link = (p) => { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } };
const names = (p) => { try { return readdirSync(p); } catch (e) { return e.code === "ENOTDIR" ? null : []; } }; // gone meanwhile: empty

// null when the folder is a sandbox's or still to be made, else why not.
export function foreign(root) {
  if (!isAbsolute(root) || root.split("/").includes("..")) return `"${root}" isn't a whole path: nothing was changed`;
  for (const p of [root, join(root, "home")]) if (link(p)) return `${p} is a link, and a sandbox is a folder of its own: nothing was changed`;
  const there = names(root);
  return !there || (there.length && !MARKS.some((m) => existsSync(join(root, m)) || link(join(root, m)))) ? `${root} is there already and isn't a sandbox: nothing was changed. HERDR_WS_SANDBOX names another folder` : null;
}
// null when no link stands on the way to these paths in it, else the first one.
export function linked(root, paths) {
  const seen = new Set();
  for (const path of paths) {
    let at = root;
    for (const part of path.split("/")) {
      at = join(at, part);
      if (seen.has(at)) continue;
      seen.add(at);
      if (link(at)) return `${at} is a link to ${readlinkSync(at)}, and the sandbox writes there: nothing was changed. Take the link away, or the sandbox (sandbox.sh down)`;
    }
  }
  return null;
}
// (and what `long` noted that it made, which --undo takes away)
export const writes = (root) => { let made = ""; try { made = readFileSync(join(root, "long.made"), "utf8"); } catch { /* none */ } return [...WRITES, ...made.split("\n").filter((l) => l.startsWith(`${root}/`)).map((l) => relative(root, l))]; };

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [root = "", ...paths] = process.argv.slice(2), why = foreign(root) ?? linked(root, paths[0] === "writes" ? writes(root) : paths);
  if (why) { console.error(`sandbox: ${why}`); process.exitCode = 1; }
}
