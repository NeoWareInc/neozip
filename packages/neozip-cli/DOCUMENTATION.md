# NeoZip CLI Documentation

> NeoZip CLI **1.99.0** (2.0 command surface): prefer `neozip extract` / `neozip list`. Deprecated wrappers: `neounzip` / `neolist`. OpenTimestamps create removed — use `-ts`. Commands include `neozip prune` (neozip-prune 1.0), `neozip wiki`.

## 📚 Documentation Index

This document provides an overview of all available documentation for NeoZip CLI.

## 🚀 Quick Start

### Installation
```bash
npm install -g neozip-cli
```

### Basic Usage
```bash
# Create a ZIP archive
neozip archive.nzip file1.txt file2.txt folder/

# Extract files from archive
neozip extract archive.nzip tests/extracted/

# List archive contents
neolist archive.nzip
```

### Help Commands
```bash
neozip --help          # Show ZIP creation help
neozip extract --help  # Show extraction help
neozip list --help     # Show listing help
neozip prune --help    # Show shared-part archive help
```

## 📖 Core Documentation

### User Documentation

- **[README.md](README.md)** - Main project documentation
  - Installation instructions
  - Feature overview
  - Command reference
  - Usage examples
  - Troubleshooting guide

- **[WHY_NEOZIP.md](WHY_NEOZIP.md)** - Project vision and use cases
  - Introduction to blockchain-enabled archives
  - Use cases and applications
  - NeoZip ecosystem overview
  - Technical innovations

