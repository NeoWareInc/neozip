# Changelog

## 2.1.2

### Patch Changes

- 4d92ab2: Keep MCP Registry metadata and install notes aligned with the published package version.
- c465dac: Add the MCP Registry name so hosts can discover the published server.

## 2.1.1

### Patch Changes

- c2233e9: Publish every tool's parameters again.

  - Upgrade zod from 3 to 4 and require `@prefecthq/fastmcp-ts` 1.21 or later. With zod 3, the server library could not convert the tool schemas and sent an empty one for every tool, so clients could not see any parameter name or type.
  - zod 3 is no longer installed, which removes its known memory exhaustion problem on oversized input.

## 2.1.0

### Minor Changes

- 4587ea8: Match NeoZip Application Note 1.0.

  - Upgrading a timestamp removes the pending `TS-SUBMIT.NZIP`. Adding a timestamp or token removes the sidecars it replaces and updates the manifest profiles.
  - Timestamping an archive that already has a confirmed timestamp or token for the same content is refused, because it would remove that proof.
  - Timestamp metadata records the timestamp registry address, never the NFT contract address.
  - `META-INF/ACCESS.NZIP` is found whatever its letter case. Two entries that match are an error.
  - An archive with method 208 or 209 entries but no valid `META-INF/PRUNE.NZIP` gives a clear error.
  - The `wiki_*` tools say when a package has two manifests, instead of calling it "not a ZipWiki package".

### Patch Changes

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

Release notes for [neozip-mcp](https://www.npmjs.com/package/neozip-mcp).

## Unreleased

## 1.99.0 (2026-12-13)

- **Release line aligned with NeoZip CLI 1.99.0.** Drops the beta badge and `@beta`
  install channel. Publish as **`latest`**. Requires **neozip-prune ^1.0.0**.
- **neozip-prune 1.0 GA.** Default `prune_create` writes manifest **v3** /
  `matchMode` **0x04** (solid unpack) and **part-prunes PDF stream bodies**.
  New options: `pdf`, `unpack`, `threads`, `maxMemberMb`, `maxInflatedMb`
  (`options.pdf: false` stores PDFs whole; `options.unpack: false` is PART_CRC32
  / manifest v1). `prune_info` reports `matchMode`.
- **Corpus tests.** `pnpm test:corpus` (`test/scripts/prune-corpus.ts`) runs
  NeoZipCorpus regression through the MCP handlers, same gates as
  `neozip-cli` `pnpm test:corpus` (exit 2 if `~/NeoZipCorpus` is missing).

## 0.9.6-beta (2026-11-29)

- **Blockchain on pruned archives (beta).** Pruned `.nzip` archives can now be
  timestamped and tokenized like regular archives, using neozip-prune 0.6.0
  (`neozip-prune/blockchain`) and the same routines as `neozip prune create -ts`
  / `-b` in NeoZip CLI 1.98.0. The archive Merkle root is the standard APPNOTE v1
  root over each file's rebuilt bytes, so it equals the root of a regular ZIP
  of the same files; `info` and `list` now report it for pruned archives (they
  reported none before). Proof sidecars (`META-INF/TS-SUBMIT.NZIP`,
  `TIMESTAMP.NZIP`, `TOKEN.NZIP`) are appended in place: nothing is
  recompressed and there is no archive size limit.
  - `prune_create` gains `options.timestamp`, `options.tokenize`,
    `options.tokenMode` (`default` reuses a token the wallet already owns for the
    root, else mints; `mint` always mints), `options.recipientEmail`,
    `options.serverUrl` and `options.network`. `timestamp` and `tokenize` are
    exclusive. A bad network or missing `neozip-connect` setup fails **before**
    the archive is written; if only the proof fails afterwards the error says the
    archive was kept. The result includes a `proof` object.
  - `stamp` and `upgrade_timestamped` accept pruned archives (previously `stamp`
    refused them). `upgrade_timestamped` writes a new file and leaves no output
    when the batch is not confirmed yet.
  - `mint` accepts `input` (a pruned archive with a confirmed timestamp) plus
    `output` and `options.overwrite`: it mints a TimestampProofNFT and writes a
    copy with `META-INF/TOKEN.NZIP` (default `<name>-nft.nzip`). `merkleRoot` is
    now optional; pass exactly one of `merkleRoot` / `input`.
  - `verify` handles pruned archives and, for them, also accepts timestamp proofs.
    `test` and `info` report the proof status; a proof made for other content is
    reported as a mismatch (`FAILED`).
  - `prune_info` reports the proof the archive carries (offline check; `verify`
    asks the Token Service / chain).
- **neozip-prune 0.6.0** (was 0.5.0). No wire-format change: archives from 0.9.5-beta
  still read, test and extract.
- Tests: pruned-archive Merkle root equals a standard ZIP's root; the full
  timestamp -> upgrade -> online verify chain runs against a local mock Token
  Service. New samples `pnpm test:prune:sample:timestamp` / `:token` (live,
  need `neozip-connect`). Host prompts added to `test/mcp-host-commands.md`.

## 0.9.5-beta (2026-11-22)

- **neozip-prune 0.5.0.** Pruned archives use the 0.5.0 format: shared parts
  are method 209 (`PruneItem` in `list` / `info`) and each pruned entry names
  its real codec in Extra Field `0x034E`. **Breaking:** archives created by
  0.9.0-beta (neozip-prune 0.1.0) cannot be read; extract them with 0.9.0-beta
  and run `prune_create` again.
- **PDF pruning disabled.** `prune_analyze` and `prune_create` store PDFs whole
  (`mode: "plain"`, reason `PDF pruning is off`) until PDF stream pruning is
  ready. Office document pruning is unchanged. Pruned archives that other
  NeoZip tools created with PDF parts can still be read and extracted.
- **SHA-256 kept.** `prune_create` still records each file's SHA-256 (neozip-prune
  now omits it by default), so `extract` / `test` check size, CRC-32 and SHA-256.
