#!/bin/sh
# Copies the live layout and mods from your Herdr home into this package, so the
# package matches what runs. Leaves out what Herdr writes itself (jsconfig.json,
# gpui-kit.d.ts) and your own workspaces (~/.herdr/workspaces).
#
#   scripts/sync-from-home.sh            # from ~/.config/herdr-app
#   HERDR_APP_HOME=/other/home scripts/sync-from-home.sh
#   scripts/sync-from-home.sh --force    # even in a git worktree
#
# In a feature's worktree it refuses: your home carries every feature that's live, merged or not. There, copy
# only your feature's files.
set -eu
src=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
dst=$(cd "$(dirname "$0")/.." && pwd)
gitdir() { (cd "$dst" && d=$(git rev-parse "$1" 2>/dev/null) && cd "$d" && pwd -P) || true; }
if [ "${1:-}" != --force ] && [ -n "$(gitdir --git-dir)" ] && [ "$(gitdir --git-dir)" != "$(gitdir --git-common-dir)" ]; then
  echo "refusing to sync live home into a feature worktree; copy only your feature's files (pass --force to override)" >&2
  exit 1
fi

# Byte copies between mods (scripts/copies.txt, which scripts/check.sh also reads): the same in your home
# before anything is copied, so a copy changed in one mod and not the others doesn't reach the package.
# An `= mods/… <repo-path>` line compares mods/… in your home with <repo-path> here.
set -f
while read -r file from rest; do
  case $file in ''|'#'*) continue ;; esac
  if [ "$file" = = ]; then
    case $from in mods/*) ;; *) continue ;; esac # two files of this repo's own: scripts/check.sh compares them
    set -- $rest
    cmp -s "$src/$from" "$dst/$1" || { echo "$from (in $src) and $1 differ: make them the same first" >&2; exit 1; }
    continue
  fi
  if [ "$rest" = '*' ]; then
    set +f; set -- "$src"/mods/ws-*/"$file"; set -f
  else
    set --; for m in $rest; do set -- "$@" "$src/mods/$m/$file"; done
  fi
  for f in "$@"; do
    [ -e "$f" ] || [ "$rest" != '*' ] || continue
    cmp -s "$src/mods/$from/$file" "$f" || { echo "mods/$from/$file and ${f#"$src"/} differ: make them the same first" >&2; exit 1; }
  done
done < "$dst/scripts/copies.txt"
set +f

mkdir -p "$dst/layouts"
# The layout as it ships (scripts/layout-from-home.mjs): the bottom terminal panel hidden on its placeholder
# (never a live terminal address), and your own clicks (sizes, what's shown) that its layout.set wrote into
# the file left out, in the package's key order. Needs Node, as scripts/check.sh does.
node "$dst/scripts/layout-from-home.mjs" "$src/layouts/workspaces.json" "$dst/layouts/workspaces.json" >"$dst/layouts/workspaces.json.new" ||
  { rm -f "$dst/layouts/workspaces.json.new"; echo "layouts/workspaces.json wasn't synced" >&2; exit 1; }
mv "$dst/layouts/workspaces.json.new" "$dst/layouts/workspaces.json"

for mod in ws-switcher ws-spaces ws-agents ws-board ws-worktrees ws-history ws-notes ws-presets ws-chrome ws-automations ws-tabs ws-pane ws-new-menu ws-toast ws-status ws-settings ws-changes ws-files ws-open ws-notifications ws-vault ws-specs ws-inbox ws-always ws-empty-space ws-terminal; do
  rm -rf "$dst/mods/$mod"
  mkdir -p "$dst/mods/$mod"
  (cd "$src/mods/$mod" && find . -type f ! -name jsconfig.json ! -name gpui-kit.d.ts ! -name '.*' ! -name '*.error') |
    while read -r f; do
      mkdir -p "$dst/mods/$mod/$(dirname "$f")"
      cp -p "$src/mods/$mod/$f" "$dst/mods/$mod/$f"
    done
done
# Your copy says which version it is, so CHANGELOG.md can tell you what's new since.
cp "$dst/VERSION" "$dst/mods/ws-switcher/VERSION"
echo "synced from $src"
