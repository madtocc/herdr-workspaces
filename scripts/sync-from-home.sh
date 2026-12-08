#!/bin/sh
# Copies the live layout and mods from your Herdr home into this package, so the
# package matches what runs. Leaves out what Herdr writes itself (jsconfig.json,
# gpui-kit.d.ts) and your own workspaces (~/.herdr/workspaces).
#
#   scripts/sync-from-home.sh            # from ~/.config/herdr-app
#   HERDR_APP_HOME=/other/home scripts/sync-from-home.sh
set -eu
src=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
dst=$(cd "$(dirname "$0")/.." && pwd)

# The runner and the Automations screen read `when:`, `model:` and `effort:`, the front matter, and run a `check:`, with the same files.
for shared in when.js knobs.js check.js autofacts.js; do
  cmp -s "$src/mods/ws-switcher/$shared" "$src/mods/ws-automations/$shared" || {
    echo "mods/ws-switcher/$shared and mods/ws-automations/$shared differ: make them the same first" >&2
    exit 1
  }
done

# An account pinned to an automation or a preset: the runner's look before a run and the two screens' Account chips (pinfacts.js).
for m in ws-automations ws-presets; do
  cmp -s "$src/mods/ws-switcher/pinfacts.js" "$src/mods/$m/pinfacts.js" || {
    echo "mods/ws-switcher/pinfacts.js and mods/$m/pinfacts.js differ: make them the same first" >&2
    exit 1
  }
done

# The board runs a repo's setup script with the file the Worktrees tab writes them with.
cmp -s "$src/mods/ws-worktrees/treescripts.js" "$src/mods/ws-board/treescripts.js" || {
  echo "mods/ws-worktrees/treescripts.js and mods/ws-board/treescripts.js differ: make them the same first" >&2
  exit 1
}

# The board's GitHub view and the watcher of taken cards read GitHub by the same rules.
cmp -s "$src/mods/ws-switcher/ghfacts.js" "$src/mods/ws-board/ghfacts.js" || {
  echo "mods/ws-switcher/ghfacts.js and mods/ws-board/ghfacts.js differ: make them the same first" >&2
  exit 1
}

# Slice cards and their parent: the PR watch moves the parent, the board folds the slices.
cmp -s "$src/mods/ws-switcher/parentfacts.js" "$src/mods/ws-board/parentfacts.js" || {
  echo "mods/ws-switcher/parentfacts.js and mods/ws-board/parentfacts.js differ: make them the same first" >&2
  exit 1
}

# A spec card's Slices table: herdr-ws-spec writes it, the PR watch closes its rows, the board draws them (slicetable.js).
cmp -s "$src/mods/ws-switcher/slicetable.js" "$src/mods/ws-board/slicetable.js" || {
  echo "mods/ws-switcher/slicetable.js and mods/ws-board/slicetable.js differ: make them the same first" >&2
  exit 1
}

# Specs counts Build N slices… by the board's own rule, and its gear's Builds cards together row asks the board's rule for
# who builds (buildfacts.js buildSourceFrom): its plan and what that imports are byte copies of ws-board's.
for f in boardplan.js buildfacts.js parentfacts.js idfacts.js startfacts.js slicetable.js; do
  cmp -s "$src/mods/ws-board/$f" "$src/mods/ws-specs/$f" || {
    echo "mods/ws-board/$f and mods/ws-specs/$f differ: make them the same first" >&2
    exit 1
  }
done

# Every maker of cards picks the next id by one rule (the board, Notes' Move to the board, an automation's card).
for mod in ws-notes ws-switcher; do
  cmp -s "$src/mods/ws-board/idfacts.js" "$src/mods/$mod/idfacts.js" || {
    echo "mods/ws-board/idfacts.js and mods/$mod/idfacts.js differ: make them the same first" >&2
    exit 1
  }
done

# The + menu and Settings > Agents hide agents by the same rules.
cmp -s "$src/mods/ws-new-menu/hidefacts.js" "$src/mods/ws-settings/hidefacts.js" || {
  echo "mods/ws-new-menu/hidefacts.js and mods/ws-settings/hidefacts.js differ: make them the same first" >&2
  exit 1
}

# The Presets screen, the Agents list's Hand off dialog, the pull request dialog's Generate picker and Specs' Agent picker offer each agent's models and efforts from the same table.
for mod in ws-presets ws-agents ws-changes ws-specs; do
  cmp -s "$src/mods/ws-switcher/knobs.js" "$src/mods/$mod/knobs.js" || {
    echo "mods/ws-switcher/knobs.js and mods/$mod/knobs.js differ: make them the same first" >&2
    exit 1
  }
done

