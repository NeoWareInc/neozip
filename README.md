# NeoZip

Open source tooling that brings ZIP files into the AI era, with Merkle-tree integrity, blockchain timestamping and tokenization, AI-ready archives, and cross-document deduplication. NeoZip archives stay ZIP files: NeoZip adds its metadata through standard ZIP extension points, and a legacy mode writes plain deflate archives that stock `unzip` can read.

This repository is a pnpm monorepo. Each package versions and publishes independently.

- **Specification:** [`NEOZIP_APPNOTE.md`](NEOZIP_APPNOTE.md) is the NeoZip Application Note (1.0.0, the first open-source revision).
- **Why NeoZip:** [`WHY_NEOZIP.md`](WHY_NEOZIP.md) explains the problems with plain ZIP and how the project addresses them.
- **License:** MIT. See [`LICENSE`](LICENSE).
- **Requirements:** Node.js 22.15 or later (native zstd) and pnpm 10.

## Packages

| Package | Version | What it is |
| --- | --- | --- |
| [`neozipkit`](packages/neozipkit) | 1.6.4 | ZIP creation, compression (Deflate, Zstandard, Store), Zip64, encryption (ZIP legacy, NeoEncrypt AES-256, WinZip AES) and Merkle hashing for Node.js and the browser. The foundation for everything else. |
| [`neozip-blockchain`](packages/neozip-blockchain) | 1.6.4 | Companion to `neozipkit`: Token Service timestamping, NFT minting and verification, wallet management and recipient-based encryption. |
| [`neozip-prune`](packages/neozip-prune) | 1.0.1 | Archives that store parts shared across Office documents and PDFs once, and rebuild every original byte for byte. |
| [`neozip-wiki`](packages/neozip-wiki) | 0.1.1 | Create, search, read and verify `.zipwiki` knowledge packages (a ZIP holding documents, parsed markdown and Open Knowledge Format cards). |
| [`neozip-connect-core`](packages/neozip-connect-core) | 0.1.0 | Shared NeoZip Connect account, connection store and Token Service onboarding used by the CLI and the MCP server. |
| [`neozip-cli`](packages/neozip-cli) | 2.0.0 | The `neozip` command (plus the deprecated `neounzip` and `neolist` wrappers): create, extract, list, test, prune, benchmark, wiki and blockchain operations. |
| [`neozip-mcp`](packages/neozip-mcp) | 2.0.0 | MCP server and `neozip-connect` setup wizard that give AI agents ZIP, notarization, pruning and wiki tools over stdio. |
| [`neozip-test-kit`](packages/neozip-test-kit) | private | Shared Vitest preset, fixtures, temp-dir and environment isolation, Token Service stub, and CLI runner used by every package's tests. Never published. |

How they fit together:

```
neozipkit            ← neozip-blockchain, neozip-prune, neozip-wiki
neozip-blockchain    ← neozip-prune (optional peer), neozip-connect-core
neozip-connect-core  ← neozip-cli, neozip-mcp
neozip-prune, neozip-wiki, neozip-blockchain, neozipkit  ← neozip-cli, neozip-mcp
```

Read `A ← B` as "B depends on A". Libraries sit at the bottom, and the two applications (`neozip-cli`, `neozip-mcp`) sit on top.

## Quick start

Use the published tools without cloning:

```bash
# Command line
npm install -g neozip-cli
neozip -h

# MCP server for AI agents (Claude Code, Cursor, other MCP hosts)
npx neozip-mcp
npx neozip-connect          # one-time account setup, only needed for blockchain features

# As a library
npm install neozipkit
```

Or use the plugin, which bundles the MCP server with rules and skills: [`plugins/neozip`](plugins/neozip). Marketplace manifests live in [`.cursor-plugin/`](.cursor-plugin) and [`.claude-plugin/`](.claude-plugin). Gemini CLI uses the root [`gemini-extension.json`](gemini-extension.json). Antigravity uses [`.antigravity-plugin/plugin.json`](.antigravity-plugin/plugin.json). Codex uses [`.agents/plugins/marketplace.json`](.agents/plugins/marketplace.json). VS Code, GitHub Copilot, and Devin Desktop / Windsurf install notes are in [`llms-install.md`](llms-install.md). Agent install notes for Cline and other MCP hosts are in the same file.

## Working in this repository

```bash
corepack enable
pnpm install
pnpm build            # builds every package in dependency order
pnpm test             # unit + integration tests for every package
pnpm typecheck
pnpm lint
```

Run a single package with a filter, for example `pnpm --filter neozip-cli test`.

## Testing

Every package uses [Vitest](https://vitest.dev) with the same script names, a shared preset from `neozip-test-kit`, and a shared corpus of test files. The full guide, including how to write tests, is in [`docs/TESTING.md`](docs/TESTING.md).

| Script | Runs |
| --- | --- |
| `pnpm test` | Unit and integration tests. Offline and fast. This is the default. |
| `pnpm test:unit` | Unit tests only. |
| `pnpm test:e2e` | End-to-end tests against the built binaries and examples. Needs `pnpm build` first. |
| `pnpm test:corpus` | Regression gates over the large external corpus. Skipped with a warning when a set is missing. |
| `pnpm test:network` | Opt-in tests that hit the Token Service or a chain RPC. Needs `neozip-connect` set up. |
| `pnpm test:coverage` | Everything in the default tier, with v8 coverage in `coverage/`. |

Test data:

- [`test-corpus/`](test-corpus) holds the small shared files that are committed (sample corpus, Info-ZIP interop archives, Office and PDF samples, ZipWiki golden files). `MANIFEST.json` records the SHA-256 and size of every file, and `pnpm test` verifies it first.
- Large public corpora are not stored in git. [`test-corpus/external/MANIFEST.json`](test-corpus/external) describes them, and `pnpm corpus:verify`, `corpus:list`, `corpus:fetch` and `corpus:snapshot` manage them. By default they live in `~/NeoZipCorpus`; set `NEOZIP_CORPUS_DIR` to move them.
- Tests must never use your real NeoZip account, wallet or keys. The kit's `isolateNeozipEnv()` points all NeoZip state at a temp directory.

## Releasing

Releases use [Changesets](https://github.com/changesets/changesets) with independent versions and come from `main` only. Run `pnpm changeset` with every user-visible change. The release flow, npm provenance, and the plugin version pins are in [`docs/RELEASING.md`](docs/RELEASING.md).

## Security

- CI scans the full git history with [gitleaks](https://github.com/gitleaks/gitleaks) using [`.gitleaks.toml`](.gitleaks.toml).
- Never commit `.env*` files, wallet or key files, or Token Service credentials. Examples use `.env.sample` files with placeholders only.
- Report vulnerabilities to [support@neozip.io](mailto:support@neozip.io) rather than opening a public issue.

## Repository layout

```
packages/        the eight packages above
plugins/neozip/  Cursor / Claude plugin: MCP launcher, rules, skills
test-corpus/     shared test files and manifests
scripts/         repo tooling (corpus manifest, plugin checks, bin smoke test)
docs/            releasing, testing, APPNOTE 1.0 readiness
NEOZIP_APPNOTE.md  the NeoZip format specification
```
