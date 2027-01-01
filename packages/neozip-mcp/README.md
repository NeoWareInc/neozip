# neozip-mcp

> MCP server for ZIP archives, blockchain notarization, and AI agent integration — powered by [neozipkit](https://www.npmjs.com/package/neozipkit) and [neozip-blockchain](https://www.npmjs.com/package/neozip-blockchain)

[![npm version](https://img.shields.io/npm/v/neozip-mcp)](https://www.npmjs.com/package/neozip-mcp)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D22.15.0-brightgreen)](https://nodejs.org/)
[![NeoZip MCP server on Glama](https://glama.ai/mcp/servers/NeoWareInc/neozip/badges/score.svg)](https://glama.ai/mcp/servers/NeoWareInc/neozip)

## Release notice

**Current version: v2.0.0.** See [CHANGELOG.md](CHANGELOG.md) for details.

- **Dual-era MCP:** Hosts that still send `initialize` (Claude Code, Cursor) keep working. Hosts that speak MCP 2026-07-28 get the stateless path automatically. One stdio process serves both.
- **Token Service:** Default remains hosted **testnet** (Base Sepolia). Production (Base Mainnet + Stripe membership) and local (`localhost:14789`) are first-class `neozip-connect` wizard choices.
- **Merkle v1:** Stamp/mint/verify use APPNOTE v1 roots (`getMerkleRootAsync`). Archives stamped with 0.8.x HashCalculator trees may need a new stamp or v0 fallback on verify.
- **neozip-prune 1.0:** Default `prune_create` writes manifest v3 / `matchMode` 0x04 (solid unpack) and prunes PDF stream bodies. `options.pdf` / `options.unpack` match the CLI. Corpus regression: `pnpm test:corpus` (external corpus; see the monorepo `docs/TESTING.md`).
- **Pruned archives + blockchain:** Pruned archives can be timestamped and tokenized (`prune_create` options, `stamp`, `upgrade_timestamped`, `mint` with `input`, `verify`); the Merkle root is the standard v1 root over the rebuilt files.
- **Feedback:** Report issues via [GitHub Issues](https://github.com/NeoWareInc/neozip-support/issues) or email [support@neozip.io](mailto:support@neozip.io)
- **License:** MIT. See [LICENSE](LICENSE)

## Overview

NeoZip MCP is a local stdio MCP server for AI coding agents (Claude Code, Cursor, and other MCP hosts). It exposes ZIP operations, blockchain notarization, and NeoZip Token Service tools to the agent — no repository checkout required.

## Features

### ZIP Operations
- **compress** -- Create ZIP archives (default: Zstandard). Options: `recipientEmails` (Token Service public-key encryption via `META-INF/ACCESS.NZIP`), `password` + `encryptionMethod`, `timestamp`, `tokenize`. SHA-256 is auto-enabled for timestamped/tokenized archives.
- **extract** -- Extract ZIP files to directories (password-protected archives supported)
- **list** -- List ZIP archive contents (text or JSON manifest)
- **info** -- Get detailed ZIP metadata (sizes, ratios, APPNOTE v1 merkle root)
- **test** -- Test ZIP integrity per entry
- **read_entry** -- Read a single file inside an archive with pagination (optional `options.password` for encrypted entries)
- **search_entries** -- Search archive entry names by keyword or regex
- **grep_entries** -- Search file contents inside an archive for text or regex matches (no extraction)

### ZipWiki Packages (`.zipwiki`)
Query portable ZipWiki knowledge packages (OKF concept cards + parsed markdown) with the same `neozip-wiki` library as `neozip wiki` in NeoZip CLI. Create packages with ZipWiki (`zipwiki pack`).
- **wiki_open** -- Package catalog and recommended read sequence
- **wiki_search** -- Ranked search (OKF cards first, parsed markdown as evidence)
- **wiki_query** -- Search with cited passages and gaps
- **wiki_read** -- Stream-read the manifest, an OKF card, a parsed document, or any entry
- **wiki_extract** -- Integrity-checked extract to a sandboxed directory
- **wiki_origin** -- Resolve (and optionally fetch + verify) omitted originals
- **wiki_verify** -- SHA-256 (or CRC-32) check of every entry

### Pruned Archives
Store parts shared across Office documents and ZIP containers (fonts, styles, themes, images) and PDF stream bodies once, with the same `neozip-prune` 1.0 library as `neozip prune` in NeoZip CLI. Documents and PDFs are rebuilt byte-for-byte on extract. Set `options.pdf: false` to store PDFs whole. `extract`, `test`, `read_entry`, `grep_entries`, `info`, `list` and `zip://` handle pruned archives automatically (only when `META-INF/PRUNE.NZIP` is present).
- **prune_analyze** -- Report shared parts and prunable bytes (writes nothing)
- **prune_create** -- Create a verified pruned `.nzip` (`dryRun` to preview). Options `timestamp` / `tokenize` (with `tokenMode`, `network`) add a Token Service timestamp or an on-chain token to the new archive
- **prune_info** -- Describe a pruned archive, including the timestamp/token proof it carries (`pruned: false` for regular archives)

Pruned archives support the same blockchain operations as regular archives (needs `neozip-connect`): `stamp` and `upgrade_timestamped` work on them, `mint` takes `input` for a pruned archive with a confirmed timestamp, and `verify`, `test`, `info` and `list` report the proof. The Merkle root is the standard v1 root over the rebuilt files, so it equals the root of a regular ZIP of the same files. See [Blockchain proofs on pruned archives](docs/OPERATIONS.md#blockchain-proofs-on-pruned-archives).

### MCP Resources
- **zip://** -- Direct access to archive manifests and entry contents as MCP resources

See [docs/OPERATIONS.md](docs/OPERATIONS.md) for full parameter reference.

### NeoZip Token Service
Account, identity, and recipient-key tools that talk to the NeoZip Token Service (configured via `neozip-connect`); they do not operate on ZIP archives directly.
- **connect_status** -- Fast neozip-connect readiness: phase, compress option readiness, next terminal command (no secrets, no network)
- **token_service_status** -- Check Token Service email verification status
- **token_service_register** -- Register email and send verification code (requires `blockchain`)
- **token_service_verify** -- Verify email with 6-digit code (requires `blockchain`)
- **lookup_recipient** -- Resolve a recipient's Token Service X25519 public key by email before encrypting
- **identity_status** -- Token Service `/crypto/self` identity provisioning (Bearer token in env)
- **wallet_config_status** -- Diagnose credential sources and readiness (no secrets)

### Blockchain Operations
- **mint** -- Mint ZIP hash as NFT on Base network
- **verify** -- Verify token authenticity against blockchain
- **stamp** -- Submit ZIP merkle root to the NeoZip Token Service for timestamping (production origin requires Stripe membership via `neozip-connect membership`)
- **upgrade_timestamped** -- Upgrade pending timestamp to confirmed (`META-INF/TIMESTAMP.NZIP`)
- **wallet_info** -- View wallet and network status (address, balance)

### Security
- **Path sandboxing** -- Allowlist-based directory restrictions with symlink and traversal prevention
- **Capability scoping** -- Enable/disable tool groups (zip, blockchain, readonly)
- **Rate limiting** -- Token-bucket rate limiting per tool
- **Resource limiting** -- Max file size, entry count, and operation timeouts
- **Authentication** -- Wallet key sourcing and optional API key

## Installation

### Important: use the global install

The [npmjs.com package page](https://www.npmjs.com/package/neozip-mcp) shows **`npm i neozip-mcp`** in the sidebar. That command is **not sufficient** for this package:

| Command | Problem |
|---------|---------|
| `npm i neozip-mcp` | Missing **`-g`** (CLI bins must be global). Prefer `npm install -g neozip-mcp`. |

**Use this:**

```bash
npm install -g neozip-mcp
```

This package sets **`preferGlobal: true`**. MCP hosts (Claude Code, Cursor) spawn `neozip-mcp` from your PATH — a project-local `npm install` is not the supported install path.

### Prerequisites

- Node.js 22.15.0 or higher (required for native zstd via Node zlib)
- npm or pnpm

### Install from npm

```bash
npm install -g neozip-mcp
```

After installation:

| Command | Purpose |
|---------|---------|
| `neozip-mcp` | MCP server (your host spawns this) |
| `neozip-connect` | Interactive account setup |

### Verify installation

```bash
which neozip-mcp
which neozip-connect
neozip-connect status
```

If `which neozip-mcp` prints nothing, add npm's global bin directory to your PATH:

```bash
export PATH="$(npm config get prefix)/bin:$PATH"
```

See [Troubleshooting](#troubleshooting) below.

### Install in MCP hosts

| Host | Guide |
|------|-------|
| **Claude Code** (user/local scope) | [docs/installation-guides/INSTALL_CLAUDE_CODE.md](docs/installation-guides/INSTALL_CLAUDE_CODE.md) |
| **Claude Code workspace** (project `.mcp.json`) | [docs/installation-guides/INSTALL_CLAUDE_WORKSPACE.md](docs/installation-guides/INSTALL_CLAUDE_WORKSPACE.md) |
| **Cursor** | Quick start below |
| **Cline and other MCP hosts** | [`llms-install.md`](../../llms-install.md) at the repository root |
| **Gemini CLI** | [`gemini-extension.json`](../../gemini-extension.json) at the repository root |
| **Antigravity** | [`.antigravity-plugin/plugin.json`](../../.antigravity-plugin/plugin.json) |
| **Codex** | [`.agents/plugins/marketplace.json`](../../.agents/plugins/marketplace.json) |
| **VS Code / GitHub Copilot** | [`llms-install.md`](../../llms-install.md) |
| **Devin Desktop / Windsurf** | [`llms-install.md`](../../llms-install.md) |

Full index: [docs/installation-guides/README.md](docs/installation-guides/README.md)

## Glama

See [NeoZip MCP on Glama](https://glama.ai/mcp/servers/NeoWareInc/neozip) to browse the server's tools and check its quality score.

## Claude Code setup

1. Install from npm (see above).
2. Register MCP — user scope (all projects):

   ```bash
   claude mcp add-json neozip-mcp \
     '{"type":"stdio","command":"neozip-mcp","env":{"NEOZIP_MCP_SANDBOX_PATHS":"${CLAUDE_PROJECT_DIR:-.},${HOME}"}}' \
     --scope user
   ```

   For team repos, copy [`docs/examples/mcp.json.claude.example`](docs/examples/mcp.json.claude.example) to `.mcp.json` — see [INSTALL_CLAUDE_WORKSPACE.md](docs/installation-guides/INSTALL_CLAUDE_WORKSPACE.md).

3. **Agent skills (recommended)** — copy from the package:

   ```bash
   pkg="$(npm root -g)/neozip-mcp"
   mkdir -p ~/.claude/skills/neozip-mcp ~/.claude/skills/neozip-notarization
   cp "$pkg/docs/examples/claude/skills/neozip-mcp/SKILL.md" ~/.claude/skills/neozip-mcp/
   cp "$pkg/docs/examples/claude/skills/neozip-notarization/SKILL.md" ~/.claude/skills/neozip-notarization/
   ```

   Workspace teams (after global install):

   ```bash
   pkg="$(npm root -g)/neozip-mcp"
   cp -R "$pkg/docs/examples/claude/skills" .claude/
   ```

   Optional: add `neozip-mcp` as a project devDependency only if you need `node_modules/neozip-mcp/` paths for copying examples — the MCP server itself should still be installed globally.

4. Optional always-on memory: copy [`docs/examples/CLAUDE.md.example`](docs/examples/CLAUDE.md.example) to `CLAUDE.md`.

5. For tokenize/timestamp/encryption: run **`neozip-connect`** once, then start a new Claude Code session.

Full guide: [docs/installation-guides/INSTALL_CLAUDE_CODE.md](docs/installation-guides/INSTALL_CLAUDE_CODE.md)

## Cursor setup

1. Install from npm (see above).
2. Copy [`.cursor/mcp.json.global.example`](.cursor/mcp.json.global.example) to `~/.cursor/mcp.json` (or `.cursor/mcp.json` in your project).
3. Optional agent steering (pick one):
   - **Skills:** copy [`docs/examples/claude/skills/neozip-mcp/`](docs/examples/claude/skills/neozip-mcp/) to `~/.cursor/skills/neozip-mcp/` (archives), and [`docs/examples/claude/skills/neozip-notarization/`](docs/examples/claude/skills/neozip-notarization/) to `~/.cursor/skills/neozip-notarization/` (tokenize/timestamp/verify + recipient encryption)
   - **Cursor rule:** copy [docs/examples/neozip-mcp-cursor-rule.mdc](docs/examples/neozip-mcp-cursor-rule.mdc) to `~/.cursor/rules/neozip-mcp.mdc`
4. For tokenize/timestamp/encryption: run **`neozip-connect`** once, then reload MCP in Cursor Settings.

```json
{
  "mcpServers": {
    "neozip-mcp": {
      "command": "neozip-mcp",
      "env": {
        "NEOZIP_MCP_SANDBOX_PATHS": "${workspaceFolder},${userHome}"
      }
    }
  }
}
```

Capabilities default to **`auto`**: `zip,blockchain,readonly` after `neozip-connect` reaches `phase: ready`, otherwise `zip,readonly`. Set `NEOZIP_MCP_CAPABILITIES` explicitly to override (e.g. `zip` for ZIP-only). See [docs/OPERATIONS.md](docs/OPERATIONS.md) for every tool and option.

Connection secrets use **machine-local encryption** in `~/.neozip/connection/`. Optionally set `NEOZIP_UNLOCK_PASSPHRASE` if you use a custom passphrase.

## Configuration

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `NEOZIP_MCP_CAPABILITIES` | `auto` | Tool groups: `zip`, `blockchain`, `readonly`, `account`, `wiki`, `prune`, or `auto` (default). `auto` → `zip,blockchain,readonly` when connect is `phase: ready` with a valid token; otherwise `zip,readonly` |
| `NEOZIP_MCP_REQUIRE_ACCOUNT` | on when `account` or `blockchain` cap | Exit at startup if connection not `phase: ready` or token expired (`false` to disable) |
| `NEOZIP_UNLOCK_PASSPHRASE` | machine-local key | Optional custom passphrase for `~/.neozip/connection/` (default: hostname + username on this machine) |
| `NEOZIP_MCP_STARTUP_SUMMARY` | on | Log wallet/account summary to stderr on start |
| `NEOZIP_MCP_SANDBOX_PATHS` | cwd, home | Comma-separated allowed directories |
| `NEOZIP_MCP_RATE_LIMIT` | `60` | Requests per minute (ZIP tools) |
| `NEOZIP_MCP_BLOCKCHAIN_RATE_LIMIT` | `10` | Requests per minute (blockchain tools) |
| `NEOZIP_MCP_MAX_FILE_SIZE` | `524288000` | Max file size in bytes (500 MB) |
| `NEOZIP_MCP_MAX_ENTRIES` | `10000` | Max ZIP entries |
| `NEOZIP_MCP_TIMEOUT` | `300` | Operation timeout in seconds |
| `NEOZIP_MCP_DEFAULT_MAX_CHARS` | `10000` | Default read size for `read_entry` |
| `NEOZIP_MCP_MAX_READ_CHARS` | `100000` | Hard cap on `read_entry` output |
| `NEOZIP_MCP_GREP_MAX_MATCHES` | `100` | Default max matches for `grep_entries` |
| `NEOZIP_MCP_GREP_MAX_SNIPPET_CHARS` | `200` | Max snippet length per grep match |
| `NEOZIP_MCP_GREP_MAX_FILE_BYTES` | `1048576` | Skip grepping entries larger than this (bytes) |
| `NEOZIP_MCP_WIKI_ALLOW_ORIGIN_FETCH` | off | Allow `wiki_origin` with `fetch: true` to download originals |
| `NEOZIP_MCP_API_KEY` | -- | Optional API key for access control |
| `NEOZIP_NETWORK` | connection `defaultNetwork` (origin default) | Session override for tokenize/mint; clamped to the Token Service origin allowlist (testnet → Sepolia only; production → Mainnet only; local → both) |
| `NEOZIP_TOKEN_SERVICE_INFO_URL` | `{profile URL}/info` | Link shown when Token Service setup is required |
| `NEOZIP_IDENTITY_PRIVATE_KEY_HEX` | -- | Optional X25519 private key (hex) for opening recipient-encrypted archives (MCP env only) |

Token Service email, access token, wallet key, and service URL come from **`neozip-connect`** (`~/.neozip/connection/`), not MCP env or NeoZip Desktop `wallet.json`.

## Troubleshooting

**Install hangs or never finishes (`npm i neozip-mcp`):**

- Do not run a plain local install from the npm sidebar command.
- Do not run `npm i neozip-mcp` inside the **neozip-mcp source repository** (same package name as the project).
- Use: `npm install -g neozip-mcp`

**`neozip-mcp`: command not found after install:**

```bash
npm config get prefix
export PATH="$(npm config get prefix)/bin:$PATH"
which neozip-mcp
```

**`No matching version found`:**

- Install with `@latest` or `@2.0.0` (2.0.0 is published as `latest`).

## Documentation

The following documentation is included with this package:

- **[README.md](README.md)** — Installation, MCP host setup, configuration
- **[DOCUMENTATION.md](DOCUMENTATION.md)** — Documentation index
- **[CHANGELOG.md](CHANGELOG.md)** — Version history
- **[SECURITY.md](SECURITY.md)** — Security considerations
- **[docs/OPERATIONS.md](docs/OPERATIONS.md)** — Full MCP tool reference

## Publishing (npm)

The published tarball includes **`dist/`**, **`docs/`**, **`README.md`**, **`LICENSE`**, **`CHANGELOG.md`**, **`DOCUMENTATION.md`**, and **`SECURITY.md`** only. Preview with **`pnpm pack:dry-run`**.

Maintainers: see [RELEASING.md](https://github.com/NeoWareInc/neozip/blob/main/docs/RELEASING.md) in the NeoZip monorepo.

## Contributing

We welcome feedback and bug reports:

1. **Report issues:** [GitHub Issues](https://github.com/NeoWareInc/neozip-support/issues) or [support@neozip.io](mailto:support@neozip.io)
2. **Test and provide feedback:** Help us improve by testing in your MCP host

## License

MIT. See [LICENSE](LICENSE). Source: [NeoWareInc/neozip](https://github.com/NeoWareInc/neozip/tree/main/packages/neozip-mcp).

## Support

- **GitHub Issues:** [NeoWareInc/neozip-support](https://github.com/NeoWareInc/neozip-support/issues)
- **Email:** [support@neozip.io](mailto:support@neozip.io)
- **Documentation:** [DOCUMENTATION.md](DOCUMENTATION.md)
