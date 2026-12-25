// Whether a sandbox's folder is one, and everything the sandbox writes or deletes is really in there: scripts/sandbox.sh
// asks before each of its commands does anything, and scripts/drive/sandbox.mjs before each of its own. A link that leads
// out (an app folder that's somebody's real one) would have it write, or delete, over there.
//   node scripts/drive/inside.mjs <sandbox folder>      exits 1 and says why, when it isn't
import { existsSync, lstatSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { userInfo } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Where the sandbox's own scripts write. (Not all of its home: Herdr puts links to its programs in ~/.local/bin.)
const WRITTEN = ["home/.config", "home/.herdr", "home/work", "drive", "remotes"];
const there = (p) => { try { return lstatSync(p); } catch { return null; } };
// Where a path ends up, also when its last part isn't there yet.
const ends = (p) => { try { return realpathSync(p); } catch { const at = there(p); return at?.isSymbolicLink() ? ends(resolve(dirname(p), readlinkSync(p))) : dirname(p) === p ? p : join(ends(dirname(p)), p.slice(dirname(p).length).replace(/^\//, "")); } };

// null when all is well, else why not.
export function outside(root) {
  if (!isAbsolute(root) || root.split("/").includes("..")) return `"${root}" isn't a whole path: nothing was changed`;
  if (!there(root)) return null; // nothing there yet
  const real = ends(root), within = (p) => p === real || p.startsWith(`${real}/`);
  if (!existsSync(root)) return `${root} leads to ${real}, which isn't there: nothing was changed`;
  const own = userInfo().homedir; // (HOME is the sandbox's by now)
  if (own && `${ends(own)}/`.startsWith(`${real === "/" ? "" : real}/`)) return `${root} holds your own home: nothing was changed`;
  if (readdirSync(root).length && !there(join(root, "owner")) && !there(join(root, "home/.config/herdr-app"))) return `${root} is there already and isn't a sandbox: nothing was changed`;
  const walk = (p) => {
    const s = there(p);
    if (!s) return null;
    if (s.isSymbolicLink()) { const to = ends(p); return within(to) ? null : `${p} leads out of the sandbox, to ${to}: nothing was changed (take that link away first)`; }
    if (s.isDirectory()) for (const n of readdirSync(p)) { const bad = walk(join(p, n)); if (bad) return bad; }
    return null;
  };
  const home = there(join(root, "home"));
  if (home?.isSymbolicLink()) return walk(join(root, "home")) ?? `${join(root, "home")} is a link: nothing was changed`;
  for (const p of ["owner", "long.made", "window.log", ...WRITTEN]) { const bad = walk(join(root, p)); if (bad) return bad; }
  return null;
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const why = outside(process.argv[2] ?? "");
  if (why) { console.error(`sandbox: ${why}`); process.exitCode = 1; }
}
