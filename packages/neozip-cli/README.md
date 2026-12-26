# NeoZip CLI

> Full-featured command-line ZIP application with blockchain integration and advanced compression

[![npm version](https://img.shields.io/npm/v/neozip-cli?label=npm&color=brightgreen)](https://www.npmjs.com/package/neozip-cli)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D22.15.0-brightgreen)](https://nodejs.org/)

## Release Notice

**Current version: v1.99.0** — NeoZip CLI 2.0 command surface: unified multi-command `neozip` CLI. See [CHANGELOG.md](CHANGELOG.md) for migration notes.

Create remains the default; use `neozip extract` / `neozip list` instead of the deprecated `neounzip` / `neolist` wrappers. OpenTimestamps create (`-ots`) is removed — use Token Service (`-ts`). Libraries: neozipkit / neozip-blockchain **1.6.3**, neozip-prune **1.0.0**, Application Note **0.6.0**, neozip-wiki **0.1.0**.

- **Features**: `neozip prune` (shared-part Office/PDF/ZIP-container archives; methods `0xD0`/`0xD1`; default solid pack `matchMode` `0x04`; plain `neozip extract` rebuilds pruned entries), `neozip benchmark` (deflate, zstd, and a pruning benchmark), and `neozip wiki` (`.zipwiki` queries).
- **API Stability**: 1.95 carries the 2.0 breaking changes from 1.x (OTS create removed; unified subcommands). Wrappers keep argv/exit compatibility.
- **Requirements**: Node.js **22.15** or higher (native zstd).
- **Feedback**: Bug reports via [GitHub Issues](https://github.com/NeoWareInc/neozip-support/issues) or [support@neozip.io](mailto:support@neozip.io)

## Overview

NeoZip CLI is a modern, full-featured ZIP utility that provides:

- **Standard ZIP Compatibility**: ~99% compatible with InfoZip utilities (`--legacy` for stock `unzip`)
- **Blockchain Integration**: Tokenize archives and verify integrity on-chain
- **NeoZip Token Service**: Email-verified timestamps, wallet-linked identity, and testnet gas grants
- **AI Agent Ready**: Machine-readable JSON I/O, schema introspection, dry-run, and bundled [Skills](skills/)
- **Advanced Compression**: Zstd, Deflate, and Store compression methods
- **Encryption Support**: AES-256 (default) and PKZIP encryption
- **Cross-Platform**: Works on macOS, Linux, and Windows

## NeoZip CLI commands

```text
neozip [options] <archive> [files…]     # DEFAULT: create/update
neozip extract|unzip …                  # extract / test / list archive
neozip test <archive>                   # integrity check only: one OK per file + summary, writes nothing
neozip list|ls …                        # list contents
neozip connect | skills | schema | config | mint | upgrade

neozip prune <verb> …                   # store shared Office/PDF/ZIP-container parts once
neozip benchmark [prune] <files…>       # size and speed; prune compares zstd with pruning
neozip wiki|zipwiki <verb> …            # BETA: query .zipwiki knowledge packages

neounzip …   # DEPRECATED → extract (OTS recognition retained here only)
neolist …    # DEPRECATED → list
```

OpenTimestamps create (`-ots`) was removed; use Token Service (`neozip -ts`). See [AGENTS.md](AGENTS.md) and [CHANGELOG.md](CHANGELOG.md).

## Features

### Core Functionality
- ✅ Create, extract, and list ZIP archives
- ✅ Standard ZIP format compatibility
- ✅ ZIP64 support for large files (>4GB)
- ✅ Archive comments and file comments
- ✅ Recursive directory processing
- ✅ Pattern-based file inclusion/exclusion
- ✅ Stdin filename input

### Compression
- **Zstd**: Modern, fast compression (default)
- **Deflate**: Standard ZIP compression (maximum compatibility)
- **Store**: No compression (fastest, for already-compressed files)
- Compression levels: 0-9 (0=store, 9=best compression)

### Encryption
- **AES-256**: Strong encryption (default, recommended)
- **PKZIP**: Legacy encryption (for compatibility only)
- Password-protected archives
- Auto-detection of encryption method during extraction

### Blockchain Features
- **Tokenization (`-b`)**: Create on-chain tokens for archives (signs locally with the Data Wallet)
- **Token Service (`-ts`)**: Ethereum timestamping via the NeoZip Token Service (requires a verified account)
- **Integrity Verification**: Verify archive integrity on-chain during extract (`neozip extract --pre-verify`)
- **Wallet funding**: Request testnet gas grants via `neozip connect fund`
- **Network Support**: Base Sepolia, Base Mainnet, Arbitrum, and more
- **OpenTimestamps**: create removed in 1.95; deprecated `neounzip` still recognizes `META-INF/*.OTS` sidecars

### Shared-part archives (`neozip prune`)
- Stores fonts, styles, themes, images and PDF streams that repeat across documents **once** (default: solid unpack `matchMode` 0x04)
- Rebuilds every original **byte-for-byte**, checked against its SHA-256
- Office containers (`.docx`, `.xlsx`, `.pptx`, ODF, epub, zip) and PDFs; other files are stored as plain zstd entries
- Streams everything, so there is no size limit on a document or shared part

### Advanced Features
- Symbolic link handling
- Hard link detection and deduplication
- File permission preservation
- Progress reporting
- Archive integrity testing
- Update and freshen modes
- Move files into archive
- Delete files from archive

## Installation

### Prerequisites

- Node.js **22.15.0** or higher
- [pnpm](https://pnpm.io/) 10+ (required for development from source)
- npm (optional — for global install of the published package only)

### Install from npm

```bash
npm install -g neozip-cli
```

After installation, the primary command is `neozip` (create / extract / list). Deprecated wrappers `neounzip` and `neolist` remain for compatibility.

### Verify Installation

```bash
neozip -V
neozip extract -h
neozip list -h
```

### PATH note (Anaconda / conda)

If `which neozip` points at a native binary under Anaconda (not this Node package),
adjust your `PATH` so the npm global `bin` directory precedes conda, or invoke
via `npx neozip-cli` / the full path to the npm shim.

## Quick Start

### Basic Usage

```bash
# Create a ZIP archive
neozip archive.nzip file1.txt file2.txt folder/

# Create archive with recursive directory inclusion
neozip -r archive.nzip ./project/

# Create tokenized archive (blockchain integration)
neozip -b tokenized.nzip file1.txt file2.txt

# Extract files from archive
neounzip archive.nzip tests/extracted/

# Extract and verify tokenized archive
neounzip -t tokenized.nzip

# Test the archive file
neounzip -t archive.nzip

# List archive contents
neolist archive.nzip

# List with detailed information
neolist -v archive.nzip
```

### Compression Examples

```bash
# Compress with default settings (Zstd)
neozip output.nzip ./src/

# Compress with maximum compression
neozip -9 output.nzip ./src/

# Compress with deflate (maximum compatibility)
neozip --compression deflate output.nzip ./src/

# Store files without compression (fastest)
neozip -0 output.nzip ./src/
```

### Encryption Examples

```bash
# Create AES-256 encrypted archive (default, will prompt for password)
neozip -e secure.nzip file.txt

# Create AES-256 encrypted archive with password
neozip -e -P "mypassword" secure.nzip file.txt

# Explicitly use AES-256
neozip --aes256 -P "mypassword" secure.nzip file.txt

# Use legacy PKZIP encryption (weak, for compatibility only)
neozip --pkzip -P "mypassword" legacy.nzip file.txt

# Extract encrypted archive (auto-detects AES-256 or PKZIP)
neounzip -P "mypassword" secure.nzip tests/extracted/
```

### Blockchain Examples

```bash
# Tokenize archive on Base Sepolia (default)
neozip -b tokenized.nzip file.txt

# Timestamp with Token Service (requires neozip connect)
neozip -ts timestamped.nzip file.txt

# Create Token Service timestamp (Ethereum)
neozip -ts timestamped.nzip file.txt

# Upgrade pending Token Service timestamp to confirmed
neozip upgrade timestamped.nzip [output.nzip] [--wait]

# Extract and verify blockchain integrity
neounzip tokenized.nzip tests/extracted/
```

## Commands

### `neozip` - Create and Manage Archives

Create, update, and manage ZIP archives.

**Basic Syntax:**
```bash
neozip [options] <archive> [files...]
```

**Common Options:**
- `-r, --recurse` - Include subdirectories recursively
- `-0` to `-9` - Compression level (0=store, 9=best)
- `-x, --exclude <pattern>` - Exclude files matching pattern
- `-i, --include <pattern>` - Include only matching files
- `-e, --encrypt` - Encrypt files with AES-256 (default, will prompt for password)
- `-P, --password <pwd>` - Encrypt with password
- `--aes256` - Use AES-256 encryption (default, recommended)
- `--pkzip` - Use legacy PKZIP encryption (weak, for compatibility only)
- `-b, --blockchain` - Enable blockchain tokenization
- `-ts, --timestamp` - Enable Token Service timestamp (Ethereum; requires `neozip connect`)
- `-T, --test-integrity` - Test archive after creation
- `-v, --verbose` - Enable verbose output
- `-q, --quiet` - Suppress output

**Configuration Commands:**
```bash
neozip connect   # Token Service account + wallet setup (alias: neozip init)
neozip config    # Connection dashboard (status, prefs, migrate)
neozip upgrade <archive> [output] [--wait]  # Upgrade pending Token Service timestamp to confirmed
```

**Examples:**
```bash
# Compress directory recursively
neozip -r archive.nzip ./project/

# Compress with exclusions
neozip -x "*.log" -x "*.tmp" archive.nzip ./src/

# Compress from stdin
find . -name "*.txt" | neozip -@ archive.nzip

# Update existing archive
neozip -u archive.nzip ./src/

# Move files into archive
neozip -m archive.nzip ./temp/
```

### `neozip prune` - Shared-Part Archives

Office documents are ZIP containers, and documents from one producer repeat whole internal files: fonts, styles, themes, images, settings. PDFs repeat embedded fonts, images and ICC profiles. `neozip prune` finds those parts by part type and CRC-32, confirms each match by SHA-256, stores each shared part once, and rebuilds every original document byte-for-byte on extraction.

On 253 Florida Laws `.docx` files (17.3 MB) a pruned archive is 8.65 MB, against 16.47 MB for a standard ZIP (47% smaller). Gains on PDFs depend on the producer: when fonts are subset per document they rarely match whole.

**Basic Syntax:**
```bash
neozip prune analyze <files...>                      # dry run: what would be shared
neozip prune create <out.nzip> <files...>           # write a pruned archive
neozip prune extract <in.nzip> [-d dir]             # restore and verify every file
neozip prune verify <in.nzip>                       # restore in memory, write nothing
neozip prune info <in.nzip>                         # Pruned Data Table and per-entry stats
```

**Options:**
- `--level N` - zstd level for files stored plain (default 7)
- `--no-verify` - Skip restoring each file after `create`
- `--dry-run` - `create`: report without writing; `extract`: list without writing
- `-d, --exdir <dir>` - Output directory for `extract` (default `.`)
- `-q, --quiet` - `create`: only print the summary
- `--pdf` / `--no-pdf` - Part-prune PDF stream bodies (default on)
- `--unpack` / `--no-unpack` - Solid pack `matchMode` 0x04 (default on); `--no-unpack` = PART_CRC32 / v1
- `--threads N`, `--max-member-mb N`, `--max-inflated-mb N` - Preflate workers and unpack size limits
- `-ts, --timestamp` / `-b, --blockchain` - `create`: submit the archive Merkle root to the Token Service (`META-INF/TS-SUBMIT.NZIP`) or mint a token from your wallet (`META-INF/TOKEN.NZIP`); not both. Same flags as `neozip`. Needs `neozip connect`. The root is the standard v1 root over each file's rebuilt bytes, so it equals the root of a standard ZIP of the same files. `neozip upgrade`, `neozip mint` and `neounzip` work on pruned archives (`--tokenize` is an alias for `-b`)
- `-bd, --blockchain-default` / `-bm, --blockchain-mint` - `create` with `-b`: when a token already exists for the root, reuse one you own (`-bd`) or always mint a new one (`-bm`); without either you are asked, and `--non-interactive` (or `--format json`) behaves like `-bd`
- `-n, --network <name>`, `-w, --wallet-key <key>` - `create`: network and one-off wallet-key override for `-ts` / `-b`. An unknown network or a missing `neozip connect` setup fails before the archive is written
- `neozip prune create docs/ reports.nzip -ts` then `neozip upgrade reports.nzip` (once the batch confirms) and `neozip prune verify reports.nzip [--online]`; `neozip test` / `neozip extract -t` also check the Token Service proof
- `--online` - `verify`: ask the Token Service / chain to confirm any proof the archive carries
- `--format json` - Single JSON result on stdout

Directories are added recursively. Exit codes: `0` success, `1` prune error, `2` integrity failure (a restored file did not match its size, CRC-32 or SHA-256), `10` parameter error, `18` archive not found.

**Examples:**
```bash
# See how much a folder of reports would shrink
neozip prune analyze reports/

# Create, then verify without writing anything
neozip prune create reports.nzip reports/
neozip prune verify reports.nzip

# Restore into out/
neozip prune extract -d out reports.nzip

# Timestamp a pruned archive, check it, and upgrade it once the batch is confirmed
neozip prune create reports.nzip reports/ -ts
neozip prune verify reports.nzip          # proof: submit pending, bound to the Merkle root
neozip upgrade reports.nzip               # later: writes reports-upgrade.nzip with TIMESTAMP.NZIP
neozip prune verify --online reports-upgrade.nzip

# Walk through every verb on the first three Florida Laws 2025 chapters (/test-corpus/office/cli-variants/)
pnpm prune:sample
# ... and add the timestamp example (needs `neozip connect`; the free Base Sepolia testnet works)
pnpm prune:sample:timestamp

# Full external corpus regression (skips cleanly if ~/NeoZipCorpus / NEOZIP_CORPUS_DIR is absent)
pnpm test:corpus
```

Pruned archives are standard ZIP files: stock `unzip` lists them but refuses the pruned entries (method `0xD0`) rather than writing wrong data. `neozip extract` / `neozip test` detect method `0xD0` and rebuild automatically (no special flag). `neozip prune extract` / `verify` remain available. Format details: `docs/NEOZIP_PRUNE_FORMAT.md` in the `neozip-prune` package.

### `neounzip` - Extract Archives

Extract files from ZIP archives.

**Basic Syntax:**
```bash
neounzip [options] <archive> [output]
```

**Common Options:**
- `-d, --exdir <dir>` - Extract to specific directory
- `-o, --overwrite` - Overwrite files without prompting
- `-t, --test` - Test archive integrity
- `-l, --list` - List contents without extracting
- `-P, --password <pwd>` - Password for encrypted archives (AES-256 and PKZIP auto-detected)
- `-x, --exclude <pattern>` - Exclude files from extraction
- `-i, --include <pattern>` - Include only matching files
- `-j, --junk-paths` - Extract files without directory structure
- `-v, --verbose` - Enable verbose output
- `-q, --quiet` - Suppress output

**Examples:**
```bash
# Extract to current directory
neounzip archive.nzip

# Extract to specific directory
neounzip archive.nzip tests/extracted/

# Test archive integrity
neounzip -t archive.nzip

# Extract with exclusions
neounzip -x "*.log" archive.nzip tests/extracted/

# Extract encrypted archive
neounzip --password "mypassword" secure.nzip tests/extracted/
```

### `neolist` - List Archive Contents

List and inspect ZIP archive contents.

**Basic Syntax:**
```bash
neolist [options] <archive>
```

**Common Options:**
- `-v, --verbose` - Detailed listing
- `-s, --short` - Short format
- `-j, --json` - Output as JSON
- `-u, --unix` - Unix-style listing
- `-b, --basic` - Basic listing
- `-1` - Filenames only
- `-2` - Filenames with header/totals

**Examples:**
```bash
# Basic listing
neolist archive.nzip

# Verbose listing
neolist -v archive.nzip

# JSON output
neolist -j archive.nzip

# Filenames only
neolist -1 archive.nzip
```

## Configuration

### Account and wallet setup

All wallet identity and Token Service credentials live in the shared connection store (`~/.neozip/connection/`). Use the same profile as NeoZip Desktop and the [neozip-mcp](https://github.com/NeoWareInc/neozip/tree/main/packages/neozip-mcp) server.

```bash
neozip connect          # Interactive setup (alias: neozip init)
neozip connect status   # Show connection phase, credentials, membership
neozip connect settings # Default network, RPC overrides, gas prefs
neozip connect membership status|checkout|portal  # $10/year Stripe (billed hosts)
neozip connect migrate  # Import legacy wallet.json / MCP profiles
neozip config           # Connection dashboard (status, prefs, migrate)
```

On-chain preferences (`defaultNetwork`, custom RPC URLs, gas) are stored in each connection's `public.json`. The default network follows the Token Service origin (production → Base Mainnet; hosted testnet → Base Sepolia).

| Token Service | Default chain | Allowed | Membership |
|---------------|---------------|---------|------------|
| Hosted testnet | Base Sepolia | Sepolia only | Free |
| Production | Base Mainnet | Mainnet only | $10/year Stripe |

**Membership** — production Token Service requires an active annual membership to stamp (`-ts`) and prepare-mint. Hosted testnet stays free. Skipping checkout during `neozip connect` does not block wallet setup; create paths return HTTP 402 until you pay.

```bash
neozip connect membership status --json
neozip connect membership checkout --json    # Stripe Checkout URL
neozip connect membership portal --json
```

### NeoZip Token Service

The Token Service provides email-verified identity, Ethereum timestamps (`-ts`), and optional testnet gas grants. Configuration is read **only** from the connection store — not from env vars or CLI flags.

**Setup (interactive or scripted):**

```bash
neozip connect register --email you@example.com --json
neozip connect verify --email you@example.com --code 123456 --json
neozip connect wallet create --ack-backup --json
neozip connect finish --json
```

**Token refresh** — access tokens expire. Renewal prefers a **silent wallet-signature login** (no email round-trip); falls back to email OTP on older deployments:

```bash
neozip connect refresh --json                              # silent wallet login (preferred)
neozip connect refresh --email you@example.com --json      # send OTP code
neozip connect refresh --email you@example.com --code 123456 --json
```

`-ts` auto-renews an expired token before failing, so timestamping usually needs no manual step. `-b` tokenization and `mint` sign on-chain with the local wallet key and do **not** require a current access token.

**Wallet funding** — on-chain operations need native gas. The Token Service can send a small fixed **testnet** grant to your primary linked wallet (recipient is server-authoritative). Mainnet (8453) funding is not available.

```bash
neozip connect fund policy --json    # grant size + cooldown (no auth)
neozip connect fund status --json    # eligibility and recent grants
neozip connect fund --json           # request a grant (default action)
neozip connect fund --network base-sepolia --json
```

Optional overrides:

```bash
export NEOZIP_CONNECTION_DIR="/path/to/connection"  # Store path override
export NEOZIP_UNLOCK_PASSPHRASE="..."               # Decrypt secrets.enc non-interactively
export NEOZIP_NETWORK="base-sepolia"                # Override default network for this session
```

## Advanced Examples

### Common Workflows

```bash
# Create archive
neozip project.nzip src/ docs/ README.md

# List contents
neolist project.nzip

# Extract files
neounzip project.nzip tests/extracted/

# Test integrity
neounzip -t project.nzip
```

### Compression Options

```bash
# Maximum compression
neozip -9 archive.nzip large-folder/

# Fast compression
neozip -1 archive.nzip large-folder/

# Store only (no compression)
neozip -0 archive.nzip already-compressed-files/
```

### File Selection

```bash
# Include only JavaScript files
neozip -i "*.js" code.nzip ./src/

# Exclude log files
neozip -x "*.log" -x "*.tmp" clean.nzip ./project/

# Recursive with exclusions
neozip -r -x "node_modules" -x "*.log" project.nzip ./
```

### Encryption

```bash
# Create AES-256 encrypted archive (default)
neozip -e -P "secure-password" secret.nzip sensitive-files/

# Create legacy PKZIP encrypted archive
neozip --pkzip -P "secure-password" legacy.nzip sensitive-files/

# Extract encrypted archive (auto-detects encryption method)
neounzip -P "secure-password" secret.nzip decrypted/
```

### Blockchain Features

```bash
# Tokenize archive (on-chain mint; needs gas — run neozip connect fund if low)
neozip -b tokenized.nzip important-file.txt

# Token Service timestamp (needs verified account + current access token)
neozip -ts timestamped.nzip document.pdf

# Token Service timestamp
neozip -ts timestamped.nzip document.pdf

# Extract and verify on-chain integrity
neounzip --pre-verify tokenized.nzip verified/
```

### Advanced Operations

```bash
# Update existing archive
neozip -u archive.nzip ./updated-files/

# Move files into archive
neozip -m archive.nzip ./temp-files/

# Delete files from archive
neozip -d archive.nzip old-file.txt

# Preserve file permissions
neozip -X archive.nzip ./files/

# Handle symbolic links
neozip -y archive.nzip ./symlinks/
```

## For AI agents

NeoZip is designed for autonomous AI/LLM agents. Every command exposes a stable,
machine-readable surface alongside its human interface. Agents can integrate via
three paths:

| Path | When to use |
|------|-------------|
| **CLI + JSON** | Direct shell invocation from any agent runtime |
| **Bundled Skills** | Cursor, Claude Code, or other skill-aware hosts — load from [skills/](skills/) |
| **neozip-mcp** | MCP-native agents — same `~/.neozip/connection/` store, tool-based API |

Start with [AGENTS.md](AGENTS.md) for engagement rules, then load the relevant
skill for each task.

### Agent workflow

1. **Introspect** — `neozip schema <neozip|extract|list|neounzip|neolist|connect|prune>` returns accepted fields, types, defaults, and exit codes.
2. **Preview** — add `--dry-run` to `neozip` / `neozip extract` / `neozip prune create` to resolve the full plan as JSON without writing.
3. **Execute** — run with `--format json`; parse stdout only (stderr is hints).
4. **Recover** — on failure, check `error.exitCode` and run `error.nextCommand` when present.

```bash
neozip schema neozip
neozip --format json --dry-run \
  --params '{"level":9,"encrypt":true,"password":"s3cret"}' \
  --json '{"archive":"out.zip","files":["src/","README.md"]}'
neozip --format json \
  --params '{"level":9,"encrypt":true,"password":"s3cret"}' \
  --json '{"archive":"out.zip","files":["src/","README.md"]}'

# Shared-part archive
neozip prune create --format json --params '{"level":9}' \
  --json '{"archive":"reports.nzip","files":["reports/"]}'
```

### Install Agent Skills

Seven bundled skills ship inside the npm package. Install them into Claude Code or
Cursor after `npm install -g neozip-cli`:

| Skill | Covers |
|-------|--------|
| [neozip-shared](skills/neozip-shared/SKILL.md) | JSON output, `--params`/`--json`, schema, dry-run, exit codes |
| [neozip-create](skills/neozip-create/SKILL.md) | Archive creation: compression, encryption, blockchain flags |
| [neozip-extract](skills/neozip-extract/SKILL.md) | Extract, test, verify; zip-slip protection; `--pre-verify` |
| [neozip-list](skills/neozip-list/SKILL.md) | List archive contents as JSON |
| [neozip-connect](skills/neozip-connect/SKILL.md) | Token Service setup, refresh, funding |
| [neozip-legacy](skills/neozip-legacy/SKILL.md) | InfoZip/PKZIP-compatible archives (`--legacy`) |
| [neozip-prune](skills/neozip-prune/SKILL.md) | Shared-part archives for Office, PDF, and ZIP containers (neozip-prune 1.0) |

```bash
# Symlink bundled skills into ~/.claude/skills and ~/.cursor/skills
neozip skills install

# Claude Code only
neozip skills install --target claude

# Show where skills live in your install
neozip skills path
neozip skills list

# ZIP files for Claude Cowork / claude.ai upload (Customize > Skills)
neozip skills pack --output-dir ./neozip-skills-zips
```

Alternative (skills registry):

```bash
npx skills add https://github.com/NeoWareInc/neozip/tree/main/packages/neozip-cli
npx skills add https://github.com/NeoWareInc/neozip/tree/main/packages/neozip-cli/skills/neozip-create
```

### JSON I/O conventions

- **Output:** `--format json` writes a single object to stdout:
  - Success: `{ "ok": true, ... }`
  - Failure: `{ "ok": false, "error": { "code", "exitCode", "message", "nextCommand"? } }`
- **Input:** `--params '<JSON>'` (control options) and `--json '<JSON>'` (payload: archive + files/targets). Either accepts `-` to read from stdin. Explicit CLI flags override JSON input.
- **Exit codes:** InfoZip-compatible; echoed in `error.exitCode`. Branch on codes, not message text.

### Advanced features for agents

| Feature | Agent params / flags | Prerequisites |
|---------|---------------------|---------------|
| AES-256 encryption | `"encrypt": true`, `"password": "…"` | None |
| PKZIP encryption | `"encryptionMethod": "pkzip"` | None |
| Zstd compression (default) | `"compression": "zstd"`, `"level": 0–9` | **Node.js ≥ 22.15** (native zlib streaming) |
| InfoZip compatibility | `"legacy": true` | Disables blockchain extensions |
| On-chain tokenization | `"blockchain": true` | `neozip connect` + gas (`connect fund`) |
| Token Service timestamp | `"blockchainTokenService": true` | Verified account + access token |
| Pre-verify on extract | `"preVerify": true` | Archive must be tokenized |
| Network selection | `"network": "base-sepolia"` | Connection `defaultNetwork` or override |
| Shared-part archive | `neozip prune create`, `"pdf"`, `"unpack"`, `"level"`, `"verify"`, `"dryRun"` | Office documents, PDFs, or ZIP containers from one producer |
| `--in-memory` | ignored | Deprecated no-op; CLI always uses file/chunked streaming (same as Rust NeoZip) |

**Blockchain from JSON:**

```bash
# Tokenize with Token Service timestamp
neozip --format json \
  --params '{"blockchain":true,"blockchainTokenService":true,"network":"base-sepolia"}' \
  --json '{"archive":"tokenized.nzip","files":["contract.pdf"]}'

# Extract with on-chain integrity check
neounzip --format json \
  --params '{"exdir":"out","preVerify":true}' \
  --json '{"archive":"tokenized.nzip"}'
```

**Token Service from an agent** — use explicit `connect` subcommands (not the interactive wizard):

```bash
neozip connect status --json
neozip connect refresh --json                    # silent wallet-signature renewal
neozip connect fund status --json                # check gas eligibility
neozip connect fund --json                       # request testnet gas
```

On config errors, archive commands return `error.nextCommand: "neozip connect"` so the agent can run setup and retry.

### Safety rails

- Archive names and extraction dirs are validated for control characters and dangerous Unicode.
- `neounzip` refuses zip-slip (entries whose resolved path escapes the target directory).
- `--dry-run` never touches the filesystem.
- Treat all agent-supplied paths and IDs as potentially adversarial.

### InfoZip / PKZIP compatibility

Default compression is **zstd**, which stock InfoZip `unzip` cannot read. For consumers that need standard ZIP, pass `--legacy` (forces deflate/store + PKZIP encryption, disables zstd and all NeoZip extensions). Combining `--legacy` with blockchain features is a hard error (exit 10). See [neozip-legacy](skills/neozip-legacy/SKILL.md).

```bash
neozip --format json --params '{"legacy":true,"level":9}' \
  --json '{"archive":"compat.zip","files":["src/"]}'
```

## Requirements

- **Node.js**: 22.15.0 or higher
- **Platform**: macOS, Linux, or Windows
- **Disk Space**: ~1MB for installation, additional space for archives

## Documentation

The following documentation is included with this package:

- **[README.md](README.md)** - This file, containing installation, usage, and examples
- **[AGENTS.md](AGENTS.md)** - AI agent engagement rules (JSON I/O, schema, dry-run, exit codes)
- **[skills/](skills/)** - Bundled agent Skills for create, extract, list, connect, legacy mode, and prune
- **[WHY_NEOZIP.md](WHY_NEOZIP.md)** - Introduction to NeoZip and its blockchain integration
- **[CHANGELOG.md](CHANGELOG.md)** - Version history and release notes
- **[DOCUMENTATION.md](DOCUMENTATION.md)** - Complete documentation index and reference

## Troubleshooting

### Installation Issues

**Command not found after installation:**
```bash
# Verify npm global bin path is in your PATH
npm config get prefix

# Add to PATH if needed (example for macOS/Linux)
export PATH="$(npm config get prefix)/bin:$PATH"
```

**Permission errors:**
```bash
# Use sudo (not recommended) or fix npm permissions
sudo npm install -g neozip-cli

# Better: Fix npm permissions
mkdir ~/.npm-global
npm config set prefix '~/.npm-global'
export PATH=~/.npm-global/bin:$PATH
```

### Runtime Issues

**Archive integrity errors:**
```bash
# Test archive integrity
neounzip -t archive.nzip

# Recreate archive if corrupted
neozip new-archive.nzip original-files/
```

**Blockchain errors:**
```bash
# Check connection status
neozip connect status

# Re-run setup
neozip connect
```

**Encryption errors:**
```bash
# Verify password is correct
neounzip -P "your-password" archive.nzip

# Use legacy PKZIP if AES-256 is not supported by target tool
neozip --pkzip -P "password" archive.nzip files/
```

## Contributing

We welcome feedback and contributions:

1. **Report Issues**: Use [GitHub Issues](https://github.com/NeoWareInc/neozip-support/issues) or email [support@neozip.io](mailto:support@neozip.io)
2. **Suggest Features**: Share your ideas and use cases
3. **Test and Provide Feedback**: Help us improve by testing and reporting your experience

### Development setup

Requires [pnpm](https://pnpm.io/) (`packageManager: pnpm@10.12.1`):

```bash
pnpm install
pnpm build
pnpm test             # offline unit + integration tests (Vitest)
pnpm test:e2e         # CLI binary end-to-end tests against dist/
pnpm test:corpus      # external corpus gates (skips when ~/NeoZipCorpus is absent)
pnpm test:network     # opt-in live Token Service / RPC tests
node scripts/demo.mjs --list   # manual CLI demos against /test-corpus
```

**Important**: Please test thoroughly and report issues. See [CHANGELOG.md](CHANGELOG.md) for version history.

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Support

- **GitHub Issues**: [Report bugs or request features](https://github.com/NeoWareInc/neozip-support/issues) (public issue tracker)
- **Email Support**: [support@neozip.io](mailto:support@neozip.io)
- **Documentation**: See [DOCUMENTATION.md](DOCUMENTATION.md) for detailed guides

## Acknowledgments

- Built with [NeoZipKit] - coming soon
- Compatible with InfoZip utilities
- Follows ZIP format specification (APPNOTE.TXT)

---

**Version**: 1.0.0
**Status**: Stable
**Last Updated**: August 14, 2026
