#!/bin/sh
# Workspace windows (macOS): another Herdr window for one workspace. It has its own app home
# (~/.herdr/windows/<name>: its selection, its layout's state, where it sits) and the same
# herdr-core session, so its spaces, terminals and agents are the first window's. The switcher
# runs this (windows.js); it isn't meant to be run by hand.
#
#   herdr-ws-window.sh open <workspace> <from-home> <name> <seed>
#       The window that shows <workspace> comes forward, restored if minimized. Else <name>'s home
#       is made from <from-home> (its mods, themes, keys and programs) and <seed> (settings.json,
#       shared.json, layouts/workspaces.json, written by the switcher), the window starts there,
#       and this waits until it answers.
#   herdr-ws-window.sh raise <home>
#       That home's window comes forward, restored if minimized, with the keyboard.
#   herdr-ws-window.sh release <home> <record>
#       In the background: once that home's window has quit, its record in ~/.herdr/windows/live goes.
#   herdr-ws-window.sh holder <workspace> <from-home>
#       The home of a live window other than <from-home> that shows <workspace> (exit 2: none), from
#       the windows themselves, not their records.
#   herdr-ws-window.sh hidden <home>
#       Exit 0 when that home's Herdr is hidden (its red button or Cmd+H), 1 when it isn't, 2: none.
#   herdr-ws-window.sh forget <name>
#       A deleted workspace's window homes (<name>, <name>-2 …) and their records go, where no window
#       runs: the next workspace with its id starts afresh.
#
# One at a time (lockf on ~/.herdr/windows/.lock), so two asks for one workspace, from one window
# or two, find one window. A window is live while a Herdr process holds its control socket (lsof):
# a saved process id or a socket file left by a crash never counts. A window that's live but slow
# to answer is never opened a second time.
# Prints one JSON line when done ({"ok":true,"home":…,"raised":…}). Else a line on stderr and
#   exit 2: no live window there; 3: it didn't answer in time (it may still be running);
#   4: it shows another workspace now; 75: another open is taking too long; 1: anything else.
set -eu

win=$HOME/.herdr/windows
live=$win/live
lock=$win/.lock

fail() { code=$1; shift; echo "$*" >&2; exit "$code"; }

# The process holding a home's control socket, when it's a Herdr.
pid_of() {
  p=$(lsof -t "$1/herdr-app.sock" 2>/dev/null | head -1) || true
  [ -n "$p" ] || return 1
  case $(ps -o comm= -p "$p" 2>/dev/null) in
    */Contents/MacOS/Herdr|*/herdr-app|herdr-app|Herdr) echo "$p" ;;
    *) return 1 ;;
  esac
}

# The workspace a home's window shows, as its shared state was last saved ("" for All spaces).
shows() {
  sed -n 's/.*"workspaces\.active":"\([^"]*\)".*/\1/p' "$1/shared.json" 2>/dev/null | head -1
}

field() { sed -n "s/.*\"$2\":\"\\([^\"]*\\)\".*/\\1/p" "$1" 2>/dev/null | head -1; }

raise() {
  h=$1
  pid=$(pid_of "$h") || fail 2 "No window is open there."
  # The window asks for the front itself (its "raise"), but macOS gives the front only to an app
  # the one in front lets have it: so it's asked for from here, a child of the window in front.
  osascript -l JavaScript -e 'ObjC.import("AppKit"); function run(a) { const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(a[0])); return app.isNil() ? "none" : String(app.activateWithOptions($.NSApplicationActivateAllWindows)); }' "$pid" >/dev/null 2>&1 || true
  # Then its own raise: in front, restored if minimized, with the keyboard.
  reply=$(printf '{"raise":true}\n' | nc -U -w 4 "$h/herdr-app.sock" 2>/dev/null) || true
  case $reply in
    *'"ok":true'*) printf '{"ok":true,"home":"%s","raised":true}\n' "$h" ;;
    *) fail 3 "The window didn't answer in time." ;;
  esac
}

