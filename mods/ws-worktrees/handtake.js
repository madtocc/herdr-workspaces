// handtake.js: who has a trouble in hand (handbook.js), for what Herdr's window hands over: the bell and Needs you (prhands.js), a
// refused Pull in Changes and a Worktrees row. Each takes the record before it types or starts anything. Copied, the same, in
// ws-switcher, ws-changes and ws-worktrees.
import { agents, terminals, home, readTextFile } from "herdr";
import fs from "fs/promises";
import { exec } from "./posix.js";
import { atShell } from "./handfacts.js";
import { Handbook, standing, takenWords } from "./handbook.js";

let kept = null;
export const book = () => (kept ??= new Handbook({ list: (d) => fs.readdir(d), read: (f) => readTextFile(f).catch(() => null), sh: (script, args) => exec("sh", ["-c", script, "sh", ...args], { timeout: 20000 }) }, home()));

// This computer's sessions, as handbook.js asks for them.
export function sessionsNow() {
  const by = new Map(agents().map((a) => [String(a.address), a]));
  return terminals().filter((t) => t.address != null && !String(t.address).includes("/")).map((t) => {
    const a = by.get(String(t.address));
    return { id: String(t.address), made: t.created_ms ?? null, live: t.state === "live", state: a ? a.status || "idle" : null, shell: atShell(t) };
  });
}
export const madeOf = (address) => terminals().find((t) => String(t.address) === String(address))?.created_ms ?? null;

// Takes it: null, or why not. also: the other keys that the same trouble may be handed under. They're looked at once more with it in hand: who
// took one of them in the same moment does the same, so never both have it.
export async function takeHand(rec, also = []) {
  const taken = (r) => takenWords(r.rec, r.state), keys = also.filter((k) => k && k !== rec.key), theirs = () => (keys.length ? book().holder(keys, sessionsNow()) : null);
  try {
    const other = await theirs();
    if (other) return taken(other);
    const r = await book().take(rec, (had) => standing(had, sessionsNow()) === null);
    if (r.ok) {
      const late = await theirs();
      if (late) await book().drop(rec);
      return late && taken(late);
    }
    return r.rec ? taken({ rec: r.rec, state: standing(r.rec, sessionsNow()) }) : "Couldn't note who has it, so nobody was told. Try again.";
  } catch (e) { return `Couldn't look who has it: ${String(e?.message ?? e).slice(0, 160)}`; }
}
export const noteHand = (rec, fields) => book().set(rec, fields).catch(() => null);
export const dropHand = (rec) => book().drop(rec).catch(() => false);