# Settings (Features, Automations, Files, Vault, Experimental), the Agents list, the switcher's runners, the status bar, Files, the Automations screen and Vault read the package's settings (~/.herdr/settings.jsonc) by the same rules.
for mod in ws-agents ws-switcher ws-status ws-files ws-automations ws-vault; do
  cmp -s "$src/mods/ws-settings/settingsfacts.js" "$src/mods/$mod/settingsfacts.js" || {
    echo "mods/ws-settings/settingsfacts.js and mods/$mod/settingsfacts.js differ: make them the same first" >&2
    exit 1
  }
done

# A theme colour at an alpha (withAlpha): the same file in every mod that tints one.
for mod in ws-pane ws-changes ws-settings ws-vault; do
  cmp -s "$src/mods/ws-agents/alphafacts.js" "$src/mods/$mod/alphafacts.js" || {
    echo "mods/ws-agents/alphafacts.js and mods/$mod/alphafacts.js differ: make them the same first" >&2
    exit 1
  }
done

# Specs' Agent picker keeps its pick in settings.jsonc by the pull request picker's rules.
cmp -s "$src/mods/ws-changes/prdrafter.js" "$src/mods/ws-specs/prdrafter.js" || {
  echo "mods/ws-changes/prdrafter.js and mods/ws-specs/prdrafter.js differ: make them the same first" >&2
  exit 1
}

# Specs starts its own copy of the decision and spec presets when none of that name is installed.
for p in decision spec; do
  cmp -s "$src/mods/ws-specs/$p.md" "$dst/examples/presets/$p.md" || {
    echo "mods/ws-specs/$p.md and examples/presets/$p.md differ: make them the same first" >&2
    exit 1
  }
done

# Every mod that runs commands reaches Windows' tools (Git's sh) the same way.
for f in "$src"/mods/ws-*/posix.js; do
  cmp -s "$src/mods/ws-switcher/posix.js" "$f" || {
    echo "mods/ws-switcher/posix.js and ${f#"$src"/} differ: make them the same first" >&2
    exit 1
  }
done

# The switcher's update check, Settings > Updates' Workspaces group and the footer's Settings dot follow the same rules.
for mod in ws-settings ws-chrome; do
  cmp -s "$src/mods/ws-switcher/updatefacts.js" "$src/mods/$mod/updatefacts.js" || {
    echo "mods/ws-switcher/updatefacts.js and mods/$mod/updatefacts.js differ: make them the same first" >&2
    exit 1
  }
done

# Settings > Automations shows the Automations screen's own icon.
cmp -s "$src/mods/ws-automations/automations.svg" "$src/mods/ws-settings/automations.svg" || {
  echo "mods/ws-automations/automations.svg and mods/ws-settings/automations.svg differ: make them the same first" >&2
  exit 1
}

# Vault's screen and herdr-ws-secret (the switcher's) hold a secret to the same rules.
cmp -s "$src/mods/ws-switcher/vaultfacts.js" "$src/mods/ws-vault/vaultfacts.js" || {
  echo "mods/ws-switcher/vaultfacts.js and mods/ws-vault/vaultfacts.js differ: make them the same first" >&2
  exit 1
}

# The sidebar's Vault row, Settings > Vault and the Vault screen draw the same key.
for mod in ws-settings ws-vault; do
  cmp -s "$src/mods/ws-chrome/vault.svg" "$src/mods/$mod/vault.svg" || {
    echo "mods/ws-chrome/vault.svg and mods/$mod/vault.svg differ: make them the same first" >&2
    exit 1
  }
done

# Secrets' Copy example and Settings > Agents' Copy the shell line draw the same copy icon.
cmp -s "$src/mods/ws-vault/copy.svg" "$src/mods/ws-settings/copy.svg" || {
  echo "mods/ws-vault/copy.svg and mods/ws-settings/copy.svg differ: make them the same first" >&2
  exit 1
}
for icon in eye.svg eye-off.svg; do
  for mod in ws-vault ws-switcher; do
    cmp -s "$src/mods/ws-files/$icon" "$src/mods/$mod/$icon" || {
      echo "mods/ws-files/$icon and mods/$mod/$icon differ: make them the same first" >&2
      exit 1
    }
  done
done

# History's Wipe moves the same files to the Trash as the Agents list's (wipeTargets()) and draws its menu the same size.
cmp -s "$src/mods/ws-agents/menufacts.js" "$src/mods/ws-history/menufacts.js" || {
  echo "mods/ws-agents/menufacts.js and mods/ws-history/menufacts.js differ: make them the same first" >&2
  exit 1
}

# Push & PR (Changes) and Open PR (Worktrees) show by the same rule.
cmp -s "$src/mods/ws-changes/prcreatefacts.js" "$src/mods/ws-worktrees/prcreatefacts.js" || {
  echo "mods/ws-changes/prcreatefacts.js and mods/ws-worktrees/prcreatefacts.js differ: make them the same first" >&2
  exit 1
}