- `read_entry` on a `META-INF/PRUNE/ITEMS/` shared part now explains that it is
  not a user file.
- **Agent plugin (`plugins/neozip`).** Portable Agent Plugins package in-repo
  (Claude / Cursor / Grok Bot): launches `neozip-mcp@0.9.5-beta` via `npx`, ships
  archive + notarization skills and a Cursor rule. Marketplace index at
  `.cursor-plugin/marketplace.json`. See `plugins/neozip/README.md`.

## 0.9.0-beta (2026-11-15)

- **Pruned archives (beta).** New `prune_analyze`, `prune_create`, and
  `prune_info` tools use `neozip-prune` (same library as `neozip prune` in
  NeoZip CLI) to store parts shared across Office documents and PDFs once in a
  `.nzip`. `extract`, `test`, `read_entry`, `grep_entries`, `info`, `list`, and
  `zip://` resources rebuild method 208 entries with size / CRC-32 / SHA-256
  checks, but only when a valid `META-INF/PRUNE.NZIP` manifest is present;
  regular ZIP / NZIP / ZipWiki archives are unchanged. `stamp` refuses pruned
  archives. New `prune` capability group; `prune_analyze` / `prune_info` are
  also in `readonly`, all three in `zip`.
- **ZipWiki query tools.** New `wiki_open`, `wiki_search`, `wiki_query`,
  `wiki_read`, `wiki_extract`, `wiki_origin`, and `wiki_verify` query `.zipwiki`
  knowledge packages via `neozip-wiki` (same library as `neozip wiki` in
  NeoZip CLI). Paths are sandbox-validated; the default package is
  `wiki.zipwiki` in a sandbox root. ZipWiki handling applies only when the
  manifest declares the `"zipwiki"` profile; regular ZIP / NZIP archives keep
  using the existing tools unchanged. `wiki_origin` fetching is off unless
  `NEOZIP_MCP_WIKI_ALLOW_ORIGIN_FETCH=true`. New `wiki` capability group; read
  tools are also in `readonly`, all wiki tools in `zip`.
- **neozipkit / neozip-blockchain 1.6.3.** `neozip-blockchain/ots` is gone;
  archive Merkle roots now call `ZipkitNode.getMerkleRootAsync()` directly.
  Recipient encryption uses public `neozip-blockchain/encryption` and
  `neozip-blockchain/identity` (retired `@neowareinc/neozipkit-pro`).
  `switch-neozipkit.mjs` also switches `neozip-wiki` / `neozip-prune` and
  installs with `--ignore-workspace`.
