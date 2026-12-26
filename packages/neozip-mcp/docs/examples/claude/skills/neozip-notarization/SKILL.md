---
name: neozip-notarization
description: >-
  Blockchain timestamp, tokenize (NFT), verify, and recipient encryption for ZIP
  and .nzip archives via neozip-mcp MCP tools. Use when the user mentions tokenize,
  timestamp, notarize, stamp, mint, NFT, on-chain proof, blockchain verification,
  or encrypting an archive for specific recipients by email. Requires NeoZip
  Token Service / wallet setup via the neozip-connect CLI.
---

# NeoZip MCP — Notarization & Recipient Encryption

Use **neozip-mcp** MCP tools for blockchain notarization and recipient encryption of ZIP/.nzip archives. End users install the published npm package — do not read or search for neozip-mcp source code. For plain archive create/read/extract/search, use the **neozip-mcp** (archives) skill.

## Preflight — always run first

Before `compress` or `prune_create` with `options.timestamp` / `options.tokenize` (or `compress` with `options.recipientEmails`), or before `mint` / `stamp`:

1. Call `connect_status`.
2. If it is not `ready`, tell the user to run **`neozip-connect`** in a terminal and reload MCP. Do not guess wallet or Token Service credentials.
3. Production Token Service (Base Mainnet) also needs Stripe membership. If `stamp` / `mint` return HTTP 402 guidance, tell the user to run **`neozip-connect membership checkout`** in a terminal (never open Checkout from the agent).
4. Surface any `Error: …` text verbatim.

`mint`, `stamp`, and `verify` require the `blockchain` capability group, which is added automatically when connect is ready and capabilities are `auto`.

`timestamp` and `tokenize` are **mutually exclusive** on `compress` and `prune_create`. Prefer `tokenize: true` when a wallet is configured — tokenized archives provide on-chain proof and supersede the timestamp-only path.

## Tools

| Task | Tool |
|------|------|
| Timestamp + on-chain token at compress time | `compress` (`options.timestamp` / `options.tokenize`) |
| Encrypt for recipients at compress time | `compress` (`options.recipientEmails`) |
| Timestamp or tokenize a **pruned** archive at creation time | `prune_create` (`options.timestamp` / `options.tokenize`, `options.tokenMode`) |
| Submit existing archive's merkle root for timestamping (regular or pruned) | `stamp` |
| Replace pending timestamp with confirmed on-chain metadata | `upgrade_timestamped` |
| Mint a merkle root as an NFT (Base) | `mint` (`merkleRoot`) |
| Mint a pruned archive that has a confirmed timestamp (writes a copy with `TOKEN.NZIP`) | `mint` (`input`) |
| Verify a tokenized (or, for pruned archives, timestamped) archive against the blockchain | `verify` |
| Resolve a recipient's public key by email | `lookup_recipient` |
| Wallet / network status (address, balance) | `wallet_info` |
| Token Service identity provisioning (decrypt readiness) | `identity_status` |
| Credential sources + readiness (no secrets) | `wallet_config_status` |

## Notarization workflows

**Timestamp a ZIP**

1. `connect_status` (verified email required)
2. `compress` with `options.timestamp: true` (or `useSHA256: true` then `stamp`)
3. `upgrade_timestamped` after the Token Service batch confirms on-chain

**Tokenize and verify**

1. `connect_status` (wallet required)
2. `compress` with `options.tokenize: true` (mints the merkle root; embeds `META-INF/TOKEN.NZIP`)
3. `verify` on the tokenized archive

`mint` is the standalone path when you already have a 64-char hex merkle root (e.g. from `info`).

**Pruned archives**

Pruned archives (`META-INF/PRUNE.NZIP`, made by `prune_create`) use the same proofs. The Merkle root is calculated from the rebuilt files, so it equals the root of a regular ZIP of the same files, and the proof sidecars are appended in place.

1. `connect_status`, then `prune_create` with `options.timestamp: true` (pending proof; later `upgrade_timestamped`, then optionally `mint` with `input` for an NFT from the confirmed timestamp) **or** `options.tokenize: true` (mints from the wallet; `options.tokenMode: "mint"` forces a new token instead of reusing one the wallet owns).
2. For an existing pruned archive, use `stamp`; `upgrade_timestamped` and `mint` with `input` write a new file and leave the original alone.
3. `verify` (or `test` / `info`) reports the proof; a proof made for other content is reported as a mismatch. `prune_info` shows an offline check.
4. If setup is missing, `prune_create` fails before writing the archive. If the archive was written but the proof failed, tell the user the archive was kept.

## Recipient encryption

1. `connect_status` and, for each recipient, `lookup_recipient { "email": "user@example.com" }` to confirm a provisioned public key.
2. `compress` with `options.recipientEmails: ["a@example.com", "b@example.com"]` — embeds `META-INF/ACCESS.NZIP`.
3. `options.recipientEmails` is **mutually exclusive** with `password`, `timestamp`, and `tokenize`. Do not combine them.
4. To check whether the current account can open recipient-encrypted archives, use `identity_status`.

## Onboarding

Account setup is handled by the **`neozip-connect`** CLI (email verification, wallet, identity, optional membership), not by MCP tools. When `connect_status` is not ready, instruct the user to run `neozip-connect` and reload MCP. Credentials live in `~/.neozip/connection/`; never request or echo secrets. `fund_wallet` remains testnet-only.

## Errors

Tools return `Error: …` as text content — surface that message to the user verbatim.

## Reference

Full parameters: `OPERATIONS.md` in the installed `neozip-mcp` package — see the "Blockchain Operations" and "NeoZip Token Service" sections (`node_modules/neozip-mcp/docs/OPERATIONS.md`).
