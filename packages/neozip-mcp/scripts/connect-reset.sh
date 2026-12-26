#!/usr/bin/env bash
# Remove NeoZip Connect / legacy MCP profile data so you can run setup again.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec pnpm exec tsx "$ROOT/src/connect-reset.ts" "$@"
