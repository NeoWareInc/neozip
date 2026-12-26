---
name: neozip-prune
description: "Build NeoZip archives that store parts shared across Office documents, PDFs, and ZIP containers once with neozip prune, and restore every original byte-for-byte (neozip-prune 1.0 solid pack)."
metadata:
  version: 1.99.0
  openclaw:
    category: "productivity"
    requires:
      bins:
        - neozip
      skills:
        - neozip-shared
    cliHelp: "neozip prune --help"
---

# Shared-part archives with `neozip prune`

Office documents (`.docx`, `.xlsx`, `.pptx`, ODF), EPUB, JAR/APK/XPI/CRX, and
PDFs share internal parts. `neozip prune` stores each shared part once and
rebuilds every file byte-for-byte, checked against its size and CRC-32. Default
create uses manifest v3 / `matchMode` `0x04` (UNPACKED_SOLID: zlib-exact /
preflate solid pack in `META-INF/PRUNE/FLATE.NZFP`). Pass `--no-unpack` for
PART_CRC32-only (manifest v1). Encrypted PDFs are stored whole. A file SHA-256
is stored only with `--sha256` or `--merkle`.

## When to use it

- Many documents from the same template or producer (reports, filings, laws).
- Not for arbitrary files: files that share nothing are stored as plain zstd
  entries and gain nothing. Run `analyze` first.

## Quick reference

```bash
neozip prune analyze <files...>                  # dry run: shared parts by type
neozip prune create <out.nzip> <files...>       # [--pdf|--no-pdf] [--unpack|--no-unpack] [--threads N] …
neozip prune verify <in.nzip>                   # rebuild and check, write nothing
neozip prune extract <in.nzip> -d <dir>         # rebuild, check, write
neozip prune info <in.nzip>                     # Pruned Data Table, per-entry stats
```

Agent-style (JSON-driven):

```bash
neozip prune analyze --format json reports/
neozip prune create --format json --dry-run \
  --json '{"archive":"reports.nzip","files":["reports/"]}'
neozip prune create --format json --params '{"compression":"deflate","level":9}' \
  --json '{"archive":"reports.nzip","files":["reports/"]}'
neozip prune verify --format json reports.nzip
neozip prune extract --format json --params '{"exdir":"out"}' reports.nzip
```

## Key fields

- `--params`: `compression` (`zstd` default, or `deflate` for plain leftovers /
  skeletons / manifest), `level` (zstd default 7 / 1-22; deflate default 6 /
  0-9), `pdf` (default true), `unpack` (default true), `threads`, `maxMemberMb`,
  `maxInflatedMb`, `sha256`, `merkle`, `verify` (default true), `exdir` (extract
  output, default `.`), `dryRun`, `quiet`, `blockchainTokenService` (`-ts`) or
  `blockchain` (`-b`; also `blockchainDefault` = `-bd`, `blockchainMint` = `-bm`)
  on create, one of the two, needs `neozip connect` (`timestamp` / `tokenize` are
  aliases), `network`, `nonInteractive`, `online` (verify: ask the server to
  confirm a proof)
- `--json`: `archive` (output for create, input otherwise), `files[]`
  (directories are recursive), `filePatterns[]` (extract/verify: entry names)

## Proofs

`create -ts` or `create -b` (same flags as `neozip`) writes `META-INF/TS-SUBMIT.NZIP`
or `META-INF/TOKEN.NZIP` in place after the archive is written. A bad `network` or a
missing `neozip connect` setup exits 10 before anything is written. JSON mode never
prompts: an existing token you own is reused, otherwise a new one is minted (`-bm`
forces a mint). Later, `neozip
upgrade <archive>` confirms a pending timestamp and `neozip mint <archive>`
tokenizes a confirmed one; both write a new file. `verify` returns a `proof`
object (`status`, `merkle`) and exits 2 when the proof does not match.

## Rules

1. Run `neozip schema prune` if unsure of a field.
2. Run `analyze` or `create --dry-run` first and check `prunableBytes`.
3. Extract with `neozip extract` (or `neozip prune extract`). NeoZip rebuilds
   method `0xD0` entries; stock `unzip` refuses `0xD0` / `0xD1`. Method `0xD1`
   shared parts are never written as user files.
4. Branch on exit codes: `0` success, `1` prune error, `2` integrity failure,
   `10` parameter error, `18` archive not found.
5. On exit `2`, the JSON result lists every entry with `ok` and `error`; report
   the failing names. Do not retry: the archive itself is damaged.
6. Directory inputs are named relative to the directory's parent (`reports/a.docx`);
   single files keep their base name.

## Success output

```json
{ "ok": true, "command": "prune", "action": "create", "archive": "reports.nzip",
  "verified": true, "archiveSize": 231693, "inputBytes": 373666,
  "prunedItems": 16, "prunedItemBytes": 34099, "skeletonBytes": 192182,
  "plainBytes": 0, "manifest": { "...": "Pruned Data Table and entries" } }
```

Integrity failure (exit 2):

```json
{ "ok": false, "command": "prune", "action": "verify", "entries": [
  { "name": "a.docx", "ok": false, "error": "…" } ],
  "error": { "code": "INTEGRITY_FAILED", "exitCode": 2, "message": "…" } }
```
