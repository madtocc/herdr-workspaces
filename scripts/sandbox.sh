#!/bin/sh
# A second Herdr for trying the workspaces mods: its own window, core, home and
# demo workspaces under /tmp. Nothing in it touches your real window, your
# terminals or ~/.herdr, and its mods are copies of the live ones
# (~/.config/herdr-app/mods), so a test can change them freely.
#
#   sandbox.sh up        make it and open its window, behind your other windows, on the demo workspaces of
#                        scripts/drive.mjs: Acme and Blog, with real repos, and two stand-in agents
#   sandbox.sh sync      copy the live mods in again (Herdr reloads them)
#   sandbox.sh drive <mod> [step]...   press and type in its window (below)
#   sandbox.sh drive --compare [mod]...   every mod here beside the same in scripts/drive.mjs: the ids and words that differ
#   sandbox.sh app ...   herdr-app, asking the sandbox's window: status, do, shot, check
#   sandbox.sh hc ...    hc, on the sandbox's core
#   sandbox.sh run ...   any command with the sandbox's environment
#   sandbox.sh quit      close its window; its core and background runner keep going
#   sandbox.sh down      end its window, core and terminals, and delete it
#   sandbox.sh long      fill it with long lists: 200 cards in Acme's Todo, 200 in Blog's
#                        Review, and in Acme 200 specs (one group), decisions, documents and
#                        maps, and 200 bell updates (Specs turned on for Acme if it was off).
#                        The bell keeps only its newest 50 updates (it trims its log the next
#                        time it writes it), and Needs you rows come from live agents and runs,
#                        so for those the 200 cards in Blog's Review are the long list
#   sandbox.sh long --undo   take exactly those away again (what the demo had stays)
#
# drive is scripts/drive.mjs's commands on this window, for how a screen really looks: the same steps (press <id>, right,
# double, type <id> <text>, key <name>, wait <ms>, look) and the same lines, from Herdr's own engine.
#   --shot <file.png>    the window's picture after the last step
#   --fresh              the demo as it was first: its window closes and opens again, behind the others. Without it, what
#                        an earlier press changed stays changed. (Its terminals are kept as they are: a tab that was
#                        closed, with cmd-w say, or one that was opened, needs down and up.)
#   --live               your live mods, as `sync` brought them (else: the mods of the checkout this script is in)
#   --props, --workspace, --all, --json    as in scripts/drive.mjs
# It writes only in the sandbox's folder: its driver goes into the sandbox's copies of the mods, until `sync` or `down`.
# A press is a real one there: the sandbox's files, repos and windows change. What would reach you or the world is held
# back and listed: opening links, the clipboard, the Trash, sounds, notices on your desktop, `git push`, gh (answered from the demo's pull requests),
# launchd, curl, wget, ssh, and starting an agent. Secrets keeps its key in a file there, not in your keychain. What fetches from GitHub reads bare repos beside its home.
#
# Agents aren't signed in there (it has another HOME): Claude stops at its
# first-run questions, which is enough to see a run start, show in its tab and
# be told apart from one that's working. gh isn't signed in either: test GitHub
# against a throwaway workspace in the real setup.
# It's in /tmp/herdr-ws-sandbox when a person runs this. An agent gets a folder of its own, named for its terminal and
# checkout (`up` says which), and is refused in another agent's. HERDR_WS_SANDBOX picks another: nine characters at most
# after /tmp/herdr-ws-sandbox-, or its core can't open its sockets.
# Every command first looks that the folder is a sandbox, and those that write there that no link stands on the way
# (scripts/drive/inside.mjs). `down` always works on a sandbox. `up` and `sync` need rsync.
# HERDR_WS_SANDBOX_APP runs another Herdr.app (macOS), such as a copy made to
# try the app icon setting on: it changes the bundle Herdr runs from.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
# Who runs this: an agent (its marks, or no terminal to type in) or a person; and from which terminal and checkout.
agent=
[ -n "${CLAUDECODE:-}${AI_AGENT:-}${CLAUDE_CODE_ENTRYPOINT:-}${CODEX_THREAD_ID:-}${CODEX_SANDBOX:-}${GEMINI_CLI:-}${OPENCODE:-}" ] && agent=1
[ -t 0 ] || [ -t 1 ] || agent=1
me="${HC_TERMINAL_ID:-${TERM_SESSION_ID:-no terminal}} in ${here%/scripts}"
# An agent's own sandbox is named for its terminal and checkout, so two never meet in one; a person has the plain one.
if [ -n "${HERDR_WS_SANDBOX:-}" ]; then root=$HERDR_WS_SANDBOX
elif [ -n "$agent" ]; then root=/tmp/herdr-ws-sandbox-$(printf %s "$me" | cksum | awk '{ printf "%x", $1 }')
else root=/tmp/herdr-ws-sandbox; fi
while [ "$root" != "${root%/}" ]; do root=${root%/}; done # "x/" would look through a link
live=${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app
bin=$(command -v herdr-app) || { echo "sandbox: herdr-app isn't on PATH" >&2; exit 1; }
path=$PATH

export HOME="$root/home"
export HC_SESSION=ws-sandbox HERDR_APP_HOME="$HOME/.config/herdr-app" HERDR_APP_NO_SOUND=1
export PATH="$HERDR_APP_HOME/mods/ws-switcher/bin:$path"
# Started by an agent, its window would hand the agent's marks on to every program its mods run.
export HERDR_VAULT_KEY=file # Secrets keeps its key in a file of the sandbox's, not in your keychain
unset XDG_CONFIG_HOME XDG_STATE_HOME HC_SOCKET HERDR_ENV CLAUDECODE AI_AGENT CLAUDE_CODE_ENTRYPOINT

running() { herdr-app status >/dev/null 2>&1; }

# Whose sandbox this is, written down by the first `up` (the shell makes the file only when there's none). Another agent
# that names the same folder is refused, before it changes, drives or deletes what the first one is trying.
owned() {
  who=$(cat "$root/owner" 2>/dev/null) || return 0
  [ -z "$agent" ] || [ "$who" = "$me" ] && return 0
  echo "sandbox: $root is another agent's ($who). Leave HERDR_WS_SANDBOX unset for one of your own." >&2
  exit 1
}
own() { mkdir -p "$root"; (set -C; printf '%s\n' "$me" >"$root/owner") 2>/dev/null || true; owned; }

start() {
  real=$(readlink "$bin" 2>/dev/null || echo "$bin"); app=${HERDR_WS_SANDBOX_APP:-${real%/Contents/MacOS/*}}
  if [ "$(uname)" = Darwin ] && [ -d "$app" ] && [ "$app" != "$real" ]; then
    # -g: it doesn't come to the front. -n: beside the Herdr that's already open.
    open -g -n -a "$app" --env "HOME=$HOME" --env "HC_SESSION=$HC_SESSION" --env "HERDR_APP_HOME=$HERDR_APP_HOME" --env HERDR_APP_NO_SOUND=1 --env HERDR_VAULT_KEY=file --env "PATH=$PATH"
  else
    nohup herdr-app >"$root/window.log" 2>&1 &
  fi
  i=0; until running; do i=$((i + 1)); [ "$i" -gt 120 ] && { echo "sandbox: its window didn't come up" >&2; exit 1; }; sleep 0.25; done
}

# The demo as it was before anything was pressed. Its window closes and opens again: what Herdr and the mods remember (a
# merge, the bell, what was read) is in the window's own state, which goes too. The core and its terminals stay.
fresh() {
  [ -e "$root/long.made" ] && { echo "sandbox: it holds the long lists (sandbox.sh long --undo first)" >&2; exit 1; }
  herdr-app do app.quit >/dev/null 2>&1 || true
  i=0; while running; do i=$((i + 1)); [ "$i" -gt 60 ] && { echo "sandbox: its window didn't close" >&2; exit 1; }; sleep 0.25; done
  node "$here/drive/sandbox.mjs" "$root" again
  demo
  start
}

sync() {
  if ! command -v rsync >/dev/null; then for f in mods layouts themes icons; do
    [ ! -d "$live/$f" ] || { echo "sandbox: it copies your mods with rsync, which isn't on this computer: install rsync first" >&2; exit 1; }
  done; fi
  mkdir -p "$HERDR_APP_HOME"
  # What decides how Herdr looks and behaves: not the window's own state (your spaces and tabs). A link of yours that
  # leads elsewhere comes as what it leads to, or a drive would write in your own file through it.
  for f in mods layouts themes icons keys.json settings.json programs.json installed.json seen.json; do
    [ -e "$live/$f" ] || continue
    if [ -d "$live/$f" ]; then mkdir -p "$HERDR_APP_HOME/$f" 
      rsync -a --copy-unsafe-links --delete "$live/$f/" "$HERDR_APP_HOME/$f/" || [ $? -eq 23 ] # 23: a link of yours that leads nowhere stays out
    else cp "$live/$f" "$HERDR_APP_HOME/$f"; fi
  done
  rm -rf "$root/drive/live" # what `drive --live` kept of the mods this replaces
}

demo() {
  mkdir -p "$HOME/.herdr/automations" "$HOME/.herdr/notify"
  # Its toasts stay in its window: the demo has an agent that waits, and that would be a notice on your desktop.
  [ -e "$HOME/.herdr/notify/switch" ] || echo off >"$HOME/.herdr/notify/switch"
  # The layout your window uses, and no first-run welcome.
  if [ ! -e "$HERDR_APP_HOME/shared.json" ]; then
    layout=$(grep -o '"layout": *"[^"]*"' "$live/shared.json" 2>/dev/null | head -1)
    printf '{%s"frame.welcomed":"finished","workspaces.active":"acme"}\n' "${layout:+$layout,}" >"$HERDR_APP_HOME/shared.json"
  fi
  # Acme and Blog, with what scripts/drive.mjs shows in them: cards in every column, a spec that waits, repos with worktrees.
  node "$here/drive/sandbox.mjs" "$root" demo
}

# What `long` made, one path a line (files, then the folders it made), so --undo takes exactly those away; and
# "#settings" or "#bell" when it made ~/.herdr/settings.jsonc or the bell's log, which --undo then takes care of.
made="$root/long.made"
# The line `long` puts in Acme's workspace.jsonc to turn Specs on there; --undo takes that line out.
mark='// sandbox.sh long'

long() {
  [ -e "$made" ] && { echo "sandbox: it's filled already (sandbox.sh long --undo first)" >&2; exit 1; }
  [ -d "$HOME/.herdr/workspaces/acme" ] && [ -d "$HOME/.herdr/workspaces/blog" ] || { echo "sandbox: no demo workspaces (sandbox.sh up first)" >&2; exit 1; }
  : >"$made"
  acme="$HOME/.herdr/workspaces/acme" blog="$HOME/.herdr/workspaces/blog"
  # dir <path>: made if it isn't there yet, and noted so --undo takes it away when it's empty again.
  real() { [ ! -L "$1" ] || { echo "sandbox: $1 is a link: take it away first" >&2; exit 1; }; }
  dir() { real "$1"; [ -d "$1" ] || { mkdir -p "$1" && echo "$1/" >>"$made"; }; }
  # put <path>: stdin into a new file, noted (never over one that's there).
  put() { real "$1"; [ -e "$1" ] && { cat >/dev/null; return 0; }; cat >"$1" && echo "$1" >>"$made"; }
  dir "$acme/tasks"; dir "$blog/tasks"; dir "$acme/specs"; dir "$acme/decisions"; dir "$acme/docs"; dir "$acme/maps"
  i=1
  while [ "$i" -le 200 ]; do
    n=$(printf '%03d' "$i")
    printf -- '---\nid: long-%s\ntitle: "Long list card %s"\nstatus: todo\npriority: medium\ncreated: 2026-12-20\n---\nA card sandbox.sh long made.\n' "$n" "$n" | put "$acme/tasks/long-$n.md"
    printf -- '---\nid: long-%s\ntitle: "Long list card %s in review"\nstatus: review\ncreated: 2026-12-20\n---\nA card sandbox.sh long made.\n' "$n" "$n" | put "$blog/tasks/long-$n.md"
    dir "$acme/specs/long-sample-$n"
    printf -- '---\ntitle: "Long list spec %s"\nstatus: accepted\nproposed_by: sandbox\naccepted_by: you\naccepted_at: 2026-12-20\ndecisions: []\ndocuments: []\n---\n\n# Long list spec %s\n\n## Problem\n\nA spec sandbox.sh long made.\n' "$n" "$n" | put "$acme/specs/long-sample-$n/spec.md"
    printf -- '---\nid: ADR-%s\ntitle: Long list decision %s\nstatus: accepted\naccepted_by: you\naccepted_at: 2026-12-20\nproposed_by: sandbox\nproposed_at: 2026-12-20T00:00:00Z\ncovers: []\n---\n\n# Long list decision %s\n\nA decision sandbox.sh long made.\n' "$((i + 1000))" "$n" "$n" | put "$acme/decisions/ADR-$((i + 1000))-long-sample-$n.md"
    printf '# Long list document %s\n\nA document sandbox.sh long made.\n' "$n" | put "$acme/docs/long-sample-$n.md"
    printf '{"schema_version":1,"diagram_type":"architecture","meta":{"title":"Long list map %s"},"components":[{"id":"api","type":"service","label":"API"}]}\n' "$n" | put "$acme/maps/long-sample-$n.architecture.json"
    i=$((i + 1))
  done
  # Specs: on for Acme (a decisions block) and in Settings > Experimental, unless it was already.
  ws="$acme/workspace.jsonc"
  if ! grep -q '"decisions"' "$ws"; then
    awk -v line="  \"decisions\": {}, $mark" '{ a[NR] = $0 } END { for (i = 1; i <= NR; i++) { if (i == NR && a[i] ~ /^}/) print line; print a[i] } }' "$ws" >"$ws.tmp" && mv "$ws.tmp" "$ws"
  fi
  # Settings > Experimental's Specs: a settings.jsonc of its own when there's none; one that's there is left alone.
  set_file="$HOME/.herdr/settings.jsonc"
  if [ ! -e "$set_file" ]; then
    printf '{ "experimental": { "specs": true } }\n' >"$set_file" && echo "#settings" >>"$made"
  elif ! grep -Eq '"specs"[[:space:]]*:[[:space:]]*true' "$set_file"; then
    echo "sandbox: Specs wasn't turned on in Settings ($set_file is there already): turn it on in Settings > Experimental"
  fi
  # The bell: 200 updates in its log (ids long-sample-…), the last 100 read. Herdr trims its log to the newest 50
  # (notif.js MAX_EVENTS) the next time it writes it.
  [ -e "$HOME/.herdr/notifications.json" ] || echo "#bell" >>"$made"
  node -e '
    const fs = require("fs"), f = process.argv[1], now = Date.now();
    let s = {}; try { s = JSON.parse(fs.readFileSync(f, "utf8")); } catch {}
    s.events = Array.isArray(s.events) ? s.events : []; s.read = s.read && typeof s.read === "object" ? s.read : {};
    for (let i = 1; i <= 200; i++) {
      const id = `long-sample-${i}`;
      s.events.push({ id, dedupeKey: id, at: now - i * 60e3, seenAt: now, kind: "system", tone: "done", title: `Long list update ${i}`, detail: "A bell item sandbox.sh long made." });
      if (i > 100) s.read[id] = now;
    }
    fs.mkdirSync(require("path").dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify(s));' "$HOME/.herdr/notifications.json"
  echo "sandbox: filled (Acme: 200 cards in Todo, 200 specs, decisions, documents and maps; Blog: 200 cards in Review; the bell: 200 updates)"
}

unlong() {
  [ -e "$made" ] || { echo "sandbox: nothing to undo (no $made)"; return 0; }
  # Files first, then the folders `long` made, deepest first, only once they're empty.
  grep -v '/$' "$made" | grep -v '^#' | while IFS= read -r f; do rm -f "$f"; done
  grep '/$' "$made" | sort -r | while IFS= read -r d; do rmdir "$d" 2>/dev/null || true; done
  ws="$HOME/.herdr/workspaces/acme/workspace.jsonc"
  [ -e "$ws" ] && grep -vF "$mark" "$ws" >"$ws.tmp" && mv "$ws.tmp" "$ws"
  # The bell's log: its long-sample entries out; the file itself gone when `long` made it and nothing else is in it.
  f="$HOME/.herdr/notifications.json"
  [ -e "$f" ] && node -e '
    const fs = require("fs"), f = process.argv[1], made = process.argv[2] === "1";
    let s; try { s = JSON.parse(fs.readFileSync(f, "utf8")); } catch { process.exit(0); }
    const ours = (k) => /^long-sample-\d+$/.test(k);
    if (Array.isArray(s.events)) s.events = s.events.filter((e) => !ours(String(e?.id ?? "")));
    for (const m of ["read", "dismissed"]) if (s[m] && typeof s[m] === "object") for (const k of Object.keys(s[m])) if (ours(k)) delete s[m][k];
    const empty = Object.entries(s).every(([, v]) => v == null || (Array.isArray(v) ? !v.length : typeof v === "object" ? !Object.keys(v).length : false));
    if (made && empty) fs.unlinkSync(f); else fs.writeFileSync(f, JSON.stringify(s));' "$f" "$(grep -qx '#bell' "$made" && echo 1)"
  # settings.jsonc, when `long` made it: gone if it still says only what `long` wrote, else only its Specs line taken
  # out (or, when it isn't plain JSON any more, left with a note).
  f="$HOME/.herdr/settings.jsonc"
  if grep -qx '#settings' "$made" && [ -e "$f" ]; then
    if [ "$(cat "$f")" = '{ "experimental": { "specs": true } }' ]; then rm -f "$f"
    else node -e '
      const fs = require("fs"), f = process.argv[1];
      let s; try { s = JSON.parse(fs.readFileSync(f, "utf8")); } catch { console.log(`sandbox: left ${f} (it changed): take "experimental": { "specs": true } out by hand`); process.exit(0); }
      if (s.experimental && typeof s.experimental === "object") { delete s.experimental.specs; if (!Object.keys(s.experimental).length) delete s.experimental; }
      fs.writeFileSync(f, JSON.stringify(s, null, 2) + "\n");' "$f"
    fi
  fi
  rm -f "$made"
  echo "sandbox: the long lists are gone"
}

# First of all: that the folder is a sandbox's, and that no link stands on the way to what a command writes or talks to.
check() { node "$here/drive/inside.mjs" "$root" "$@" || exit 1; }
case ${1:-} in
  up | sync | drive | long) check writes ;;
  app | quit) check owner home/.config/herdr-app ;;
  hc) check owner home/.local/state/herdr-core ;;
  run) check owner ;;
  down) check ;;
esac
# Whether a folder in it is there, with no link on the way.
straight() { [ "$(cd "$root/$1" 2>/dev/null && pwd -P)" = "$(cd "$root" && pwd -P)/$1" ]; }

case ${1:-} in
  long) owned; if [ "${2:-}" = "--undo" ]; then unlong; else long; fi ;;
  up)
    own; sync; demo
    if running; then echo "sandbox: its window is open already"; exit 0; fi
    start
    node "$here/drive/sandbox.mjs" "$root" spaces || echo "sandbox: its demo has no spaces or agents" >&2
    echo "sandbox: up in $root (workspaces Acme and Blog)"
    ;;
  sync) owned; sync ;;
  drive)
    shift
    running || { echo "sandbox: it isn't up, so there's no window to drive (sandbox.sh up first)" >&2; exit 1; }
    owned
    # A picture's path counts from where you are. --compare always starts from the demo as it was.
    for a; do case $a in --fresh | --compare) fresh; break ;; esac; done
    exec node "$here/drive/sandbox.mjs" "$root" drive "$@"
    ;;
  app) shift; own; exec herdr-app "$@" ;;
  hc) shift; own; exec hc "$@" ;;
  run) shift; own; exec "$@" ;;
  quit) owned; running && herdr-app do app.quit >/dev/null 2>&1 || true ;;
  down)
    [ -e "$root" ] || exit 0
    owned
    # Its window, runner and core, each only where they're really in here: through a link it would be another's.
    if straight home/.config/herdr-app; then if running; then herdr-app do app.quit >/dev/null 2>&1 || true; fi
    elif [ -L "$HOME/.config" ] || [ -L "$HERDR_APP_HOME" ]; then echo "sandbox: its window can't be told to close (its app folder is a link now): close it yourself if it's open" >&2; fi
    if straight home/.herdr/runner && [ -e "$HOME/.herdr/runner/switch" ] && [ ! -L "$HOME/.herdr/runner/switch" ]; then echo off >"$HOME/.herdr/runner/switch"; fi
    if straight home/.local/state/herdr-core; then hc server stop >/dev/null 2>&1 || true; fi
    # (rm takes a link away, not what it leads to)
    case $root in /tmp/*|/private/tmp/*|/var/tmp/*) rm -rf "$root" ;; *) echo "sandbox: left $root in place (not under /tmp)" ;; esac
    ;;
  *) sed -n '2,/^set -eu/p' "$0" | grep '^#' | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
