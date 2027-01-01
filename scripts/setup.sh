#!/bin/bash
# Keep the legacy browser and Blood private to this project.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)" == Darwin ]] || { echo "This launcher is for macOS." >&2; exit 1; }
arch -x86_64 /usr/bin/true || { echo "Rosetta is required for this Chromium 87 build." >&2; exit 1; }
mkdir -p .tools
temp=$(mktemp -d .tools/download.XXXXXX)
trap 'rm -rf "$temp"' EXIT
download() {
  curl --connect-timeout 15 --retry 2 -fsSL "$1" -o "$temp/$2"
  printf '%s  %s\n' "$3" "$temp/$2" | shasum -a 256 -c -
}
if [[ ! -x .tools/desktop/Electron.app/Contents/MacOS/Electron ]]; then
  download https://github.com/electron/electron/releases/download/v11.5.0/electron-v11.5.0-darwin-x64.zip desktop.zip 32937dca29fc397f0b15dbab720ed3edb88eee24f00f911984b307bf12dc8fd5
  mkdir -p .tools/desktop
  ditto -x -k "$temp/desktop.zip" .tools/desktop
fi
if [[ ${1:-} == --desktop-only ]]; then exit 0; fi
if [[ ! -x .tools/blood/blood ]]; then
  [[ "$(uname -m)" == arm64 ]] || { echo "Blood 0.0.30 requires Apple Silicon." >&2; exit 1; }
  download https://github.com/anomalyco/blood/releases/download/v0.0.30/blood-0.0.30-macos-arm64.tar.gz blood.tgz 302e8fa1c7cdf15822870f8c4577eb7fd1f4796f06beedba6f545f2ac55007ed
  mkdir -p .tools/blood
  tar -xzf "$temp/blood.tgz" -C .tools/blood
fi
.tools/blood/blood --version
