#!/usr/bin/env bash
# Installed MCP (stdio). Run `neozip-connect` once before Cursor connects if account gate is active.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec pnpm exec tsx "$ROOT/src/index.ts" "$@"
