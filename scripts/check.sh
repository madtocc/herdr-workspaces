#!/bin/sh
# The package's checks: run before a commit, a pull request or a release (release.sh and CI run it).
# Offline, a few seconds, in any clean checkout or worktree: it reads only this repo, never your Herdr
# home (~/.config/herdr-app) or ~/.herdr. Needs sh, git and Node 20.6+.
#
#   scripts/check.sh
#   HERDR_WS_PRIVATE_WORDS=~/private-words.txt scripts/check.sh   # also look for these words (one per line;
#                                                                 # keep the file outside the repo)
#
# It also draws every mod and presses each control it shows (check-screens.mjs), and runs the tests in tests/: both with
# scripts/drive.mjs, so with no window and nothing done for real.
#
# One line per failure, `check: <what> — <fix>`, and exit 1 when any failed. Every check runs, so one run
# shows everything. The JavaScript ones (copies, look constants, examples, pure files, shared keys) are in
# check-copies.mjs; scripts/copies.txt lists the byte copies.
set -u
cd "$(dirname "$0")/.." || exit 2
command -v node >/dev/null 2>&1 || { echo "check: node isn't on PATH — install Node 20.6 or newer" >&2; exit 2; }

passed=0 total=0
# step <name> <function>: runs a check; it prints its failures and returns non-zero.
step() {
  total=$((total + 1))
  out=$("$2" 2>&1)
  rc=$?
  [ -n "$out" ] && printf '%s\n' "$out"
  [ "$rc" -eq 0 ] && passed=$((passed + 1))
  return 0
}
# later <number> <function>: starts a slow one now, beside the rest; its step prints what it said, after the wait.
slow=$(mktemp -d) || { echo "check: mktemp -d failed — free some space in \$TMPDIR" >&2; exit 2; }
later() { ( "$2" >"$slow/$1" 2>&1; echo $? >"$slow/$1.code" ) & }
collect() { cat "$slow/$1"; c=$(cat "$slow/$1.code"); rm -f "$slow/$1" "$slow/$1.code"; rmdir "$slow" 2>/dev/null; return "$c"; }
bad() { printf 'check: %s — %s\n' "$1" "$2"; }

# 5: a dialog's header has a Close ×, never a written "Esc" (only Open file's chip copies Go to…).
esc() {
  hits=$(grep -rn 'child("Esc")' mods/ws-* | grep -v '^mods/ws-open/main.js:')
  n=$(grep -rn 'child("Esc")' mods/ws-open/main.js | wc -l | tr -d ' ')
  [ -z "$hits" ] && [ "$n" = 1 ] && return 0
  [ -n "$hits" ] && printf '%s\n' "$hits" | while IFS= read -r h; do bad "written \"Esc\" at ${h%%:*}:$(echo "$h" | cut -d: -f2)" "draw a Close × (closeX()) instead; Esc works anyway"; done
  [ "$n" = 1 ] || bad "mods/ws-open/main.js has $n child(\"Esc\"), not 1" "its Esc chip copies Go to…; keep exactly that one"
  return 1
}

