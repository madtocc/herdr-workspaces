// The files behind phoneasks.js's Asker, as the part for phones has them: at once, and each in its folder for the person alone.
import fs from "node:fs";
import { write } from "./book.js";

export const filesOf = (dir) => ({
  dir: () => dir,
  list: (d) => fs.readdirSync(d),
  read: (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } },
  put: (f, text) => { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); write(f, text); },
  move: (from, to) => { try { fs.renameSync(from, to); return true; } catch { return false; } },
  drop: (f) => fs.rmSync(f, { force: true }),
});
export const writtenAt = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return Infinity; } };
// Whether the taker that says it's `by` is still there: the background runner by its number, a window by its record. null: whether anybody is.
export function lives(by, { needs, sessions, home }) {
  if (by?.pid) return needs.alive() && needs.file(`${home}/.herdr/runner/alive`, JSON.parse)?.pid === by.pid;
  if (by?.window) return sessions.windows().some((r) => r.key === by.window);
  return needs.alive() || sessions.windows().length > 0;
}
