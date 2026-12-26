# Changelog

## 2.0.1

### Patch Changes

- 4587ea8: Match NeoZip Application Note 1.0.

  - `neozip -b` writes `META-INF/TOKEN.NZIP` instead of the old name `NZIP.TOKEN`, with an ISO 8601 `mintedAt`, the owner, the block number and the creation time.
  - `neounzip` can verify the token or timestamp of a pruned archive.
  - Upgraded timestamps record `confirmedAt`.
  - `neounzip` and `neolist` name the encryption of an entry: `NeoEncrypt AES-256`, `WinZip AES-256` or `PKZIP`. NeoEncrypt entries were shown as `PKZIP`.

- 6298f40: Fix data loss when changing archives.

  - `neozip -0` stores files larger than 512 KB instead of writing them empty (fixed in neozipkit).
  - `neozip -d` leaves a valid archive. It copies the remaining entries as they are, encrypted ones included, and keeps the archive comment. Before, no remaining file could be extracted.
  - `neozip -u` and `-f` keep the entries they do not update, skip files that are not newer, and `-f` no longer adds files.
  - `neozip -m` deletes only files that were written to the archive, not files that `-x`, `-u` or `-f` skipped.
  - `-u`, `-f` and `-d` stop with an error when the archive cannot be read or is pruned, instead of replacing it.
  - Timestamps and tokens are removed when the content changes, because they no longer match it.

- Updated dependencies [4587ea8]
- Updated dependencies [433e709]
- Updated dependencies [dfb21a3]
- Updated dependencies [6bc4921]
  - neozip-blockchain@2.0.0
  - neozip-prune@2.0.0
  - neozip-wiki@1.0.0
  - neozipkit@1.7.0
  - neozip-connect-core@0.1.1

## 2.0.0

### Major Changes

- 2a40529: Open-source launch from NeoWareInc/neozip. The 1.95 CLI already carried the command-surface breaks; 2.0.0 marks the move of the source to this repository. neozip-mcp is MIT. Both apps depend on the published neozip-connect-core package. This is not a new command break.

### Patch Changes

- 2a40529: Integrity checks are now enforced. `ZipReaderNode`, `ZipReaderBrowser` and neozip-wiki check an entry's SHA-256 when it has one, and its CRC-32 only when it does not, matching extraction. In neozip-wiki, `VerifyPayloadResult.crcOk` is absent when CRC-32 was not checked. `neozip extract` and `neozip test` exit with status 87 when an archive no longer matches its timestamp or token, and extract refuses before writing (`--skip-blockchain` overrides). Extract exits with status 1 when any entry fails, instead of 0. Directory entries are no longer Merkle leaves; proofs that included them still verify. Creating, stamping and overwriting files now works when the temp directory is on another disk.
- c1aff39: Large results piped from `neozip prune`, `neozip wiki`, `neozip benchmark`, `neozip --dry-run`, `neounzip`, and `neolist` are no longer cut off at 8 KiB. The commands now flush stdout before they exit.
- Updated dependencies [2a40529]
- Updated dependencies [2a40529]
- Updated dependencies [2a40529]
- Updated dependencies [2a40529]
- Updated dependencies [2a40529]
  - neozip-connect-core@0.1.0
  - neozipkit@1.6.4
  - neozip-blockchain@1.6.4
  - neozip-wiki@0.1.1
  - neozip-prune@1.0.1

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

**Release notes** for each version are documented here (not in a separate “what’s new” file).

## [Unreleased]

## [1.99.0] - 2026-12-13

### Summary

NeoZip CLI **1.99.0** (2.0 command surface). **neozip-prune 1.0 GA**: default create writes manifest v3 / `matchMode` `0x04` (`UNPACKED_SOLID` solid pack), PDF stream pruning and broader ZIP containers (ODF/EPUB/JAR/APK/CRX). Application Note **0.6.0**. Prune is no longer labeled beta. Publish on npm as **`latest`** (not a beta tag).

### Added

- **Create knobs for prune 1.0:** `--pdf` / `--no-pdf`, `--unpack` / `--no-unpack`, `--threads`, `--max-member-mb`, `--max-inflated-mb`; `--params` keys `pdf`, `unpack`, `threads`, `maxMemberMb`, `maxInflatedMb`, `walletKey`. Create progress on stderr; extract/verify accept entry name filters (`filePatterns` / trailing positionals).
- **`pnpm test:corpus`** (`scripts/prune-corpus.mjs`) — NeoZipCorpus regression via `neozip prune create` / `verify` (exit 2 if corpus missing).
- **APPNOTE 0.6.0** — normative `UNPACKED_SOLID` (`0x04`), NZP1 v3 kinds, `FLAG_SKELETON_CHUNKED`; `FLATE_PACK` (`0x03`) legacy read-only.

