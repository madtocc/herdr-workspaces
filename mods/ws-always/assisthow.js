// How the person writes, for the replies the assistant writes (assistreply.js): the lines and the files they gave in Setup
// (assistant.json's how: { text, files }), read again each time. Setup and the task say what's wrong with a file by the same
// answer. Pure but for the io it's handed.
import { HOW_MAX, HOW_FILES, HOW_FILE_BYTES, long } from "./assistfacts.js";

// One line about a file: what it is, its size, and whether its bytes are text. A link is read as what it leads to.
const LOOK = `f=$1
[ -e "$f" ] || { echo missing; exit 0; }
[ -d "$f" ] && { echo folder; exit 0; }
[ -f "$f" ] || { echo other; exit 0; }
[ -r "$f" ] || { echo closed; exit 0; }
n=$(wc -c <"$f" | tr -d ' ')
[ "$n" -gt "$2" ] && { echo big; exit 0; }
[ "$n" -eq "$(LC_ALL=C tr -d '\\000' <"$f" | wc -c | tr -d ' ')" ] || { echo binary; exit 0; }
if command -v iconv >/dev/null 2>&1; then iconv -f UTF-8 -t UTF-8 <"$f" >/dev/null 2>&1 || { echo binary; exit 0; }; fi
echo text
r=$(realpath "$f" 2>/dev/null) || r=$f
h=$(cd "$3" 2>/dev/null && pwd -P) || h=$3
case $r in "$h"/*) echo in ;; *) echo out ;; esac
printf '%s\\n' "$r"`;
const WRONG = { missing: "isn't there any more", folder: "is a folder", other: "isn't a file", closed: "can't be read", big: `is over ${HOW_FILE_BYTES / 1024} KB`, binary: "isn't a text file", empty: "is empty" };

export const howPath = (path, home) => (path === "~" || path.startsWith("~/") ? `${home}${path.slice(1)}` : path);
// One file: { path, name, text, wrong, real }, wrong being null, or what's wrong with it, to follow its name ("tone.md is a
// folder"). real: where it really is, when that's outside the home (also by a link that leads there), else null.
export async function readHowFile({ exec, readTextFile }, path, home) {
  const at = howPath(String(path), home), out = { path, name: at.split("/").filter(Boolean).pop() ?? at, text: "", wrong: null, real: null };
  if (!at.startsWith("/")) return { ...out, wrong: WRONG.missing };
  try {
    const r = await exec("sh", ["-c", LOOK, "sh", at, String(HOW_FILE_BYTES), home], { timeout: 10000 }), [is, side, ...real] = r.code === 0 ? String(r.stdout ?? "").replace(/\n$/, "").split("\n") : ["closed"];
    if (is !== "text") return { ...out, wrong: WRONG[is] ?? WRONG.closed };
    const text = long(await readTextFile(at), HOW_FILE_BYTES);
    return text ? { ...out, text, real: side === "out" ? real.join("\n") : null } : { ...out, wrong: WRONG.empty };
  } catch { return { ...out, wrong: WRONG.closed }; }
}
// All of it: { text, files }, files as readHowFile gives them.
export async function readHow(io, how, home) {
  return { text: long(how?.text, HOW_MAX), files: await Promise.all((how?.files ?? []).slice(0, HOW_FILES).map((f) => readHowFile(io, f, home))) };
}
