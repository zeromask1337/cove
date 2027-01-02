# Cove simulator windows on macOS

Run any Cove checkout with the same LG webOS TV 22 Simulator launcher. From a checkout, use the following commands.

```sh
launcher="$HOME/Applications/Cove Simulator.command"
"$launcher"                         # Start or reuse this checkout
"$launcher" "$PWD" --restart        # Reload this checkout after a rebuild
"$launcher" "$PWD" --workspace 4 --restart
```

An explicit checkout path takes precedence. Without a path, the launcher tries `COVE_ROOT`, then the current directory. Each resolved checkout path gets a separate session directory and LG profile. Run `npm run build` first if you changed Blood sources.

New sessions go to the last numbered Spaceman workspace on the main display, or the last secondary workspace when a second physical or virtual display is connected. Use `--workspace 1` through `--workspace 10` to choose another. Reuse preserves the session's workspace. Pass `--restart` to change it. Restart verifies the checkout's running simulator and its parent server before asking that server to shut down. The focus helper runs during shutdown and startup.

## Install

Use Python 3.9 or later, Node 20+, Spaceman in automatic mode and cua-driver with macOS Accessibility and Screen Recording access. The launcher looks for the commands in `~/.local/bin`, the standard Homebrew paths and the macOS system paths. This workflow uses Spaceman 0.3.11's floating window restore frames and title rules.

This update assumes an existing Cove Spaces installation with `serve.cjs` and the compiled `focus` helper in `~/Library/Application Support/Cove/Spaces`. It reuses the app icon in `~/Library/Application Support/Cove/Simulator/Cove` when available. The launcher creates the hosted app, logs and profile under `Spaces/sessions` automatically. Keep those local files out of Git.

From the repository root, with the Mac unlocked and no other launches in progress, run the following in a subshell.

```sh
(
  set -eu
  spaces="$HOME/Library/Application Support/Cove/Spaces"
  backup=$(mktemp -d "$spaces-backup-XXXXXXXX")
  echo "Launcher backup in $backup"
  launcher="$HOME/Applications/Cove Simulator.command"
  cp -p "$spaces/launch.py" "$launcher" "$backup/"
  if test -f "$spaces/layout.py"; then cp -p "$spaces/layout.py" "$backup/"; fi
  install -m 600 scripts/simulator/layout.py "$spaces/layout.py"
  install -m 700 scripts/simulator/launch.py "$spaces/launch.py"
  install -m 700 "scripts/simulator/Cove Simulator.command" "$launcher"
  "$launcher" "$PWD"
)
```

To roll back, restore the backed-up command in `~/Applications` and the Python files in the Spaces directory. Remove `layout.py` if it was absent before the update.

## What to expect

On launch and reuse, the launcher corrects overlapping or off-display windows and preserves a valid manual layout. The remote normally sits 20 points to the right of the TV. The launcher can use the left side, shift the TV, reduce the gap or stack the pair on a tall display. If the two fixed-size windows cannot fit, the launcher reports an error.

Spaceman parks windows from inactive workspaces off screen. The launcher reads their restore frames and briefly pins the LG window titles that need correction. Matching windows from other LG sessions may appear briefly. Only the selected processes and window IDs receive moves. Removing the temporary rule lets Spaceman save the corrected positions. The launcher never switches workspaces or pauses Spaceman.

Avoid starting unrelated LG instances during placement. If the launcher was forcibly interrupted, inspect `spaceman rules list` for a leftover simulator route or pin before retrying. The launcher refuses to overwrite existing simulator rules.

## Verify

Run the command twice. Existing PIDs should stay the same and a second run should need no moves. In `spaceman ctl debug`, compare `active_workspaces`, `frontmost` and `focused` before and after. Match the simulator PIDs and window IDs to the entries in `floating`. Use `parked_original_frame` for parked windows and `cua-driver list_windows` bounds for visible ones. Both rectangles should fit in the usable display frame without intersecting.

Run the geometry and launcher tests with `python3 -B -m unittest discover -s scripts/simulator`. They use simulated sessions and leave the desktop alone.