### Changed

- Requires **neozip-prune ^1.0.0**.
- `neozip benchmark` uses library defaults (PDF + unpack on).
- Agent create/info JSON drops per-part rebuild tables (`restoredParts` → `restoredPartCount`) and binary `reconBlob` / flate digests so stdout stays within spawn buffers.
- Prune samples and tests use Florida Laws fixtures and assert v3 / `matchMode` 4; `--no-unpack` yields manifest v1.
- Docs/skills: prune is GA (no beta label); `neozip extract` / `neozip test` auto-rebuild pruned archives.

## [1.98.0] - 2026-11-29

### Summary

NeoZip CLI **1.98.0** (2.0 command surface). **Timestamped and tokenized pruned archives**: `neozip prune create` takes the same blockchain flags as `neozip`, and pruned archives can be verified, upgraded and minted like regular `.nzip` files. Requires **neozip-prune 0.6.0**. Adds **`neozip test`** (integrity check without extracting). Publish on npm as **`latest`** (not a beta tag).

### Added

- **Timestamp and tokenize pruned archives.** `neozip prune create -ts` submits the archive Merkle root to the Token Service (`META-INF/TS-SUBMIT.NZIP`), and `-b` mints a token from your wallet (`META-INF/TOKEN.NZIP`), with the same flags as `neozip`: `-bd` / `-bm` (reuse a token you own vs. always mint; without either an existing token is offered), `-n/--network`, `-w/--wallet-key`, `--non-interactive`, and the `blockchain` / `blockchainTokenService` / `blockchainDefault` / `blockchainMint` `--params` keys (`--timestamp` / `--tokenize` stay as aliases). An unknown network or missing `neozip connect` setup fails (exit 10) before the archive is written. The root is the standard v1 root over each file's rebuilt bytes, so it equals the root of a standard ZIP of the same files. Proof sidecars are appended in place (no recompression, no archive size limit). `neozip upgrade`, `neozip mint` and `neounzip` Token Service verification now accept pruned archives, and `neozip prune verify` reports the proof (`--online` asks the server; a mismatch exits 2).
- **`neozip test <archive>`** — `unzip -t` style integrity check that writes nothing: one `OK` line per file and a short summary (`No errors detected in compressed data of X (N files tested).`). Works on plain and pruned archives and also reports the Token Service proof. Same as `neozip extract -t`.
- **Prune examples and tests use real documents.** The first three Florida Laws 2025 chapters (Word-saved DOCX, `tests/fixtures/florida-laws/`) replace the synthetic fixtures in `pnpm prune:sample`, `test:cli2` and `test:prune-proofs`. `pnpm prune:sample:timestamp` adds a Token Service example: `prune create -ts` -> `prune verify` -> `test`, then `neozip upgrade` once the batch confirms.
- **Proof checks in the pruned-archive tests**: a token sidecar replaces a pending timestamp and verifies offline, and a proof from a different archive reports a Merkle mismatch.

### Changed

- Requires **neozip-prune 0.6.0** (`neozip-prune/blockchain`).

## [1.97.0] - 2026-11-22

### Summary

NeoZip CLI **1.97.0** (2.0 command surface). Ships **neozip-prune 0.5.0** wire format (methods `0xD0` / `0xD1`, Extra Field `0x034E`), Application Note **0.5.0**, plain `neozip extract` rebuild of pruned entries, and the **`neozip benchmark`** command. Published on npm as **`latest`** (not a beta tag).

### Added

- **`neozip benchmark [run|prune]`** — size and speed. `run` measures deflate, zstd, and prune. `prune` compares plain zstd vs a pruned archive and reports Office part bytes that would be stored once. Scripts: `pnpm bench:compression`, `scripts/compression-bench.mjs`.
- Application Note **0.5.0** (`NEOZIP_APPNOTE.md`): normative part pruning (§9.1.2), Extra Field `0x034E` (§7.1.2), methods 208/209.

### Changed

