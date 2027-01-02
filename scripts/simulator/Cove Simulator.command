#!/bin/zsh
set -eu
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
unset ELECTRON_RUN_AS_NODE NODE_OPTIONS
exec "$HOME/Library/Application Support/Cove/Spaces/launch.py" "$@"
