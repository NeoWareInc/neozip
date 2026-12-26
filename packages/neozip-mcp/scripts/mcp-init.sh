#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec pnpm exec tsx "$ROOT/src/init-app.ts" "$@"