- **`neozip-prune` → `^0.5.0` (npm).** Method **208 (`0xD0`) PRUNE** document entries and **209 (`0xD1`) PRUNE-ITEM** shared parts; Extra Field **`0x034E`** required on both (real codec). PDF streams remain stored whole under the normative `PART_CRC32` path. File SHA-256 only with `--sha256` or `--merkle`.
- **`neozip extract` / `extract -t`** detect method `0xD0` and rebuild via neozip-prune (no separate `prune extract` required for restore). Method `0xD1` is not extracted as a user file. `neozip prune extract` remains available.
- List output labels Prune / Prune-item and reads `0x034E` for the payload codec.
- Dependency cleanup: dropped unused direct deps (`pako`, `inquirer`, `moment`, `moment-timezone`, `uuid`, `web3`); moved `ts-node` / `typescript` to `devDependencies`.

### Notes

- Install: `npm install -g neozip-cli`.
- Stock `unzip` still refuses methods `0xD0` / `0xD1`.

## [1.96.0] - 2026-11-15

### Summary

Release version of the NeoZip CLI **1.96 beta** (2.0 command surface). Same feature set as [1.95.0](#1950---2026-11-15): unified `neozip` multi-command CLI, Token Service path, and beta commands `neozip prune` / `neozip wiki`. Published on npm as a release version (`latest` and `beta` both point here) so `npm install -g neozip-cli` installs this line.

### Notes

- No functional changes vs 1.95.0; version bump for the public release tag line.
- Install: `npm install -g neozip-cli` or `npm install -g neozip-cli@beta`.

## [1.95.0] - 2026-11-15

### Summary

Beta release of the NeoZip CLI 2.0 command surface. Unified multi-command `neozip` CLI: create remains the default; `extract`/`unzip` and `list`/`ls` are first-class subcommands. `neounzip` / `neolist` stay as deprecated wrappers. OpenTimestamps create is removed from the primary path; OTS recognition remains only on deprecated `neounzip`. Libraries: neozipkit / neozip-blockchain **^1.6.3**, neozip-prune / neozip-wiki **^0.1.0**.

Two new commands ship as **beta**: `neozip prune` and `neozip wiki`. Their flags and JSON shapes may change before 2.0.

### Added (beta)

- **`neozip prune`** — archives that store parts shared across Office documents (`.docx`, `.xlsx`, `.pptx`, ODF, epub, zip) and PDFs once, and rebuild every original byte-for-byte. Built on the `neozip-prune` library.
  - Verbs: `analyze` (dry-run report of shared parts by type), `create`, `extract`, `verify` (rebuild and check without writing), `info` (Pruned Data Table and per-entry restored parts).
  - Shared parts are matched by part type and CRC-32 and confirmed by SHA-256. Each document is stored as an `NZP1` entry (method `0xD0`) with its SHA-256 in Extra Field `0x014E`; shared parts live under `META-INF/PRUNE/ITEMS/`, and `META-INF/PRUNE.NZIP` holds the Pruned Data Table.
  - Every restored file is checked against its recorded size, CRC-32 and SHA-256. `create` verifies the archive before it replaces the output path (`--no-verify` skips this).
  - Agent surface: `--format json`, `--params` (`level`, `verify`, `exdir`, `dryRun`, `quiet`), `--json` (`archive`, `files`), `--dry-run` on `create` and `extract`, and `neozip schema prune`.
  - Exit codes: `0` success, `1` prune error, `2` integrity failure, `10` parameter error, `18` archive not found (`PRUNE_EXIT_CODES` in `src/exit-codes.ts`).
  - Stock `unzip` lists pruned archives but refuses method `0xD0` entries rather than writing wrong data.
  - Sample: `pnpm prune:sample` (`scripts/prune-sample.mjs`) runs every verb on generated documents and byte-compares the restored files.
- **`neozip wiki`** / **`neozip zipwiki`** — query `.zipwiki` knowledge packages (`open`, `search`, `query`, `read`, `extract`, `origin`) via the `neozip-wiki` library.

### Migration

- Prefer `neozip extract` / `neozip list` over `neounzip` / `neolist`.
- Replace `-ots` / `--opentimestamp` create with Token Service: `neozip -ts` (requires `neozip connect`).
- Agents: `neozip schema extract|list`; `neozip list --format json` uses `{ "ok": true, … }`. Deprecated `neolist -j` keeps the legacy listing shape.
- Dual upgrade names unchanged: `neozip upgrade` = Token Service confirm; `neozip --upgrade` = tokenization prep on create.

### Breaking

- Removed OpenTimestamps create (`-ots` / `--opentimestamp`) from `neozip`; unknown option / hard error.
- `neozip extract` does not verify or upgrade OTS sidecars (redirect message → `neounzip` or Token Service).
- Dropped direct `opentimestamps` and unused `commander` dependencies.
- Version **1.95.0** (beta of 2.0); linked kits **1.6.3** (OTS library export removed — verify/upgrade APIs unavailable).

### Deprecated

- `neounzip` / `neolist` binaries emit a stderr deprecation notice (suppressed under `--format json` / `-q`).
- OTS flags on `neounzip` (`--ots-auto-upgrade` / `--ots-skip-upgrade`) are no-ops when library APIs are absent.
- Exit codes 27/28 (OTS create) unused on the primary create path; 89 retained for wrapper compatibility.

### Security / dependencies

- `neozipkit` / `neozip-blockchain` → `^1.6.3`.
- `neozip-prune` / `neozip-wiki` → `^0.1.0` (npm; proprietary compiled packages).
- `uuid` → `^11.1.1` (bounds-check advisory); `esbuild` → `^0.28.1`; `moment-timezone` → `^0.6.6`; `minimatch` patch bump.
- Deferred major upgrades of chalk / ora / inquirer / typescript (CommonJS / ts-node risk).

## [1.0.0] - 2026-08-14

First **stable** (non-beta) release. Install with `npm install -g neozip-cli` (the `latest` tag; `@beta` is no longer required).

### Added

- **Token Service hosts and networks** — production Token Service (`https://token-service.neozip.io`) defaults to Base Mainnet (8453 only); hosted testnet stays Base Sepolia (84532) and free. New connections write `defaultNetwork` from the origin. `--network` and `connect settings` reject chains the active origin does not support.
- `neozip connect membership [status|checkout|portal]` — $10/year Stripe membership for billed Token Services. Checkout uses **this connection’s origin**. Interactive `neozip connect` shows membership and the resolved network on the account status summary; after wallet finish it offers Checkout when membership is required and inactive.
- Interactive setup scripts: `pnpm setup` / `pnpm neozip-connect` (`scripts/connect-setup.js`), `pnpm neozip-membership`.
- **APPNOTE §6 Merkle (v1)** — mint / OTS / Token Service binds and `neounzip` verify use neozipkit **1.0.5** Merkle roots:
  - Content leaves from non-`META-INF/**` central-directory entries (not `manifest.json`).
  - **v1** (current): `SHA-256(0x00‖payload)` leaves, `SHA-256(0x01‖L‖R)` parents, odd-leaf promote unhashed.
  - **v0** legacy: bare `0x014E` digests + Bitcoin-style odd-leaf duplication; accepted on verify with a **legacy security** warning (§6.4).
  - Shared helpers in `src/archive/merkle.ts`; offline smoke test: `pnpm exec ts-node tests/scripts/test-merkle-appnote.ts`.
  - Prefer **streaming** `ZipkitNode.getMerkleRootAsync()` / dual-hash `merkleLeafV1`.
- `neolist --detect-legacy-zstd` scans archives for old WASM zstd frames.
- Token Service URL falls back to `TOKEN_SERVICE_NETWORK` / `getTokenServiceUrl()` when the connection store has no explicit server URL.

### Changed

- **`-ts` stamp `chainId`** follows `resolveNetwork()` (connection `defaultNetwork`), so a production connection stamps Base Mainnet.
- HTTP 402 membership guidance uses the active Token Service origin (`neozip connect membership checkout`), not a hardcoded production URL.
- `neozip connect fund` refuses Base Mainnet (8453); testnet grants only.
- Engine requirement raised to **Node.js >= 22.15** for native zstd.
- Linked `neozipkit` / `neozip-blockchain` to **1.0.5**.
- `neounzip -p` extracts file-based archives via `extractToBuffer` and treats extra positionals as file patterns, not a destination directory.
- Removed direct `@oneidentity/zstd-js` dependency; zstd uses Node native zlib streaming via neozipkit.
- Create/extract paths assert native zstd availability when method 93 is used.
- **`--in-memory` is a deprecated no-op** (always file/chunked streaming). Removed `BufferOutputWriter` / dual in-memory create path from `createZip.ts`.

### Documentation

- README, DOCUMENTATION, AGENTS, skills, and distribution guides updated for **v1.0.0** stable (no `@beta` / `@alpha` install). Origin→network table and membership commands in [docs/CONNECTION_CLI_PREFS.md](docs/CONNECTION_CLI_PREFS.md).

## [0.95.1] - 2026-07-07

### Documentation

- **[README.md](README.md)** — v0.95.1 release: expanded AI agent integration guide (CLI + JSON, Skills, neozip-mcp), NeoZip Token Service (`connect refresh`, `connect fund`), advanced-feature matrix, and agent workflow documentation.

## [0.95.0] - 2026-07-03

### Added

- **AI-agent support** — machine-readable mode across `neozip`, `neounzip`, and `neolist`:
  - `--format json` emits a single structured JSON object on stdout (`{ "ok": true, ... }` / `{ "ok": false, "error": { code, exitCode, message, nextCommand? } }`); human hints stay on stderr.
  - `--params '<JSON>'` (control options) and `--json '<JSON>'` (payload: archive + files/targets) input flags; both accept `-` to read from stdin. Explicit CLI flags override JSON input.
  - `neozip schema <neozip|neounzip|neolist|connect>` introspection command emits accepted fields, types, defaults, and exit codes.
  - `--dry-run` on `neozip`/`neounzip` resolves and prints the plan as JSON without writing.
  - Structured JSON errors mapped from `src/exit-codes.ts`, with `nextCommand` recovery hints (InfoZip-compatible exit codes preserved).
  - Input hardening: control-character/Unicode rejection on names and extraction dirs; zip-slip protection refuses entries that escape the extraction directory.
  - Agent docs and skills: [AGENTS.md](AGENTS.md) and [skills/](skills/) (`neozip-shared`, `neozip-create`, `neozip-extract`, `neozip-list`, `neozip-legacy`, `neozip-connect`).
- `neozip skills` — install bundled Agent Skills from the npm package: `path`, `list`, `install` (symlink into `~/.claude/skills` and/or `~/.cursor/skills`), and `pack` (ZIP per skill for Claude Cowork / claude.ai upload). Skills ship in the tarball under `skills/`.
- `neozip --legacy` — produce an InfoZip/PKZIP-compatible archive (forces deflate/store + PKZIP encryption, disables zstd and all blockchain extensions) readable by stock `unzip`. Combining `--legacy` with blockchain features is a parameter error.
- `neozip connect refresh` — renew an expired Token Service access token without disturbing the wallet/identity. Prefers a **silent wallet-signature login** (no email round-trip) when the Token Service supports it, and falls back to the email OTP flow otherwise. `connect status` now reports access-token expiry (`accessTokenExpired` / `accessTokenExpiresAt` in JSON; an "Access token" line in text).
- **Automatic token renewal for** `-ts` — before a Token Service timestamp, an expired access token is silently renewed via wallet signature when possible, so timestamping "just works" without a manual refresh.
- `neozip connect fund` — request native gas for the local Data Wallet from the Token Service funding API. Subactions: `request` (default; sends the policy-defined grant to your primary linked wallet), `status` (eligibility + recent grants), and `policy` (grant size/cooldown, no auth). Accepts `--network NAME` / `--chain ID` and `--json`; an expired access token is silently renewed via wallet signature first. The recipient is server-authoritative — the client cannot redirect funds. Wallet/insufficient-balance error messages across `-b`, `-ts`, `-ots`, and `--upgrade` now point to `neozip connect fund` (with the public faucet kept as a fallback).

### Changed

- **Token Service HTTP clients moved to** `neozip-blockchain` — the account-auth (email/code, magic link, silent wallet-login, phone OTP), funding, and wallet/identity-key HTTP clients now live in `neozip-blockchain/token-service` (v0.8.0) and are shared with NeoZip Desktop and MCP. The CLI keeps only the local orchestration that needs the wallet private key (`runWalletEnsureAndAttach` in `src/account/wallet-setup.ts`) and product-specific UX (token-expiry guidance in `src/connection/token-auth.ts`). No user-facing command behavior changes; the library emits generic auth errors and the CLI maps them to `neozip connect refresh` guidance.
- **Production dependencies** — `neozipkit` and `neozip-blockchain` updated to `^0.8.0` (npm).
- **Development workflow** — pnpm-only from source (`engines.pnpm` `>=10.0.0`); Yarn config removed. Use `pnpm install`, `pnpm build`, and `pnpm test`.

### Fixed

- **Blockchain tokenization (**`-b`**) blocked by an expired Token Service token** — `-b` and on-chain `mint` sign locally with the wallet key and never use the Token Service access token, but the readiness gate required a non-expired token for them. The gate now distinguishes on-chain abilities (wallet only) from Token Service abilities (`-ts`, which still require a current token), and expired-token errors now point to `neozip connect refresh`.
- `pack:dry-run` **script** — use `npm pack --dry-run` (pnpm has no `--dry-run` flag).

### Documentation

- **[README.md](README.md)** — updated for v0.95: NeoZip Token Service (`connect refresh`, `connect fund`, silent wallet-login renewal), AI agent integration guide (CLI + JSON, bundled Skills via `neozip skills install`, neozip-mcp), advanced-feature matrix for agents (encryption, compression, blockchain, legacy mode), and agent workflow (schema → dry-run → execute → recover via `nextCommand`).
- **[AGENTS.md](AGENTS.md)** — engagement rules for machine-readable I/O, schema introspection, dry-run, exit codes, and safety rails.
- **[skills/](skills/)** — six bundled Agent Skills (`neozip-shared`, `neozip-create`, `neozip-extract`, `neozip-list`, `neozip-connect`, `neozip-legacy`) with per-command guidance for autonomous agents.

## [0.90.0] - 2026-03-18

### Added

- `neozip connect` — Token Service account setup subcommand (status, register, verify, wallet, finish, migrate). Shares `~/.neozip/connection/` with NeoZip Desktop and MCP (`neozip-connect` from neozip-mcp).
- **Connection store bootstrap** — non-blocking startup read of active connection; gated operations (`-ts`, mint) require connect readiness with actionable guidance.

### Changed

- **Unified wallet** — all blockchain operations (`-b`, `-ts`, mint) use the connection store wallet (`secrets.enc`); `wallet.json` retired. `neozip init` is an alias for `neozip connect`. On-chain prefs (`defaultNetwork`, RPC, gas) live on `public.json`.
- **Token Service configuration** — URL, verified email, and access token are read **only** from the connection store (`~/.neozip/connection/`), not from `wallet.json`, env vars, or CLI flags.
- **Package manager** — development workflow uses pnpm (`packageManager: pnpm@10.12.1`); use `pnpm install` and `pnpm build` from source.

### Removed

- `~/.neozip/wallet.json` — migrate via `neozip connect migrate`; archived as `wallet.json.migrated`.
- `NEOZIP_WALLET_PASSKEY` as user-facing configuration (connection store only; `-w` remains for one-off overrides).
- `neozip verify-email` command and `npm run verify-email` script — use `neozip connect` instead.
- `--timestamp-email` flag and `wallet.json` `tokenService.timestampEmail` — configure via `neozip connect`.
- `TOKEN_SERVICE_URL`, `NEOZIP_TIMESTAMP_EMAIL` runtime env vars for Token Service operations.

### Added (encryption)

- **Full AES-256 encryption support** — create, list, and extract password-protected archives with WinZip-compatible AES-256 (default) or legacy PKZIP encryption.

#### Creating encrypted archives

- **AES-256 (default)** — use `-e` / `--encrypt` or `--aes256`.
  ```bash
  neozip -e secure.nzip file.txt
  neozip -e -P "mypassword" secure.nzip file.txt
  neozip --aes256 -P "mypassword" secure.nzip file.txt folder/
  ```
- **Legacy PKZIP** — use `--pkzip` or `--pkzip-encrypt` only for older-tool compatibility (weak; prefer AES-256 for sensitive data).
  ```bash
  neozip --pkzip -P "mypassword" legacy.nzip file.txt
  ```

#### Listing encrypted archives

- **neolist** lists contents; filenames are visible without a password. Encryption method (AES-256 or PKZIP) is shown where applicable. Extraction requires the password.

#### Extracting encrypted archives

- **neounzip** auto-detects AES-256 vs PKZIP. Use `-P` / `--password`.
  ```bash
  neounzip -P "mypassword" secure.nzip output/
  neounzip --in-memory -P "mypassword" secure.nzip output/
  ```
- Wrong password yields a clear error (e.g. bad password / decryption failed).

#### Compatibility

- **AES-256**: WinZip, 7-Zip, and other tools supporting ZIP AES extension (AE-2).
- **PKZIP** (ZipCrypto): create/extract legacy archives only.

#### Encryption options summary

| Command  | Option             | Effect                                            |
| -------- | ------------------ | ------------------------------------------------- |
| neozip   | `-e`, `--encrypt`  | AES-256 (default); prompt if no `-P`              |
| neozip   | `--aes256`         | Explicit AES-256                                  |
| neozip   | `--pkzip`          | Legacy PKZIP encryption                           |
| neozip   | `-P`, `--password` | Encryption password                               |
| neounzip | `-P`, `--password` | Decryption password (AES-256/PKZIP auto-detected) |
| neounzip | `--pkzip-decrypt`  | Force legacy PKZip 2.0 decryption                 |

See [README.md](README.md) and [DOCUMENTATION.md](DOCUMENTATION.md) for more examples.

### Changed

- **Dependencies**: `neozipkit` and `neozip-blockchain` updated to **^0.7.2** (latest).
- **Token service API**: imports migrated from `neozip-blockchain/zipstamp-server` to `neozip-blockchain/token-service`; `getZipStampServerUrl()` replaced by `getTokenServiceUrl()`. Configure the server with `TOKEN_SERVICE_URL` (see `env.example`).
- **ZipStamp → Token Service rename**: all user-facing "Zipstamp" terminology replaced with "Token Service"; `wallet.json` key `zipstamp.timestampEmail` removed in favor of `tokenService.timestampEmail`; CLI flags `--zipstamp-auto-upgrade` / `--zipstamp-skip-upgrade` replaced with `--token-service-auto-upgrade` / `--token-service-skip-upgrade`.

---

## [0.80.0] - 2026-03-04

### Added

- **Zipstamp (blockchain timestamping)**
  - Display Zipstamp server URL when submitting timestamp proof (configurable via `ZIPSTAMP_SERVER_URL`)
  - `neozip verify-email` command and npm script for Zipstamp email configuration
  - Post-mint summary after `neozip mint`: status, token ID, network, contract, transaction, block, and block timestamp (minted) in the same style as Zipstamp verification
- **Configuration**
  - `neozip config` and `neozip init` work when run via ts-node (fixed dynamic import resolution for `.ts` vs `.js`)

### Fixed

- `neozip config` / `neozip init` no longer fail with "Cannot find module './config/ConfigSetup.js'" when run via `pnpm neozip-config` or ts-node

---

## [0.70.0-alpha] - 2025-11-21

### ⚠️ Alpha Release Notice

This is the first alpha release of NeoZip CLI. This software is in early development and may contain bugs, incomplete features, or breaking changes. Use at your own risk.

### Added

#### Core Commands

- `neozip` - Create and manage ZIP archives
  - Multiple compression methods: Zstd (default), Deflate, Store
  - Compression levels 0-9
  - Recursive directory processing
  - Pattern-based file inclusion/exclusion
  - Archive and file comments
  - Update, freshen, move, and delete operations
- `neounzip` - Extract files from ZIP archives
  - Selective extraction with patterns
  - Archive integrity testing
  - Progress reporting
  - Overwrite control
- `neolist` - List archive contents
  - Multiple output formats (verbose, short, JSON, Unix-style)
  - Detailed metadata display

#### Compression & Encryption

- Zstd compression (default) with streaming support
- Deflate compression for maximum compatibility
- Store method for already-compressed files
- PKZIP legacy encryption support

#### Blockchain Features

- Archive tokenization (NFT creation) on Ethereum, Base and Arbitrum networks
- OpenTimestamp integration for Bitcoin blockchain timestamping
- Interactive wallet setup (`neozip init`)
- Configuration management (`neozip config`)

#### Advanced Features

- Symbolic and hard link handling
- File permission preservation
- Line ending conversion (CRLF/LF)
- Progress reporting
- ZIP64 support for large files

### Known Limitations

- **API Stability**: Command-line interface may change in future releases
- **Missing Features**: Archive repair, auto-convert, self-extracting archives, and pager support not yet implemented
- **Platform Testing**: Limited testing on Windows and some Linux distributions
- **Blockchain**: Requires wallet configuration; some RPC endpoints may timeout

### Documentation

- Comprehensive README with usage examples
- Distribution and NPM publishing guides
- Troubleshooting documentation

---

**For more information:**

- [README.md](README.md) - Usage guide and examples
- [WHY_NEOZIP.md](WHY_NEOZIP.md) - Project vision and use cases
- [Documentation Index](DOCUMENTATION.md) - Full documentation