# Changes and Files follow the same terminal, by the same rules.
cmp -s "$src/mods/ws-changes/follow.js" "$src/mods/ws-files/follow.js" || {
  echo "mods/ws-changes/follow.js and mods/ws-files/follow.js differ: make them the same first" >&2
  exit 1
}

# A file floating over what you're doing (Files' one-file editor): the mods that open one and ws-files
# itself keep the same rules (floatfacts.js), and the openers the same opener (floatfile.js). A mod that
# starts opening floating files is added to both lists.
for mod in ws-files ws-settings ws-specs ws-changes; do
  cmp -s "$src/mods/ws-switcher/floatfacts.js" "$src/mods/$mod/floatfacts.js" || {
    echo "mods/ws-switcher/floatfacts.js and mods/$mod/floatfacts.js differ: make them the same first" >&2
    exit 1
  }
done
for mod in ws-settings ws-specs ws-changes; do
  cmp -s "$src/mods/ws-switcher/floatfile.js" "$src/mods/$mod/floatfile.js" || {
    echo "mods/ws-switcher/floatfile.js and mods/$mod/floatfile.js differ: make them the same first" >&2
    exit 1
  }
done

# Changes, Files and Open file share one git status per repo, and its brake.
for mod in ws-files ws-open; do
  cmp -s "$src/mods/ws-changes/gitscan.js" "$src/mods/$mod/gitscan.js" || {
    echo "mods/ws-changes/gitscan.js and mods/$mod/gitscan.js differ: make them the same first" >&2
    exit 1
  }
done

# Open file lists, matches and opens files by Files' rules (the matcher lives in filesfacts.js).
cmp -s "$src/mods/ws-files/filesfacts.js" "$src/mods/ws-open/filesfacts.js" || {
  echo "mods/ws-files/filesfacts.js and mods/ws-open/filesfacts.js differ: make them the same first" >&2
  exit 1
}

# The bell's rules: the switcher keeps its log and count, ws-notifications draws its list, ws-inbox (Needs you)
# sorts its Needs you rows into sections.
for mod in ws-notifications ws-inbox; do
  cmp -s "$src/mods/ws-switcher/notif.js" "$src/mods/$mod/notif.js" || {
    echo "mods/ws-switcher/notif.js and mods/$mod/notif.js differ: make them the same first" >&2
    exit 1
  }
done
# Needs you's sections: herdr-ws-inbox (ws-switcher) and the Needs you screen (ws-inbox) read by the same rules.
cmp -s "$src/mods/ws-switcher/inboxfacts.js" "$src/mods/ws-inbox/inboxfacts.js" || {
  echo "mods/ws-switcher/inboxfacts.js and mods/ws-inbox/inboxfacts.js differ: make them the same first" >&2
  exit 1
}

# Drag and drop: the tab bar's overlay, a pane's header and the Agents list start and judge drags by the same rules.
for mod in ws-pane ws-agents; do
  cmp -s "$src/mods/ws-tabs/dragfacts.js" "$src/mods/$mod/dragfacts.js" || {
    echo "mods/ws-tabs/dragfacts.js and mods/$mod/dragfacts.js differ: make them the same first" >&2
    exit 1
  }
done

# Hide agent tabs: the tab bar and the Agents list tell which tabs are left out by the same rules.
cmp -s "$src/mods/ws-tabs/tabfacts.js" "$src/mods/ws-agents/tabfacts.js" || {
  echo "mods/ws-tabs/tabfacts.js and mods/ws-agents/tabfacts.js differ: make them the same first" >&2
  exit 1
}

# The split picker and a preset started into a split wrap an agent's command the same way.
cmp -s "$src/mods/ws-pane/splitfacts.js" "$src/mods/ws-switcher/splitfacts.js" || {
  echo "mods/ws-pane/splitfacts.js and mods/ws-switcher/splitfacts.js differ: make them the same first" >&2
  exit 1
}

# The split picker offers the agents the + menu shows.
cmp -s "$src/mods/ws-new-menu/hidefacts.js" "$src/mods/ws-pane/hidefacts.js" || {
  echo "mods/ws-new-menu/hidefacts.js and mods/ws-pane/hidefacts.js differ: make them the same first" >&2
  exit 1
}

# An agent pane's header draws the Agents rows' compaction icon.
cmp -s "$src/mods/ws-agents/compacted.svg" "$src/mods/ws-pane/compacted.svg" || {
  echo "mods/ws-agents/compacted.svg and mods/ws-pane/compacted.svg differ: make them the same first" >&2
  exit 1
}

mkdir -p "$dst/layouts"
cp "$src/layouts/workspaces.json" "$dst/layouts/workspaces.json"

for mod in ws-switcher ws-spaces ws-agents ws-board ws-worktrees ws-history ws-notes ws-presets ws-chrome ws-automations ws-tabs ws-pane ws-new-menu ws-toast ws-status ws-settings ws-changes ws-files ws-open ws-notifications ws-vault ws-specs ws-inbox; do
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