# The Herdr.app (or herdr-app) the asking window runs, from its own socket.
app_of() {
  p=$(pid_of "$1") || p=""
  bin=""
  [ -n "$p" ] && bin=$(ps -o comm= -p "$p" 2>/dev/null)
  [ -n "$bin" ] || bin=$(command -v herdr-app 2>/dev/null) || true
  [ -n "$bin" ] || fail 1 "Herdr's program wasn't found."
  echo "$bin"
}

# The live window that shows <ws>, wherever its record says (or doesn't), other than <not>: every
# window's home here, the default one and <also>.
holder() {
  ws=$1 not=$2 also=$3
  for h in "$win"/w* "${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app" "$also"; do
    [ -d "$h" ] && [ "$h" != "$not" ] || continue
    pid_of "$h" >/dev/null || continue
    [ "$(shows "$h")" = "$ws" ] || continue
    echo "$h"
    return 0
  done
  return 1
}

open_ws() {
  ws=$1 src=$2 name=$3 seed=$4
  mkdir -p "$live"
  # The window that shows it already: forward.
  if h=$(holder "$ws" "" "$src"); then
    rm -rf "$seed"
    raise "$h"
    return
  fi
  # Records of windows that aren't running (a crash, or a start that never finished): nothing holds them.
  for f in "$live"/*.json; do
    [ -f "$f" ] || continue
    h=$(field "$f" home)
    [ -n "$h" ] && pid_of "$h" >/dev/null || rm -f "$f"
  done
  # Its home: <name>, or <name>-2, -3 … while another window runs in that one.
  h=$win/$name
  n=1
  while pid_of "$h" >/dev/null; do n=$((n + 1)); h=$win/$name-$n; done
  key=${h##*/}
  bin=$(app_of "$src")
  mkdir -p "$h/layouts"
  # What decides how it looks and behaves, from the asking window's home. Not its state: the
  # selection, the layout's panel and where it sits are this window's own.
  rsync -a --delete "$src/mods/" "$h/mods/"
  [ -d "$src/themes" ] && rsync -a --delete "$src/themes/" "$h/themes/"
  for f in keys.json programs.json installed.json seen.json update-notes.json; do
    [ -f "$src/$f" ] && cp "$src/$f" "$h/$f"
  done
  for f in "$src"/layouts/*.json; do
    [ -f "$f" ] && cp "$f" "$h/layouts/"
  done
  cp "$seed/settings.json" "$h/settings.json"
  cp "$seed/shared.json" "$h/shared.json"
  for f in "$seed"/layouts/*.json; do
    [ -f "$f" ] && cp "$f" "$h/layouts/"
  done
  rm -rf "$seed"
  # Held for it while it starts; taken away again if anything below fails, unless kept.
  rec=$live/$key.json
  started=$(date +%s)
  printf '{"key":"%s","home":"%s","ws":"%s","pending":true,"at":%s}\n' "$key" "$h" "$ws" "$((started * 1000))" >"$rec"
  keep=0
  trap '[ "$keep" = 1 ] || rm -f "$rec"' EXIT
  set -- --env "HOME=$HOME" --env "PATH=$PATH" --env "HERDR_APP_HOME=$h" --env HERDR_APP_NO_UPDATE=1
  for v in HC_SESSION HC_SOCKET XDG_STATE_HOME XDG_CONFIG_HOME XDG_DATA_HOME XDG_RUNTIME_DIR HERDR_APP_NO_SOUND; do
    eval "val=\${$v-}"
    [ -n "$val" ] && set -- "$@" --env "$v=$val"
  done
  case $bin in
    */Contents/MacOS/*)
      out=$(open -n -a "${bin%/Contents/MacOS/*}" "$@" 2>&1) || fail 1 "Herdr couldn't start the window: $(printf '%s' "${out:-open failed}" | tail -1)"
      ;;
    *)
      # A herdr-app that isn't an app bundle: started straight, with the same variables.
      envs=""
      while [ $# -gt 0 ]; do envs="$envs $(printf '%s' "$2" | sed "s/'/'\\\\''/g; s/^/'/; s/\$/'/")"; shift 2; done
      eval "nohup env $envs \"\$bin\" >/dev/null 2>&1 &"
      ;;
  esac
  until pid_of "$h" >/dev/null && HERDR_APP_HOME=$h "$bin" status >/dev/null 2>&1; do
    if [ "$(date +%s)" -ge $((started + 30)) ]; then
      # It may still come up (a cold start): held for it while pending counts (45 s from its start),
      # then the record goes if no window runs there, so it can be opened again.
      keep=1
      ( while [ "$(date +%s)" -lt $((started + 45)) ]; do sleep 0.5; pid_of "$h" >/dev/null && exit 0; done; rm -f "$rec" ) </dev/null >/dev/null 2>&1 &
      fail 1 "Herdr didn't open the window in 30 seconds. It may still come up."
    fi
    sleep 0.5
  done
  keep=1
  printf '{"ok":true,"home":"%s","raised":false}\n' "$h"
}

# After a window's switcher closes: once that window has quit (its socket no longer held), its
# record goes, so the others see its workspace free. A sidebar hidden, not quit, keeps it.
release() {
  h=$1 rec=$2
  i=0 gone=0
  while [ "$i" -lt 10 ]; do
    sleep 0.5
    # Gone twice in a row: one slow lsof never takes a running window's record.
    if pid_of "$h" >/dev/null; then gone=0; else gone=$((gone + 1)); fi
    [ "$gone" -ge 2 ] && { rm -f "$rec"; return; }
    i=$((i + 1))
  done
}

# A deleted workspace's homes where no window runs, and their records.
forget() {
  for h in "$win/$1" "$win/$1"-*; do
    [ -d "$h" ] || continue
    case ${h##*/} in "$1"|"$1"-[0-9]|"$1"-[0-9][0-9]) ;; *) continue ;; esac
    pid_of "$h" >/dev/null && continue
    rm -f "$live/${h##*/}.json"
    rm -rf "$h"
  done
}

