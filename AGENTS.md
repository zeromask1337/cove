# Cove

## Launching the webOS feature builds on this Mac

Use the Cove launcher for these builds. It keeps each TV and its remote together
without switching the user's active Spaceman workspace. Launching LG Simulator
directly or using a worktree's test script bypasses this placement.

| Build | Command | Workspace |
| --- | --- | --- |
| Media cache and previews (`feat/media-cache-previews`) | `"$HOME/Applications/Cove Simulator.command" previews` | 3 |
| Player redesign (`feat/tv-player-description`) | `"$HOME/Applications/Cove Simulator.command" player` | 4 |
| Both feature builds | `"$HOME/Applications/Cove Simulator.command" both` | 3 and 4 |

Leave the current workspace and focus alone unless the user asks to switch.
The launcher reuses running sessions. To test a rebuild, restart only the
affected simulator and preserve the other session.

These commands target specific worktrees and can fall back to saved builds.
Before reporting test results for local edits, verify the checkout in
`~/Library/Application Support/Cove/Spaces/targets.json` and the launcher's
reported source path. A reused session may still have the previous build.