- **Dual-era MCP 2026-07-28.** The stdio server now uses `@prefecthq/fastmcp-ts` so one process answers both the legacy `initialize` handshake (Claude Code / Cursor) and the stateless 2026-07-28 era (`server/discover` / `_meta`). Do not expect a modern-only server — mixed hosts would fail. Completions use empty `complete` callbacks instead of pinning MCP SDK 1.21.2.
- **Merkle v1 (APPNOTE §6).** Archive roots come from `getMerkleRootAsync()` (default v1). Verify uses `matchMerkleRoot` (v1 then v0). META-INF discovery is ASCII case-insensitive (`isMetaInfPath` / `findReservedMetaEntry`). HashCalculator-sorted digest trees from 0.8.x are neither APPNOTE v0 nor v1 — re-stamp or rely on v0 fallback when verifying older archives.
- **Token Service production and local.** `neozip-connect` wizard matches CLI: Testnet (Base Sepolia, free), Production (Base Mainnet, Stripe membership), Local (`localhost:14789`, Sepolia default, switchable to Mainnet), or Custom URL. Connection `defaultNetwork` is persisted from the origin; `NEOZIP_NETWORK` is a session override clamped to the origin allowlist.
- **Membership.** Production (and local sandbox) Token Service may return HTTP 402. Use `neozip-connect membership status | checkout | portal` in a terminal — MCP tools do not open Stripe Checkout. `stamp` / `mint` / `upgrade_timestamped` surface that guidance. `fund_wallet request` stays testnet-gated; production Base Mainnet funding is refused client-side.
- **Streaming I/O.** File/chunked create and extract, `extractToBuffer` for entry reads, ZipkitNode handles closed after use (avoids Node DEP0137). Zstd requires **Node.js >= 22.15**.
- **`neozip-connect settings`.** Change `defaultNetwork` / RPC after setup. Local origin may prompt to switch to Base Mainnet after `finish`.

## 0.8.0-beta.2 (2026-07-04)

- **neozipkit & neozip-blockchain 0.8.0.** Production dependencies updated to
  `neozipkit@^0.8.0` and `neozip-blockchain@^0.8.0` (npm), aligned with the
  latest NeoZip library releases.
- **Shared Token Service clients.** Account, funding, and identity HTTP clients
  now come from `neozip-blockchain@0.8.0` (`neozip-blockchain/token-service`)
  instead of a local duplicate, matching `neozip-cli`. Internal refactor with no
  user-facing behavioral change to existing tools.
- **Silent token refresh.** An expired Token Service access token is now renewed
  automatically via a local Data Wallet signature (SIWE-style wallet-login) when
  a wallet is configured. Startup no longer hard-fails on an expired token that
  can be silently renewed, and Bearer tools (`stamp`, `upgrade_timestamped`,
  `identity_status`, blockchain verification) refresh best-effort before running.
- **New gated `fund_wallet` tool.** Request a small native-gas grant for the
  Data Wallet from the Token Service. `action: policy | status | request`
  (default `status`); `policy`/`status` are read-only. The `request` action is
  deliberately gated so an agent cannot spend by accident: it requires
  `NEOZIP_MCP_ALLOW_FUNDING=1`, `confirm: true`, and a testnet chain (override
  with `NEOZIP_MCP_ALLOW_MAINNET_FUNDING=1`). The recipient is the account's own
  primary Data Wallet, chosen server-side and not redirectable. `wallet_info`
  and `mint` now surface a low-balance hint pointing at this tool (no
  auto-funding).
- **`neozip-connect fund`** subcommand (`policy|status|request`, testnet-default)
  for human parity with the MCP tool.

## 0.1.0-beta.1 (2026-06-28)

Documentation fix: clarify that npmjs.com shows `npm i neozip-mcp` but the correct install is **`npm install -g neozip-mcp@beta`**. Workspace setup examples now use `$(npm root -g)/neozip-mcp` instead of `node_modules/neozip-mcp/`.

## 0.1.0-beta (2026-06-26)

First npm release (**beta**).

- MCP stdio server with ZIP tools (`compress`, `extract`, `list`, `info`, `test`, `read_entry`, `search_entries`, `grep_entries`) and `zip://` resources
- Blockchain notarization tools (`stamp`, `mint`, `verify`, `upgrade_timestamped`, `wallet_info`)
- NeoZip Token Service integration via **`neozip-connect`** CLI and account tools
- Recipient encryption (Token Service X25519) bundled at build time — no GitHub Packages install required at runtime
- Path sandboxing, capability scoping, rate limiting, and resource limits
- Shipped docs, Claude Code install guides, and example agent skills under `docs/examples/claude/skills/`

See [README.md](README.md) and [docs/OPERATIONS.md](docs/OPERATIONS.md) for setup and tool reference.
