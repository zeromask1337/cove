#!/bin/bash
# Keep the legacy browser and Blood private to this project.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .tools
temp=$(mktemp -d .tools/download.XXXXXX)
trap 'rm -rf "$temp"' EXIT
download() {
  curl --connect-timeout 15 --retry 2 -fsSL "$1" -o "$temp/$2"
  printf '%s  %s\n' "$3" "$temp/$2" | shasum -a 256 -c -
}
case "$(uname -s)" in
  Darwin)
    arch -x86_64 /usr/bin/true || { echo "Rosetta is required for this Chromium 87 build." >&2; exit 1; }
    if [[ ! -x .tools/desktop/Electron.app/Contents/MacOS/Electron ]]; then
      download https://github.com/electron/electron/releases/download/v11.5.0/electron-v11.5.0-darwin-x64.zip desktop.zip 32937dca29fc397f0b15dbab720ed3edb88eee24f00f911984b307bf12dc8fd5
      mkdir -p .tools/desktop
      ditto -x -k "$temp/desktop.zip" .tools/desktop
    fi
    if [[ ${1:-} == --desktop-only ]]; then exit 0; fi
    [[ "$(uname -m)" == arm64 ]] || { echo "Blood on macOS requires Apple Silicon." >&2; exit 1; }
    platform=macos-arm64
    checksum=302e8fa1c7cdf15822870f8c4577eb7fd1f4796f06beedba6f545f2ac55007ed
    ;;
  Linux)
    [[ ${1:-} != --desktop-only ]] || { echo "The desktop lab requires macOS." >&2; exit 1; }
    [[ "$(uname -m)" == x86_64 ]] || { echo "Linux setup requires x86_64." >&2; exit 1; }
    platform=linux-x86_64
    checksum=634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab
    ;;
  *) echo "Unsupported platform." >&2; exit 1 ;;
esac
if [[ ! -x .tools/blood/blood ]]; then
  download "https://github.com/anomalyco/blood/releases/download/v0.0.30/blood-0.0.30-$platform.tar.gz" blood.tgz "$checksum"
  mkdir -p .tools/blood
  tar -xzf "$temp/blood.tgz" -C .tools/blood
fi
.tools/blood/blood --version
