#!/bin/bash
# Allow browser imports only for the Wasm link. Native Blood tests use the system linker.
export DYLD_LIBRARY_PATH="$COVE_LIBRARY_PATH"
exec "$COVE_WASM_LD" --allow-undefined "$@"