# 6: no personal paths, emails or private names in the package.
personal() {
  f=0
  hits=$(git grep --untracked -nIE '(^|[^:A-Za-z0-9_>}).-])/(Users|home)/[A-Za-z][A-Za-z0-9._-]*' -- . ':!AGENTS.md' ':!scripts/check.sh')
  [ -n "$hits" ] && { printf '%s\n' "$hits" | while IFS= read -r h; do bad "a home path at $(echo "$h" | cut -d: -f1-2)" "write ~/… or a demo path (~/work/acme/…)"; done; f=1; }
  hits=$(git grep --untracked -nIE '[A-Za-z]:(\\\\|\\)Users(\\\\|\\)[A-Za-z]' -- . ':!scripts/check.sh')
  [ -n "$hits" ] && { printf '%s\n' "$hits" | while IFS= read -r h; do bad "a Windows home path at $(echo "$h" | cut -d: -f1-2)" "write %USERPROFILE%\\… or a demo path"; done; f=1; }
  # highlight.js names its authors as it came.
  # Allowed: the demo account, example and no-reply addresses, GitHub's ssh user.
  hits=$(git grep --untracked -nIoE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' -- . ':!scripts/check.sh' ':!mods/ws-switcher/phone/highlight.js' |
    grep -viE ':(sam@hey\.dev|[^@]+@example\.[a-z.]+|noreply@.*|[^@]+@users\.noreply\.github\.com|git@github\.com)$')
  [ -n "$hits" ] && { printf '%s\n' "$hits" | while IFS= read -r h; do bad "an email at $(echo "$h" | cut -d: -f1-2): ${h#*:*:}" "use a demo address (sam@hey.dev, …@example.com)"; done; f=1; }
  if [ -n "${HERDR_WS_PRIVATE_WORDS:-}" ] && [ -r "$HERDR_WS_PRIVATE_WORDS" ]; then
    # The repo's owner is public (madtocc: the installers' and update check's address).
    hits=$(grep -v '^[[:space:]]*$' "$HERDR_WS_PRIVATE_WORDS" | grep -vix 'madtocc' | git grep --untracked -nIiwF -f - -- . ':!scripts/check.sh')
    [ -n "$hits" ] && { printf '%s\n' "$hits" | while IFS= read -r h; do bad "a private word at $(echo "$h" | cut -d: -f1-2)" "use the demo names (Acme, Globex, Initech; api, web, docs)"; done; f=1; }
  fi
  return $f
}

