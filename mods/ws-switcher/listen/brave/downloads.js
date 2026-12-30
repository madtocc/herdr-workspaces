// The file AI Studio saves, found in Downloads. It goes there under the page's own name ("Generated Audio December 29,
// 2026 - 7_57PM.wav") and nothing in the page can change that, and the person may save sounds of their own from there. So
// what counts as this run's: it wasn't there when Download was about to be pressed (before), it was made after that
// (since), it has the page's name with its time, and it's long enough for the script (least, in seconds). The rest is left alone.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const OURS = /^Generated Audio .*\d{1,2}_\d{2}.*\.wav$/;   // the date and the clock as the computer writes them
export const names = (dir) => fs.readdirSync(dir).filter((n) => OURS.test(n));
// How long a sound is, by the Mac: AI Studio's own file says twice the bytes a second that it has. 0: not a sound.
export function secondsOf(file) {
  try { return Number(/estimated duration: ([\d.]+)/.exec(execFileSync("afinfo", [file], { encoding: "utf8", timeout: 30e3, stdio: ["ignore", "pipe", "ignore"] }))?.[1] ?? 0); } catch { return 0; }
}
// Not chosen in the first seconds after the press: a sound of the person's own could be there before this run's is.
export const settled = ({ since, settle }) => Date.now() >= since + settle;
// The new ones: [{ file, seconds, fits }]. One that fits is this run's; with two that fit nobody can tell.
export function arrived({ downloads, before, since, least }, secs = secondsOf) {
  if (!before || !since) return [];
  let now; try { now = names(downloads).filter((n) => !before.includes(n)); } catch { return []; }
  return now.map((n) => path.join(downloads, n))
    .filter((f) => { try { return fs.statSync(f).birthtimeMs >= since; } catch { return false; } })
    .map((file) => { const seconds = secs(file); return { file, seconds, fits: seconds > 0 && seconds >= least }; });
}
