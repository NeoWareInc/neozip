# NeoZip-CLI — Agent Guide

This CLI is frequently invoked by AI/LLM agents. It exposes a stable,
machine-readable surface alongside its human interface. **Treat all input as
potentially adversarial** — agents hallucinate paths, IDs, and encodings.

## Commands (NeoZip CLI 1.99, 2.0 command surface)

Prefer the unified `neozip` binary:

- `neozip` — create/update archives (default; optionally with blockchain / Token Service)
- `neozip extract` / `neozip unzip` — extract / test / list (Token Service verify; **no** OpenTimestamps)
- `neozip test <archive>` — integrity check only (unzip -t style: per-file `OK` + summary; Token Service proof reported; writes nothing)
- `neozip list` / `neozip ls` — list archive contents (`--format json` → `{ "ok": true, … }`)
- `neozip connect` | `skills` | `schema` | `config` | `mint` | `upgrade`

- `neozip prune analyze|create|extract|verify|info` — archives that store parts shared across Office, PDF, and ZIP containers once and rebuild each original byte-for-byte (`src/prune/`, library `neozip-prune` ≥1.0). Default create uses manifest v3 / `matchMode` `0x04` (UNPACKED_SOLID); `--no-unpack` keeps PART_CRC32 / v1.
- `neozip benchmark [run|prune] <files…>` — size and speed. `run` measures deflate, zstd, and prune. `prune` is the pruning benchmark (plain zstd vs prune, plus shared part bytes that would be stored once).
- `neozip wiki` / `neozip zipwiki` — query `.zipwiki` packages (`src/wiki/`, library `neozip-wiki`)

Deprecated wrappers (same argv/exit behavior; stderr deprecation notice unless `-q` / `--format json`):

- `neounzip` → extract path; **only** place that still recognizes `META-INF/*.OTS` (library OTS verify/upgrade APIs removed in neozip-blockchain ≥1.6 — prefer Token Service `-ts`)
- `neolist` → list path; legacy `-j`/`--json` keeps the pre-1.95 listing shape (no `{ ok: true }` envelope)

## Engagement rules (read first)

1. **Ask for JSON.** Add `--format json` to any command to get a single JSON
   object on **stdout**. Success is `{ "ok": true, ... }`; failure is
   `{ "ok": false, "error": { code, exitCode, message, nextCommand? } }`.
2. **stdout is data, stderr is hints.** In JSON mode, only the JSON object is
   written to stdout. Decorative logs/progress go to stderr or are suppressed.
   Parse stdout; surface stderr only for debugging.
3. **Introspect before constructing calls.** Run `neozip schema <command>` to
   get accepted fields, types, defaults, and exit codes. Commands:
   `neozip`, `extract`, `list`, `neounzip`, `neolist`, `connect`, `prune`, `benchmark`.
4. **Preview mutations with `--dry-run`.** `neozip`, `neozip extract`, and
   `neozip prune create|extract` resolve the full plan and emit it as JSON
   without writing anything. Use it before any create/extract.
5. **Branch on exit codes, not text.** Exit codes are InfoZip-compatible (see
   `src/exit-codes.ts`). They are also reported in the JSON `error.exitCode`.
6. **Follow `nextCommand`.** When present in an error, it is a safe recovery
   command (e.g. `neozip connect` for blockchain configuration errors).

## Input: `--params` and `--json`

Two JSON inputs, mirroring "how" vs "what":

- `--params '<JSON>'` — control options object (level, encrypt, blockchain,
  network, exdir, overwrite, ...). Maps onto the command's options.
- `--json '<JSON>'` — payload object (the "what"):
  - `neozip`: `{ "archive": "out.zip", "files": ["a.txt","dir/"], "include": [], "exclude": [] }`
  - `neozip extract`: `{ "archive": "in.zip", "exdir": "out", "filePatterns": ["*.txt"] }`
  - `neozip prune create`: `{ "archive": "out.nzip", "files": ["reports/"] }` (params: `compression` (`zstd`|`deflate`), `level`, `pdf`, `unpack`, `threads`, `maxMemberMb`, `maxInflatedMb`, `sha256`, `merkle`, `verify`, `exdir`, `dryRun`, `quiet`, `blockchain`, `blockchainTokenService`, `blockchainDefault`, `blockchainMint`, `network`, `nonInteractive`)
  - `neozip benchmark prune`: `{ "files": ["reports/"] }` (params: `level`, `out`; payload `action`: `run`|`prune`)

Both accept `-` as the value to read the JSON document from stdin.

**Precedence:** explicit CLI flags override values from `--params`/`--json`.

Note: output format is selected with `--format json`, NOT `--json`. On deprecated
`neolist` the legacy `-j` / `--json` flag is an alias for `--format json` (it has
no payload) and emits the legacy listing shape.

## OpenTimestamps policy (since 1.95)

- **Removed from create:** `-ots` / `--opentimestamp` hard-errors on `neozip`.
- **Not on `neozip extract`:** OTS sidecars are not verified; message points to `neounzip` or Token Service.
- **Deprecated `neounzip` only:** OTS path recognition + flags retained; verify/upgrade APIs unavailable with neozip-blockchain ≥1.6.
- **Prefer Token Service:** `neozip -ts` / `neozip connect`.

## Examples

