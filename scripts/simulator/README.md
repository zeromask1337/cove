# Cove simulator windows on macOS

These files update an existing **Cove Spaces** launcher for LG webOS TV 22 Simulator. They leave its worktrees, saved builds, server, profiles, focus helper and Applications shortcuts in place. They do not install the simulator or create a Spaces setup.

## Install

Use Python 3.9 or later, Node 20+, Spaceman in automatic mode and cua-driver with macOS Accessibility and Screen Recording access. The launcher looks for the commands in `~/.local/bin`, the standard Homebrew paths and the macOS system paths. This workflow uses Spaceman 0.3.11's floating window restore frames and title rules.

Check that `~/Library/Application Support/Cove/Spaces` contains the existing `targets.json`, `serve.cjs`, compiled `focus` helper and per-target directories. The targets map names such as `previews` and `player` to a local `root`, `branch` and `workspace`. Check the paths before starting a new build. If the branch or built application is missing, the launcher uses the target's saved snapshot.

From the repository root, with the Mac unlocked and no other launches in progress, run the following in a subshell.

```sh
(
  set -eu
  spaces="$HOME/Library/Application Support/Cove/Spaces"
  backup=$(mktemp -d "$spaces-backup-XXXXXXXX")
  echo "Launcher backup in $backup"
  cp -p "$spaces/launch.py" "$backup/"
  if test -f "$spaces/layout.py"; then cp -p "$spaces/layout.py" "$backup/"; fi
  install -m 600 scripts/simulator/layout.py "$spaces/layout.py"
  install -m 700 scripts/simulator/launch.py "$spaces/launch.py"
  "$HOME/Applications/Cove Simulator.command" both
)
```

To roll back, copy the backed-up files into the Spaces directory. Remove `layout.py` if it was absent before the update.

## What to expect

The command accepts `previews`, `player` or `both`. It reuses running sessions and corrects overlapping or off-display windows. It preserves a valid manual layout. The remote normally sits 20 points to the right of the TV. The launcher can use the left side, shift the TV, reduce the gap or stack the pair on a tall display. If the two fixed-size windows cannot fit, the launcher reports an error.

Spaceman parks windows from inactive workspaces off screen. The launcher reads their restore frames and briefly pins the LG window titles that need correction. Matching windows from other LG sessions may appear briefly. Only the selected processes and window IDs receive moves. Removing the temporary rule lets Spaceman save the corrected positions. The launcher never switches workspaces or pauses Spaceman.

Avoid starting unrelated LG instances during placement. If the launcher was forcibly interrupted, inspect `spaceman rules list` for a leftover simulator route or pin before retrying. The launcher refuses to overwrite existing simulator rules.

## Verify

Run the command twice. Existing PIDs should stay the same and a second run should need no moves. In `spaceman ctl debug`, compare `active_workspaces`, `frontmost` and `focused` before and after. Match the simulator PIDs and window IDs to the entries in `floating`. Use `parked_original_frame` for parked windows and `cua-driver list_windows` bounds for visible ones. Both rectangles should fit in the usable display frame without intersecting.

Run the geometry and launcher tests with `python3 -B -m unittest discover -s scripts/simulator`. They use simulated sessions and leave the desktop alone.
