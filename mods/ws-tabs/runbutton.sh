#!/bin/sh
# ws-tabs' run buttons: runs a button's command (its first argument) in the person's shell and notes how
# it ended in ~/.herdr/cache/run-buttons/<terminal>.exit ("running", then the exit code, each followed by
# the start's id, its second argument when there is one), for the bar.
# The traps aren't "ignore", so the command still gets Ctrl+C, and this lives to write the code after it;
# a job that got SIGINT or SIGTERM (Ctrl+C, Stop) has its code written "seen": the button goes idle, not red.
# `s=` first: an `s` in the environment must not mark every run seen.
# runfacts.js RUN_SCRIPT is the same lines, for a space on another machine (this file isn't there).
f="$HOME/.herdr/cache/run-buttons/${HC_TERMINAL_ID:-unknown}.exit"
mkdir -p "${f%/*}" 2>/dev/null
printf "running %s\n" "$2" > "$f" 2>/dev/null
s=
trap "s=1" INT TERM
"${SHELL:-/bin/sh}" -c "$1"
c=$?
printf "%s %s%s\n" "$c" "$2" "${s:+ seen}" > "$f" 2>/dev/null
exit "$c"
