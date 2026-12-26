// The scripts mods run, acted out on files in memory (scripts/drive/shell.mjs): what differs from a real sh shows here,
// each answer compared with the sh of this computer on the same files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Host } from "../scripts/drive/host.mjs";
import { answer } from "../scripts/drive/programs.mjs";

const FILES = { "a b.txt": "one\ntwo\n", "c.md": "---\nid: X\n---\nbody\n", "sub/d.txt": "three\n", ".hidden": "h\n" };
const SCRIPTS = [
  'cd "$1"; set --; echo $#; set -- "$@" "a b"; echo $#; set -- "$@" c; echo "$#" "$@"',
  'cd "$1" 2>/dev/null || exit 0; set --; n=0; for f in * .[!.]* ..?*; do [ -f "$f" ] || continue; set -- "$@" "./$f"; n=$((n + 1)); [ "$n" -lt 600 ] || break; done; for f; do echo "$f"; done',
  'for p; do (cd "$p" 2>/dev/null && pwd -P >/dev/null && echo yes) || echo no; done',
  'cd "$1"; for f in *.md; do [ -f "$f" ] || continue; printf "\\036%s\\036" "$f"; cat "./$f"; done',
  'cd "$1"; cat "a b.txt" | while read -r l; do echo "<$l>"; done; echo "${1##*/}" | wc -l | tr -d " "',
  'x=a/b/c.txt; echo "${x##*/} ${x%/*} ${x%.txt} ${x#a/} ${#x} ${y:-none} ${x:+set}"',
  'cd "$1"; case "$(ls)" in *c.md*) echo has ;; *) echo not ;; esac; if [ -d sub ] && ! [ -e nope ]; then echo dir; else echo none; fi',
  'cd "$1"; i=0; while [ "$i" -lt 3 ]; do i=$((i + 1)); [ "$i" = 2 ] && continue; echo $i; done; grep -c o "a b.txt"; sed -n "2p" "a b.txt"; exit 3',
  'f() { echo "in $1"; return 4; }; f x; echo $?; cat <<EOF\nhere $1x\nEOF',
  'cd "$1"; find . -type f ! -path "./.*" | sed "s|^\\./||" | sort; head -n 1 "a b.txt"; cat nope 2>/dev/null || echo gone',
];
test("scripts answer as the computer's own sh does", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "sh-test-")));
  try {
    for (const [f, t] of Object.entries(FILES)) { mkdirSync(join(dir, f, ".."), { recursive: true }); writeFileSync(join(dir, f), t); }
    const host = new Host({ now: 0, home: dir, files: Object.fromEntries(Object.entries(FILES).map(([f, t]) => [`~/${f}`, t])) }, { mods: dir });
    for (const s of SCRIPTS) {
      const real = spawnSync("/bin/sh", ["-c", s, "sh", dir], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: dir, LC_ALL: "C" } }), ours = await answer(host, "sh", ["-c", s, "sh", dir], { cwd: dir });
      assert.deepEqual({ code: ours.code, out: ours.stdout }, { code: real.status, out: real.stdout }, s);
    }
    host.end();
  } finally { rmSync(dir, { recursive: true }); }
});
