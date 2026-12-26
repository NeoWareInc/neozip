---
name: neozip-create
description: "Create or update ZIP archives with NeoZip: compression levels, AES/PKZIP encryption, include/exclude, and optional blockchain / Token Service tokenization."
metadata:
  version: 1.99.0
  openclaw:
    category: "productivity"
    requires:
      bins:
        - neozip
      skills:
        - neozip-shared
    cliHelp: "neozip --help"
---

# Create archives with `neozip`

Default command in NeoZip CLI 1.95 (optional explicit verb: `neozip create` / `neozip zip`).
For many Office documents or PDFs from one producer, `neozip prune`
(see the `neozip-prune` skill) can store their shared parts once.

## Quick reference

```bash
neozip [options] <archive> <files...>
```

Agent-style (JSON-driven):

```bash
neozip --format json \
  --params '{"level":9,"recurse":true}' \
  --json '{"archive":"out.zip","files":["src/","README.md"],"exclude":["*.log"]}'
```

## Key `--params` fields

- `level` (0-9, 0=store), `compression` ("zstd" | "deflate")
- `encrypt` (bool), `password` (string), `encryptionMethod` ("aes256" | "pkzip")
- `recurse`, `junkPaths`, `include[]`, `exclude[]`
- `blockchain`, `blockchainTokenService`, `network`
- `legacy` (bool) — see the `neozip-legacy` skill

## Rules

1. Run `neozip schema neozip` first if unsure of a field.
2. Always `--dry-run` before creating to confirm the resolved plan.
3. Default compression is zstd (not InfoZip-readable). Use `legacy` for stock
   `unzip` compatibility.
4. Blockchain / Token Service (`blockchain`, `-ts`) require `neozip connect`
   first; on a config error the JSON `error.nextCommand` will be `neozip connect`.
5. **OpenTimestamps create (`-ots`) was removed in 1.95** — use `-ts` / `blockchainTokenService`.
6. Passwords on the command line are visible in the process list — prefer
   interactive prompts for sensitive data when a human is present.

## Success output

```json
{ "ok": true, "command": "neozip", "action": "create", "archive": "out.zip",
  "size": 1234, "fileCount": 2, "legacy": false, "compression": "zstd",
  "encrypted": false, "blockchain": false }
```
