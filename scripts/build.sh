#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
blood=${BLOOD_BIN:-"$root/.tools/blood/blood"}
if [[ ! -x "$blood" ]]; then blood=$(command -v blood) || { echo "Run npm run setup first." >&2; exit 1; }; fi
if [[ -z "${BLOOD_WASM_LD:-}" ]] && ! command -v wasm-ld >/dev/null; then
  rustroot=$(rustc --print sysroot)
  host=$(rustc -vV | sed -n 's/^host: //p')
  export BLOOD_WASM_LD="$rustroot/lib/rustlib/$host/bin/gcc-ld/wasm-ld"
  export DYLD_LIBRARY_PATH="$rustroot/lib${DYLD_LIBRARY_PATH:+:$DYLD_LIBRARY_PATH}"
fi
if [[ "${1:-}" != "--lab" ]]; then
  mkdir -p "$root/.tools"
  cd controls
  entry=cove.init
  export COVE_WASM_LD="${BLOOD_WASM_LD:-$(command -v wasm-ld)}"
  export COVE_LIBRARY_PATH="${DYLD_LIBRARY_PATH:-}"
  export BLOOD_WASM_LD="$root/scripts/browser-ld.sh"
  output="$root/.tools/cove.wasm"
else
  cd engine
  entry=scope.orbit
  output="$root/lab/engine.wasm"
fi
"$blood" check
"$blood" test
BLOOD_CPU=-mno-simd128 "$blood" build "$entry" --release --opt z --target wasm32-unknown-unknown --emit cdylib -o "$output"
chmod 644 "$output"
if [[ "$entry" == cove.init ]]; then
  node "$root/scripts/generate-bridge.cjs" "$output"
fi
