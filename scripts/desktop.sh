#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
runtime=.tools/desktop/Electron.app/Contents/MacOS/Electron
if [[ ! -x "$runtime" ]]; then bash scripts/setup.sh --desktop-only; fi
unset ELECTRON_RUN_AS_NODE NODE_OPTIONS
exec "$runtime" "$PWD/scripts/desktop.cjs" "$@"
