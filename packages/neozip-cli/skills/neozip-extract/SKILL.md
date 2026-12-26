---
name: neozip-extract
description: "Extract, test, and verify ZIP archives with neozip extract: target directory, overwrite policy, entry filters, password, and zip-slip-safe extraction."
metadata:
  version: 1.99.0
  openclaw:
    category: "productivity"
    requires:
      bins:
        - neozip
      skills:
        - neozip-shared
    cliHelp: "neozip extract --help"
---

# Extract archives with `neozip extract`

Prefer `neozip extract` / `neozip unzip`. Deprecated `neounzip` remains for
compatibility and OpenTimestamps sidecar recognition only.

## Quick reference

```bash
neozip extract [options] <archive> [destination]
# alias:
neozip unzip [options] <archive> [destination]
```

Agent-style:

```bash
neozip extract --format json \
  --params '{"exdir":"out","overwrite":true}' \
  --json '{"archive":"in.zip","filePatterns":["docs/*"]}'
```

## Modes (via `--params`)

- `testOnly` — verify integrity without extracting
- `listOnly` — list contents (JSON entries when `--format json`)
- `preVerify` — verify integrity + blockchain before extracting (abort on fail)
- default — extract

## Key `--params` fields

- `exdir` (target dir), `overwrite`, `never`, `junkPaths`
- `include[]`, `exclude[]`, `password`
- `skipBlockchain`, `inMemory`

## Rules

1. Always `--dry-run` first: it returns the exact output path of every entry.
2. Extraction is **zip-slip-safe** — entries that would escape `exdir` are
   refused with a `ZIP_FORMAT_ERROR` (exit 2/3). Do not try to bypass this.
3. For encrypted archives provide `password`, or expect exit `82` (bad password).
4. Prefer a dedicated `exdir` (e.g. a temp dir) over extracting into the CWD.
5. **No OpenTimestamps verify** on `neozip extract`. If `META-INF/*.OTS` is
   present, use deprecated `neounzip` for recognition messaging, or re-stamp
   with Token Service (`neozip -ts`).

## Success output (extract)

```json
{ "ok": true, "command": "neounzip", "action": "extract", "archive": "in.zip",
  "destination": "out", "allFilesValid": true, "failedFiles": [] }
```