- **[NeoZip Application Note](https://neozip.io/spec/appnote)** - NeoZip ZIP profile specification, always the latest revision (source: `NEOZIP_APPNOTE.md` at the root of the NeoZip monorepo)
  - Compression (Zstd / Deflate / Store) and encryption
  - `META-INF/` integrity and blockchain sidecars
  - Merkle root, Token Service, and conformance levels

- **[CHANGELOG.md](CHANGELOG.md)** - Version history and release notes
  - Detailed changes per version (1.0.0 is the first stable release)
  - Known limitations and breaking changes

- **[env.example](env.example)** - Environment variable configuration
  - Wallet configuration
  - Network settings
  - RPC endpoint configuration
  - Debug and gas settings

## 🎯 Key Features

### Core Commands

- **`neozip`** - Create and manage ZIP archives
  - Multiple compression methods (Zstd, Deflate, Store)
  - Compression levels 0-9
  - Recursive directory processing
  - Pattern-based file inclusion/exclusion
  - Archive and file comments
  - Update, freshen, move, and delete operations

- **`neounzip`** - Extract files from ZIP archives
  - Selective extraction with patterns
  - Archive integrity testing
  - Progress reporting
  - Overwrite control
  - Password-protected archive support

- **`neolist`** - List archive contents
  - Multiple output formats (verbose, short, JSON, Unix-style)
  - Detailed metadata display
  - Filename-only output

### Beta Commands

- **`neozip prune`** - Shared-part archives for Office, PDF, and ZIP containers (neozip-prune 1.0; default solid pack `matchMode` 0x04).
  - `analyze`, `create`, `extract`, `verify`, `info`
  - Stores fonts, styles, themes, and images that repeat across Office documents once
  - Matches parts by part type and CRC-32, confirms the match in memory by SHA-256, and rebuilds every original byte-for-byte
  - Each shared document is an `NZP1` entry (method `0xD0`). A file SHA-256 is written to Extra Field `0x014E` only with `--sha256` or `--merkle`. Shared parts live under `META-INF/PRUNE/ITEMS/` and the Pruned Data Table in `META-INF/PRUNE.NZIP`
  - Proofs: `-ts` (Token Service) or `-b` (wallet mint; `-bd`/`-bm`, `-n`, `-w` as in `neozip`) on `create`; `neozip upgrade`, `neozip mint` and `neounzip` accept pruned archives. The Merkle root is the standard v1 root over each file's rebuilt bytes
  - Agent surface: `--format json`, `--params`, `--json`, `--dry-run`, `neozip schema prune`
  - Exit codes: `0` success, `1` prune error, `2` integrity failure, `10` parameter error, `18` archive not found
  - Sample: `pnpm prune:sample` ([scripts/prune-sample.mjs](scripts/prune-sample.mjs)), using the first three Florida Laws 2025 DOCX files in `/test-corpus/office/cli-variants/`; `pnpm prune:sample:timestamp` adds a Token Service timestamp example; `pnpm test:corpus` runs external corpus regression gates via Vitest
  - Format specification: `docs/NEOZIP_PRUNE_FORMAT.md` in the `neozip-prune` package
- **`neozip benchmark`** - Size and speed for a set of files
  - `run` (default) measures deflate, zstd, and prune
  - `prune` is the pruning benchmark: plain zstd against prune, and how many Office part bytes would be stored once
  - Agent surface: `--format json`, `--params`, `--json`, `neozip schema benchmark`

- **`neozip wiki`** (alias `neozip zipwiki`) - Query `.zipwiki` knowledge packages
  - `open`, `search`, `query`, `read`, `extract`, `origin`

### Compression & Encryption

- **Zstd Compression** (default)
  - Modern, fast compression algorithm
  - Better compression ratios than deflate
  - Streaming support for large files

- **Deflate Compression**
  - Standard ZIP compression method
  - Maximum compatibility with other ZIP tools

- **Store Method**
  - No compression (fastest)
  - Useful for already-compressed files

- **AES-256 Encryption** (default, recommended)
  - Strong WinZip-compatible AES-256 encryption
  - Password-protected archives
  - Compatible with WinZip, 7-Zip, and other AES-capable tools

- **PKZIP Encryption** (legacy)
  - Traditional encryption for maximum compatibility
  - Use `--pkzip` flag to select
  - Not recommended for sensitive data

### Blockchain Features

- **Archive Tokenization**
  - Create on-chain tokens (NFTs) for archives
  - Network support: Ethereum Sepolia, Base Sepolia, Base Mainnet, Arbitrum Sepolia, Arbitrum One
  - Automatic token selection or force mint new tokens
  - Archive integrity verification on-chain

- **Token Service timestamps** (`-ts`; OpenTimestamps create removed in CLI 1.95)
  - Bitcoin blockchain timestamping
  - Cryptographic proof of archive existence
  - Timestamp verification

- **Token Service**
  - Ethereum blockchain timestamping via NeoZip Token Service
  - Account setup via `neozip connect` (shared store at `~/.neozip/connection/`)
  - Production = Base Mainnet (membership $10/year); hosted testnet = Base Sepolia (free)
  - `neozip connect membership [status|checkout|portal]` for billed hosts
  - Pending timestamps (TS-SUBMIT.NZIP) can be upgraded to confirmed (TIMESTAMP.NZIP)
  - Use `neozip upgrade <archive> [output] [--wait]` to upgrade pending timestamps

- **Wallet Integration**
  - Token Service account and wallet via `neozip connect` (alias: `neozip init`)
  - Connection dashboard (`neozip config`) and `neozip connect settings` for on-chain prefs
  - Wallet key in encrypted `secrets.enc` under `~/.neozip/connection/`

### Advanced Features

- Symbolic and hard link handling
- File permission preservation
- Line ending conversion (CRLF/LF)
- Progress reporting
- ZIP64 support for large files (>4GB)
- Stdin filename input
- Archive and file comments

## 🔧 Configuration

### Account, wallet, and on-chain preferences

```bash
neozip connect          # Setup (alias: neozip init)
neozip connect status
neozip connect settings # default network, RPC, gas
neozip connect membership status|checkout|portal
neozip config           # dashboard
neozip connect migrate  # legacy wallet.json → connection store

# Upgrade pending Token Service timestamp
neozip upgrade archive.nzip [output.nzip] [--wait]
```

Store: `~/.neozip/connection/` (see [docs/CONNECTION_CLI_PREFS.md](docs/CONNECTION_CLI_PREFS.md)).

### Environment Variables (optional session overrides)

See [env.example](env.example):
- `NEOZIP_NETWORK` — override default network for this process
- `NEOZIP_BASE_SEPOLIA_RPC_URL` — override RPC for this process
- `NEOZIP_CONNECTION_DIR`, `NEOZIP_UNLOCK_PASSPHRASE` — connection store
- `NEOZIP_VERBOSE`, `NEOZIP_DEBUG`, `NEOZIP_GAS_MULTIPLIER`, `NEOZIP_MAX_GAS_PRICE`

## 📚 Reading Order

1. **Start with** [README.md](README.md) for installation and basic usage
2. **Read** [WHY_NEOZIP.md](WHY_NEOZIP.md) to understand the project vision
3. **Review** [CHANGELOG.md](CHANGELOG.md) for version history and known issues
4. **Configure** via `neozip connect` for blockchain features
5. **Reference** [env.example](env.example) for optional environment overrides

## 🔗 Related Links

- [ZIP Specification](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT) - Official ZIP format documentation
- [NeoZip Website](https://neozip.io) - Project website and information

## 📞 Support

For issues or questions:

1. **Check** the troubleshooting sections in [README.md](README.md)
2. **Review** [CHANGELOG.md](CHANGELOG.md) for known issues
3. **Test** with the provided examples
4. **Verify** your command syntax with `--help` flags
5. **Report** issues via:
   - Email: [support@neozip.io](mailto:support@neozip.io)
   - GitHub: [NeoZip Support Repository](https://github.com/NeoWareInc/neozip-support/issues) (public issue tracker)

---

**Version**: 1.99.0  
**Status**: Release (2.0 command surface; includes `prune`, `benchmark`, and `wiki`)  
**Last Updated**: 2026-11-22