# 8b: the background runner's files load under its stand-ins, and loading them writes nothing.
runner() {
  d=$(mktemp -d) || { bad "mktemp -d failed" "free some space in \$TMPDIR"; return 1; }
  f=0
  for m in automations.js prs.js ghboard.js defs.js; do
    err=$(cd mods/ws-switcher && HOME=$d HERDR_APP_HOME=$d/app node --import ./runner/register.js -e "
      setTimeout(() => { console.error('took over 15 s'); process.exit(1); }, 15000).unref();
      import('./$m').then(() => process.exit(0), (e) => { console.error(String(e && e.message || e).split('\n')[0]); process.exit(1); });" 2>&1) ||
      { bad "mods/ws-switcher/$m doesn't load under the runner's stand-ins ($err)" "run: cd mods/ws-switcher && node --import ./runner/register.js -e \"import('./$m')\""; f=1; }
  done
  left=$(find "$d" -type f | sed "s#^$d/##")
  if [ -n "$left" ]; then
    bad "loading the runner's files wrote $(echo "$left" | tr '\n' ' ')(in $d)" "a module does work when it loads: move it into a function the runner calls"
    return 1
  fi
  find "$d" -depth -type d -exec rmdir {} \; 2>/dev/null
  return $f
}

# 9: the installers link every command, Windows gets a .cmd for each, and the publish workflow finds its lines.
installers() {
  f=0
  # herdr-ws-once is the launcher's and History's own (they find it by its folder), never typed, and not for Windows.
  # herdr-ws-listen is Specs' own in the same way.
  bins=$(ls mods/ws-switcher/bin | grep -v '\.' | grep -vx -e 'herdr-ws-once' -e 'herdr-ws-listen' | sort)
  cmds=$(sed -n 's/^ *commands="\(.*\)"$/\1/p' install.sh | tr ' ' '\n' | grep . | sort)
  # TODO(owner): herdr-ws-statusline isn't linked by install.sh or README's Install by hand (herdr-ws-agent finds
  # it by its own folder), yet README tells people to put it in their Claude settings. Link it or keep it out; until
  # then it's the one exception.
  extra=$(echo "$bins" | grep -vx 'herdr-ws-statusline')
  if [ "$extra" != "$cmds" ]; then
    for c in $(printf '%s\n%s\n' "$extra" "$cmds" | sort | uniq -u); do
      if echo "$cmds" | grep -qx "$c"; then bad "install.sh links $c, which isn't in mods/ws-switcher/bin" "take it out of install.sh's commands"
      else bad "mods/ws-switcher/bin/$c isn't in install.sh's commands" "add it there and to README's Install by hand (ln -s …)"; fi
    done
    f=1
  fi
  for c in $bins; do [ -f "mods/ws-switcher/bin/$c.cmd" ] || { bad "mods/ws-switcher/bin/$c has no $c.cmd" "add one for Windows (copy a sibling .cmd)"; f=1; }; done
  grep -qx "  release=''" install.sh || { bad "install.sh has no line \"  release=''\"" "put it back as it was: the publish workflow writes the release there"; f=1; }
  grep -qE '^\$Release = ""'"$(printf '\r')"'?$' install.ps1 || { bad "install.ps1 has no line '\$Release = \"\"'" "put it back as it was: the publish workflow writes the release there"; f=1; }
  return $f
}

# 10: the lists of mods, the README's count and its Install by hand agree with the package.
words() { # 1..99 in words, as the README spells counts
  set -- one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen
  n=$w_n
  if [ "$n" -lt 20 ]; then shift $((n - 1)); echo "$1"; return; fi
  o=$((n % 10)) one=
  [ "$o" -gt 0 ] && { shift $((o - 1)); one=-$1; }
  set -- twenty thirty forty fifty sixty seventy eighty ninety
  shift $((n / 10 - 2)); echo "$1$one"
}
lists() {
  f=0
  have=$(ls -d mods/ws-*/ | sed 's#mods/##; s#/$##' | sort)
  # The mods sync-from-home.sh copies: its one top-level `for mod in ws-…; do` line.
  synced=$(sed -n 's/^for mod in \(ws-.*\); do$/\1/p' scripts/sync-from-home.sh | tr ' ' '\n' | grep . | sort)
  if [ "$have" != "$synced" ]; then
    gone=$(printf '%s\n%s\n' "$have" "$synced" | sort | uniq -u)
    for m in $gone; do bad "$m is in mods/ or scripts/sync-from-home.sh's list, not both" "make the list in sync-from-home.sh (for mod in …) name every mods/ws-* folder"; done
    [ -n "$gone" ] || bad "scripts/sync-from-home.sh names a mod twice, or has more than one top-level \"for mod in ws-…\" line" "keep one list, each mod once"
    f=1
  fi
  w_n=$(echo "$have" | wc -l | tr -d ' ')
  want=$(words)
  said=$(tr '\n' ' ' < README.md | grep -oE 'the [a-z-]+ +folders in .mods/' | awk '{print $2}')
  [ -n "$said" ] || { bad "README.md no longer says \"the <count> folders in \`mods/\`\"" "update check 10b in scripts/check.sh"; f=1; }
  for s in $said; do [ "$s" = "$want" ] || { bad "README.md says \"the $s folders\", mods/ has $want" "write \"the $want folders\" in README.md (Install by hand and Update)"; f=1; }; done
  install=$(awk '/^## Install/ { on = 1; next } on && /^## / { exit } on' README.md)
  for s in examples/skills/*/SKILL.md; do
    n=$(basename "$(dirname "$s")")
    echo "$install" | grep 'herdr-ws-skills share' | grep -qw "$n" || { bad "README.md's Install by hand doesn't name the skill $n" "add it to the herdr-ws-skills share line"; f=1; }
  done
  linked=$(echo "$install" | grep -oE 'ln -s [^ ]*/bin/herdr-ws-[a-z-]+' | sed 's#.*/##' | sort -u)
  cmds=$(sed -n 's/^ *commands="\(.*\)"$/\1/p' install.sh | tr ' ' '\n' | grep . | sort)
  if [ "$linked" != "$cmds" ]; then
    for c in $(printf '%s\n%s\n' "$linked" "$cmds" | sort | uniq -u); do bad "$c is in install.sh's commands or README's Install by hand (ln -s), not both" "make them name the same commands"; done
    f=1
  fi
  return $f
}

# 11: the drawings agree, every drawing is rendered by both scripts, every picture is in the README.
drawings() {
  f=0
  sh scripts/check-drawings.sh >/dev/null 2>"${TMPDIR:-/tmp}/check-drawings.$$" || {
    sed 's/^/check: /; s/$/ — redraw it to match mods\/ws-switcher\/preview.svg/' "${TMPDIR:-/tmp}/check-drawings.$$"; f=1; }
  rm -f "${TMPDIR:-/tmp}/check-drawings.$$"
  svgs=$(ls mods/*/preview*.svg | sort)
  pairs='mods/[A-Za-z0-9/_.-]+\.svg:[A-Za-z0-9/_.-]+\.png'
  render=$(grep -oE "$pairs" scripts/render-preview.sh | sort)
  release=$(grep -oE "$pairs" scripts/release.sh | sort)
  [ "$(echo "$render" | sed 's/:.*//')" = "$svgs" ] || { bad "render-preview.sh's pairs don't name every mods/*/preview*.svg" "add each drawing with its picture to pairs"; f=1; }
  [ "$render" = "$release" ] || { bad "release.sh's drawing list differs from render-preview.sh's pairs" "make the two lists the same"; f=1; }
  for p in previews/*.png; do grep -qF "$p" README.md || { bad "$p isn't shown in README.md" "add it to What you get, or delete it"; f=1; }; done
  return $f
}

# 13: CHANGELOG.md's Unreleased has the shape release.sh and the GitHub release expect.
changelog() {
  grep -q '^## \[Unreleased\]' CHANGELOG.md || { bad "CHANGELOG.md has no ## [Unreleased]" "add it above the latest release"; return 1; }
  out=$(awk '/^## \[Unreleased\]/ { on = 1; next } on && /^## \[/ { exit }
    on && !/^$/ && !/^### (New|Fixed|Changed)$/ && !/^- \*\*.+\*\*/ && !/^  / { print NR": "substr($0, 1, 60) }' CHANGELOG.md)
  [ -z "$out" ] && return 0
  echo "$out" | while IFS= read -r l; do bad "CHANGELOG.md:${l%%:*} isn't a heading or a bullet ($(echo "${l#*: }"))" "use ### New, ### Fixed or ### Changed, then \"- **Headline.** detail\""; done
  return 1
}

# 14: each copy of a Herdr mod names the Herdr version it was made from.
herdrcopies() {
  f=0
  for m in ws-spaces ws-agents ws-tabs ws-new-menu ws-chrome ws-toast ws-status ws-changes ws-files ws-pane; do
    head -8 "mods/$m/main.js" | grep -qE "Herdr's \`[a-z-]+\` (\(|mod,? )v?[0-9]+\.[0-9]+\.[0-9]+" ||
      { bad "mods/$m/main.js doesn't name its Herdr base in lines 1-8" "say \"A copy of Herdr's \`<mod>\` (x.y.z …\" at its top"; f=1; }
  done
  return $f
}

# 15: ws-settings' main.js is written by the switcher (settingsbuild.js); nobody edits it.
generated() {
  head -1 mods/ws-settings/main.js | grep -q '^// GENERATED' && return 0
  bad "mods/ws-settings/main.js doesn't start with // GENERATED" "it's rebuilt by ws-switcher/settingsbuild.js: change that, not this file"
  return 1
}

# 16: every script parses, and no class has two methods of one name.
syntax() {
  f=0
  # Each file parsed as a module, all in one node: `node --check a.js b.js` checks only a.js, and Node 22 lets a
  # .js file with imports and a syntax error pass --check when no package.json says "type": "module".
  out=$( { git ls-files -co --exclude-standard '*.js' '*.mjs'; grep -l '^#!/usr/bin/env node' mods/ws-switcher/bin/* 2>/dev/null; } |
    node --no-warnings --experimental-vm-modules -e '
      const fs = require("fs"), { SourceTextModule } = require("vm");
      // A second method of one name silently replaces the first. Classes are read as they are laid out here: "class"
      // at the start of a line, members two blanks in, closed by "}" at the start of a line. A get and a set are a pair.
      const twice = (f, text) => {
        let had = null;
        text.split("\n").forEach((l, i) => {
          if (/^(export (default )?)?class /.test(l)) had = l.endsWith("}") ? null : new Set();
          else if (l.startsWith("}")) had = null;
          const m = had && /^  (static )?(?:async )?(get |set )?\*?(#?[\w$]+)\(/.exec(l);
          if (!m) return;
          const [, stat = "", kind = "", name] = m, key = stat + kind + name;
          if (had.has(key) || had.has(stat + name) || (!kind && (had.has(`${stat}get ${name}`) || had.has(`${stat}set ${name}`)))) console.log(`${f}:${i + 1}:${name}`);
          had.add(key);
        });
      };
      for (const f of fs.readFileSync(0, "utf8").split("\n").filter(Boolean)) if (fs.existsSync(f)) { const text = fs.readFileSync(f, "utf8"); try { new SourceTextModule(text); twice(f, text); } catch { console.log(f); } }' ) ||
    { bad "the scripts couldn't be parsed" "run: node --version (it needs 20.6 or newer)"; f=1; }
  for l in $out; do
    case $l in
      *:*) bad "$l is a class's second method of that name, and replaces the first" "give one of the two another name" ;;
      *) bad "$l doesn't parse" "node --input-type=module --check < $l" ;;
    esac
    f=1
  done
  for s in scripts/*.sh install.sh $(grep -l '^#!/bin/sh' mods/ws-switcher/bin/* 2>/dev/null); do
    sh -n "$s" 2>/dev/null || { bad "$s doesn't parse" "sh -n $s"; f=1; }
  done
  return $f
}

# 19: no screen draws more rows than its ceiling for lists of 200 (check-long-lists.mjs, which names the screen).
longlists() { node scripts/check-long-lists.mjs; }

# 20: the tests in tests/, side by side, two processes at most, since the screens take four (scripts/drive/reporter.mjs words a failure).
tests() {
  ls tests/*.test.mjs >/dev/null 2>&1 || { bad "tests/ has no *.test.mjs" "put the tests back: node scripts/drive.mjs --help says how one is written"; return 1; }
  ls tests/*.test.mjs | DRIVE_TRACE=1 xargs -P 2 -n 1 node --test --test-reporter=./scripts/drive/reporter.mjs --test-reporter-destination=stdout
}

# 22: the sandbox's driver (scripts/drive/window.mjs) is only ever in a sandbox's copies of the mods.
driver() {
  hits=$(grep -rl 'ws-drive' mods layouts)
  [ -z "$hits" ] && return 0
  printf '%s\n' "$hits" | while IFS= read -r h; do bad "$h holds the sandbox's driver" "take it out: git checkout -- $h (or delete it), and sync from a home that isn't a sandbox's"; done
  return 1
}

# 21: every mod drawn, with nothing and with the demo workspaces, and each control it shows pressed (check-screens.mjs).
screens() { node scripts/check-screens.mjs; }

later 21 screens
later 16 syntax
later 19 longlists
later 20 tests
after16() { collect 16; }
after19() { collect 19; }
after20() { collect 20; }
after21() { collect 21; }

# 1-4, 7, 8a, 12: check-copies.mjs, which counts its own checks (its last line: tally <passed> <total>).
out=$(node scripts/check-copies.mjs 2>&1)
printf '%s\n' "$out" | grep -v '^tally '
tally=$(printf '%s\n' "$out" | sed -n 's/^tally //p')
if [ -n "$tally" ]; then passed=${tally%% *} total=${tally##* }
else bad "scripts/check-copies.mjs didn't finish" "run it alone: node scripts/check-copies.mjs"; passed=0 total=1; fi

step 5 esc
step 6 personal
step 8b runner
step 9 installers
step 10 lists
step 11 drawings
step 13 changelog
step 14 herdrcopies
step 15 generated
step 22 driver
wait
step 16 after16
step 19 after19
step 20 after20
step 21 after21

if [ "$passed" -eq "$total" ]; then
  echo "check: all $total checks pass"
  [ -n "${HERDR_WS_PRIVATE_WORDS:-}" ] || echo "check: private names not checked (set HERDR_WS_PRIVATE_WORDS to a word list kept outside the repo)"
  exit 0
fi
echo "check: $((total - passed)) of $total checks failed" >&2
exit 1