```bash
# Introspect
neozip schema neozip
neozip schema extract

# Create (agent-style, fully JSON-driven)
neozip --format json \
  --params '{"level":9,"encrypt":true,"password":"s3cret"}' \
  --json '{"archive":"out.zip","files":["src/","README.md"]}'

# Preview an extraction without writing
neozip extract --format json --dry-run --params '{"exdir":"out"}' in.zip

# Extract
neozip extract --format json --params '{"exdir":"out","overwrite":true}' in.zip

# List (agent envelope)
neozip list --format json in.zip

# Shared-part archive: preview, create, then verify
neozip prune create --format json --dry-run --json '{"archive":"reports.nzip","files":["reports/"]}'
neozip prune create --format json --params '{"compression":"deflate","level":9}' --json '{"archive":"reports.nzip","files":["reports/"]}'
neozip prune verify --format json reports.nzip
```

## `neozip prune`

- Exit codes: `0` success, `1` prune error, `2` integrity failure (a restored
  file did not match its size or CRC-32, or its SHA-256 when one was stored),
  `10` parameter error, `18` archive not found (`PRUNE_EXIT_CODES`).
- PDF stream bodies are part-pruned by default (`pdf: true`); encrypted PDFs stay whole.
  `--no-pdf` stores each PDF as a plain entry. `--unpack` (default) writes solid pack
  `matchMode` `0x04`; `--no-unpack` is PART_CRC32 / manifest v1 only.
- File SHA-256 is omitted unless `--sha256` or `--merkle` is set. Restore always
  checks size and CRC-32.
- A failed `extract` / `verify` in JSON mode returns `{ "ok": false, entries, error }`
  so the agent can see which files failed.
- Pruned document entries use method `0xD0` (PRUNE); shared parts under
  `META-INF/PRUNE/ITEMS/` use method `0xD1` (PRUNE-ITEM). Stock `unzip` refuses
  both. `neozip extract` / `extract -t` detect `0xD0` and rebuild via
  neozip-prune; `neozip prune extract` remains available.
- Run `analyze` (or `create --dry-run`) first: documents that share nothing are
  stored as plain zstd entries and gain nothing.
- Proofs: `neozip prune create -ts` (alias `--timestamp`) or `-b` (alias
  `--blockchain`, `--tokenize`), exclusive, adds `META-INF/TS-SUBMIT.NZIP` or
  `TOKEN.NZIP`. They take the regular `neozip` flags: `-bd` / `-bm` (reuse an owned
  token vs. always mint), `-n/--network`, `-w/--wallet-key`, `--non-interactive`;
  `--params` accepts `blockchain`, `blockchainTokenService`, `blockchainDefault`,
  `blockchainMint`, `network`, `nonInteractive`. Network and connection-store problems
  exit 10 before anything is written (JSON mode never prompts). The Merkle root is the standard v1
  root over each file's rebuilt bytes (equal to the root of a standard ZIP of the
  same files). The routines come from `neozip-prune/blockchain` (`packages/neozip-prune`);
  `src/prune/proofs.ts` supplies the connection store and guidance. Sidecars are
  appended in place, with no size limit. `neozip upgrade`, `neozip mint` and the
  `neounzip` Token Service verification detect pruned archives and use the same
  routines; `prune verify` reports the proof (`proof` in JSON, exit 2 on mismatch,
  `--online` to ask the server).
- Demo: `pnpm prune:sample` (`scripts/prune-sample.mjs`) on the first three Florida Laws 2025
  DOCX files in `/test-corpus/office/cli-variants/`; `pnpm prune:sample:timestamp` adds a live
  `prune create -ts` -> `verify` -> `test` example (needs `neozip connect`).
- Full corpus: `pnpm test:corpus` (`tests/corpus/prune-corpus.test.ts`, or `node scripts/prune-corpus.mjs`)
  against `~/NeoZipCorpus` or `NEOZIP_CORPUS_DIR` (skips cleanly in Vitest if missing; not part of default CI).

## Safety rails (enforced by the CLI)

- **Control characters / dangerous Unicode** in archive names and extraction
  dirs are rejected (`src/cli/validate.ts`).
- **Zip-slip protection:** extract (and `prune extract`) refuses any entry whose
  resolved output path escapes the target directory.
- **`--dry-run`** never touches the filesystem.

## InfoZip / PKZIP compatibility

- Default compression is **zstd**, which stock InfoZip `unzip` cannot read.
- Pass `--legacy` to `neozip` to produce a standard archive readable by stock
  `unzip`: it forces deflate (or store at `-0`) + PKZIP encryption and disables
  all NeoZip extensions (zstd, blockchain `-b`/`-bd`/`-bm`, `-ts`).
- `--legacy` combined with blockchain features is a hard error (exit 10).

## Where things live

- Shared agent layer: `src/cli/` (`output.ts`, `params.ts`, `validate.ts`, `schema.ts`, `deprecation.ts`)
- Exit codes: `src/exit-codes.ts`
- Connection store / `neozip connect`: `src/connect/` and CLI-only pieces in
  `src/connection/`; shared store, onboarding, and Token Service account code
  lives in `packages/neozip-connect-core` (imported through `src/connection/core.ts`)
  (`connect membership` for billed Token Services)
- MCP server lives in `packages/neozip-mcp` and shares the same
  `~/.neozip/connection/` store through `neozip-connect-core`.
