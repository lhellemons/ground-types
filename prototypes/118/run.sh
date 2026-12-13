#!/usr/bin/env bash
# PROTOTYPE #118 — typecheck the candidates and the example against the
# checked-out src/, then run the type and runtime probes.
#   prototypes/118/run.sh
# Nothing in src/ changes; they import the library by relative path.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
cd "$ROOT"
echo "== typescript $(node_modules/.bin/tsc -v)"
node_modules/.bin/tsc -p prototypes/118/tsconfig.json
node_modules/.bin/vitest run --config prototypes/118/vitest.config.ts
