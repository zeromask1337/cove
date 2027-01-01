#!/bin/bash
set -eu
cd "$(dirname "$0")"
exec bash scripts/desktop.sh nano --app "$PWD/app"