valid_name() {
  case $1 in w[0-9a-f]*) ;; *) fail 1 "Not a window name: $1" ;; esac
  case $1 in *[!0-9a-fw]*) fail 1 "Not a window name: $1" ;; esac
}

case ${1:-} in
  holder)
    [ $# -eq 3 ] || fail 1 "usage: herdr-ws-window.sh holder <workspace> <from-home>"
    holder "$2" "$3" "$3" || fail 2 "No other window shows it."
    ;;
  forget)
    [ $# -eq 2 ] || fail 1 "usage: herdr-ws-window.sh forget <name>"
    valid_name "$2"
    mkdir -p "$win"
    lockf -k -t 45 "$lock" sh "$0" --forget "$2" || exit $?
    ;;
  --forget) forget "$2" ;;
  release)
    [ $# -eq 3 ] || fail 1 "usage: herdr-ws-window.sh release <home> <record>"
    case $3 in "$live"/*.json) ;; *) fail 1 "Not a window record: $3" ;; esac
    release "$2" "$3" </dev/null >/dev/null 2>&1 &
    ;;
  raise) [ $# -eq 2 ] || fail 1 "usage: herdr-ws-window.sh raise <home>"; raise "$2" ;;
  hidden)
    [ $# -eq 2 ] || fail 1 "usage: herdr-ws-window.sh hidden <home>"
    pid=$(pid_of "$2") || fail 2 "No window is open there."
    said=$(osascript -l JavaScript -e 'ObjC.import("AppKit"); function run(a) { const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(a[0])); return app.isNil() ? "none" : String(app.hidden); }' "$pid" 2>/dev/null) || said=""
    [ "$said" = true ] || exit 1
    ;;
  open)
    [ $# -eq 5 ] || fail 1 "usage: herdr-ws-window.sh open <workspace> <from-home> <name> <seed>"
    case $2 in ""|.*|*[!A-Za-z0-9._-]*) fail 1 "Not a workspace id: $2" ;; esac
    valid_name "$4"
    [ -d "$3/mods" ] || fail 1 "No Herdr home at $3"
    case $5 in "$win"/seed-*) ;; *) fail 1 "Not a seed folder: $5" ;; esac
    [ -f "$5/settings.json" ] && [ -f "$5/shared.json" ] || fail 1 "No seed at $5"
    mkdir -p "$win"
    lockf -k -t 45 "$lock" sh "$0" --locked "$@" || exit $?
    ;;
  --locked) shift; shift; open_ws "$@" ;;
  *) sed -n '2,29p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
