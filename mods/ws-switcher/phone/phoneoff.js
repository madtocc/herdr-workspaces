// Which workspaces are switched off for phones, as the two files in ~/.herdr/phone say it: for book.js, which keeps them, and for
// whoever does what a phone asked (the background runner, a window), which only reads them. Pure. It's in this folder because book.js
// has to load in a copy that an updater from before made, and that one brings only the files it knows of beside this folder.

export const fold = (id) => String(id).normalize("NFC").toLowerCase();
export const texts = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");
export const FILES = ["options.json", "switched.json"];

// options.json as an object that says which are off, or null. One rule: what's there and can't be read counts as "some
// were off". So without the file, or without `off` in it, every workspace is on only while switched.json isn't there
// either or says that none was off. A text is null when its file isn't there, and undefined when it's there and can't be read.
export function keptOf(options, switched) {
  let j, s = null;
  if (switched !== null) { try { s = { off: JSON.parse(switched).off }; } catch { s = {}; } }
  if (options === null) return s ? null : {};
  try { j = JSON.parse(options); } catch { return null; }
  if (!j || typeof j !== "object" || Array.isArray(j)) return null;
  if (j.off !== undefined && !texts(j.off)) return null;
  if (j.off === undefined && s && !(texts(s.off) && s.off.length === 0)) return null;
  return j;
}

// isOff(id) for these two texts. Every one is off when they don't say which are. A renamed workspace is off here once the part
// for phones has written its new name down, which it does at each look. isOff.any: whether one is off at all, also one without a file.
export function offIn(options, switched) {
  const j = keptOf(options, switched), dark = j && new Set((j.off ?? []).map(fold));
  return Object.assign((id) => !dark || typeof id !== "string" || dark.has(fold(id)), { any: !dark || dark.size > 0 });
}

// The same, read now with one command. exec as Herdr's. A read that fails, for whatever reason, leaves every one off. Whether a file
// is there is asked by itself, because readTextFile answers the same for one that isn't and one that can't be read.
const READ = 'd=$1; shift; [ ! -e "$d" ] || [ -x "$d" ] || exit 1; for f; do if [ -e "$d/$f" ] || [ -L "$d/$f" ]; then cat "$d/$f" 2>/dev/null && printf "\\036+\\036" || printf "\\036-\\036"; else printf "\\036.\\036"; fi; done';
export async function offNow(home, exec) {
  const r = await Promise.resolve(exec("sh", ["-c", READ, "sh", `${home}/.herdr/phone`, ...FILES], { timeout: 5000 })).catch(() => null), got = String(r?.stdout ?? "").split("\x1e");
  if (r?.code !== 0 || got.length !== 5) return offIn(undefined, undefined);
  return offIn(...[0, 2].map((i) => (got[i + 1] === "+" ? got[i] : got[i + 1] === "." ? null : undefined)));
}
