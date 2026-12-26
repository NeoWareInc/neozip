# Cursor MCP test scenarios

Use these prompts in Cursor chat after the **neozip-mcp** MCP server is enabled and green in **Settings → MCP**.

Fixtures use the synthetic sample set in the monorepo's shared test corpus, `../../test-corpus/sample/` from this package (7 files: `references.txt`, `novel.txt`, `messages.txt`, `compress.c`, etc.). Paths below are relative to `packages/neozip-mcp`; generated archives go to the git-ignored `test/output/`. See [docs/TESTING.md](../../../docs/TESTING.md) for the test tiers.

## Scenario 0 — Installed stdio MCP (account gate)

1. Copy [`.cursor/mcp.json.stdio.example`](../.cursor/mcp.json.stdio.example) → `.cursor/mcp.json`.
2. **Before** enabling MCP in Cursor:

   ```bash
   pnpm init
   ```

4. Reload MCP in Settings.

**Expect:** If profile is not `phase: ready`, MCP exits on spawn with “run pnpm init”. After init, startup summary on stderr shows `Account: ready` and ZIP tools work on workspace paths.

See [docs/NEOZIP_CONNECT_CLI.md](../docs/NEOZIP_CONNECT_CLI.md).

---

## Prerequisites

1. Copy env template: `cp env.sample .env.local` and set `NEOZIP_MCP_SANDBOX_PATHS` to the monorepo root (it must include both `test-corpus/` and this package).
2. Confirm [`.cursor/mcp.json`](../.cursor/mcp.json) points `NEOZIP_MCP_SANDBOX_PATHS` at the monorepo root.
3. Optional headless check of the same tool path (builds and checks sample archives in a temp dir):

   ```bash
   pnpm test:e2e
   ```

4. Reload MCP in Cursor if you change config.

**Wallet / identity diagnostics (before blockchain or recipient scenarios):**

> Call **wallet_config_status** with `options.format: "json"`. Then **identity_status** (if `NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN` is set).

**Expect:** `wallet_config_status` shows capability groups, neozip-connect connection phase, whether the EVM wallet key is configured (`mcp-profile` source), `timestampReady`, and `recipientDecryptConfigured` / `recipientDecryptUnwrapPath`. `identity_status` without a connect access token explains that credentials are missing; with a valid token, `/crypto/self` shows `walletId`, `identityKeyId`, and `recipientDecryptReady`.

**Token Service (for timestamping):** Run `neozip-connect register`, `verify`, and `finish`, then reload MCP. Optional MCP onboarding before Scenario 1a:

> Call **token_service_status**. If not verified: **token_service_register** with your email, then **token_service_verify** with the 6-digit code — or complete the same steps via `neozip-connect`. Reload MCP after verify.

**Fixture archives:**

| Path | Description |
|------|-------------|
| `test/output/sample.nzip` | Plain (scenario 2 rebuild, or section 11 quick smoke) |
| `test/output/sample-timestamped.nzip` | Timestamped (scenario 1a) |
| `test/output/sample-tokenized.nzip` | Tokenized (scenario 1b) |
| `test/output/sample-encrypted.nzip` | Password-encrypted `references.txt` (scenario 1d; password `test-password`) |
| `test/output/sample-recipient.nzip` | Recipient-encrypted `references.txt` (scenarios 1e–1j) |

See [test-corpus/small/project/blockchain/README.md](../../../test-corpus/small/project/blockchain/README.md) for blockchain fixture details.

**Note:** The `compress` tool stores **basename-only** entry paths (`references.txt`, `novel.txt`, …). Compression defaults to **Zstandard** when `method` is omitted. Password-protected archives use **deflate** + NeoZip AES-256 by default. Recipient encryption embeds `META-INF/ACCESS.NZIP` and cannot be combined with `password`, `timestamp`, or `tokenize` in the same compress call.

**Public-key encryption (recipient):** Recipients must have X25519 keys on the Token Service. Complete `neozip-connect finish` (verified email + wallet + identity; used when `includeSenderAsRecipient: true`). To **open** recipient archives, configure in MCP env only (never in chat): `NEOZIP_IDENTITY_PRIVATE_KEY_HEX`, or rely on neozip-connect wallet + access token for unwrap.

---

## Scenario 1 — Build plain archive via MCP

> Use neozip-mcp to compress `../../test-corpus/sample` into `test/output/sample.nzip` with `overwrite: true`.

**Expect:** Success message with 7 files. Default compression is Zstandard. No SHA-256 unless explicitly requested.

---

## Scenario 1a — Timestamped archive

> Use neozip-mcp to compress `../../test-corpus/sample` into `test/output/sample-timestamped.nzip` with `timestamp: true` and `overwrite: true`.

**Requires:** Verified email via `neozip-connect` (reload MCP after verify).

**Expect:** Success with merkle root and `META-INF/TS-SUBMIT.NZIP` embedded.

---

## Scenario 1b — Tokenized archive (blockchain fixture)

> Use neozip-mcp to compress `../../test-corpus/sample` into `test/output/sample-tokenized.nzip` with `tokenize: true` and `overwrite: true`.

**Requires:** Wallet from `neozip-connect finish` on a supported network (`NEOZIP_NETWORK`, default `base-sepolia`).

**Expect:** Success with on-chain token ID and `META-INF/TOKEN.NZIP` embedded.

---

## Scenario 1c — Upgrade Timestamped archive

> Use neozip-mcp **upgrade_timestamped** on `test/output/sample-timestamped.nzip` with `output: "test/output/sample-timestamped.nzip"` and `overwrite: true`.

**Requires:** Token Service batch confirmed on-chain (run Scenario 1a first and wait if needed).

**Expect:** Success replacing `META-INF/TS-SUBMIT.NZIP` with `META-INF/TIMESTAMP.NZIP`. Re-run **test** — no Token Service dependency warning; **Blockchain verification check: VERIFIED**.

---

## Scenario 1d — Password-encrypted archive

> Use neozip-mcp to compress `../../test-corpus/sample/references.txt` into `test/output/sample-encrypted.nzip` with `password: "test-password"`, `encryptionMethod: "neo-aes256"`, and `overwrite: true`.

**Expect:** Success with password encryption line (NeoZip AES-256). Then **info** with `options.password: "test-password"` — encrypted entry count > 0 and encryption schemes listed. **test** with `password: "test-password"` and `verifyPassword: true` — `Password decrypt verification: PASSED`. **read_entry** on `references.txt` with the same password should return bibliography content.

---

## Public-key (recipient) encryption

Use a **verified Token Service email** you control (replace `you@example.com` below). A second address (`peer@example.com`) is only needed for Scenario 1j.

---

## Scenario 1e — Look up recipient public key

> Call **lookup_recipient** with `email: "you@example.com"` (your verified Token Service account).

**Requires:** Email provisioned on Token Service (`GET /crypto/public`).

**Expect:** JSON with `success: true`, `identity`, `identityType: "zipstamp"`, `publicKeyProvisioned: true`, and `recipientSuites` including `ecies-x25519-aes256gcm`. Failure means the email is missing or crypto is not provisioned yet.

---

## Scenario 1f — Compress recipient-encrypted archive

> After **lookup_recipient** succeeds for `you@example.com`, **compress** `../../test-corpus/sample/references.txt` into `test/output/sample-recipient.nzip` with `recipientEmails: ["you@example.com"]`, `includeSenderAsRecipient: true`, and `overwrite: true`.

**Requires:** Same as 1e. Do not pass `password`, `timestamp`, or `tokenize`.

**Expect:** Success mentioning recipient encryption and `META-INF/ACCESS.NZIP`. Archive type `recipient-encrypted`. Entry path in the archive is `references.txt` (basename only).

---

## Scenario 1g — Inspect recipient metadata (info)

> Call **info** on `test/output/sample-recipient.nzip` (text output).

**Expect (always):** `Archive kind: recipient-encrypted` and `Recipients:` listing identity strings from `META-INF/ACCESS.NZIP`.

**Expect (without identity key in MCP env):** A line to configure `NEOZIP_IDENTITY_PRIVATE_KEY_HEX` or wallet + `NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN`; entry-level decrypt stats may be limited.

**Expect (with identity configured):** Full entry listing; encrypted entry count > 0; NeoZip AES-256 (or similar) in encryption schemes.

**Optional JSON:** **info** with `options.format: "json"` — `archiveKind: "recipient-encrypted"`, `recipientEncrypted: true`, `recipientIdentities` array.

---

## Scenario 1h — Read decrypted entry

> With identity configured in MCP env, call **read_entry** on `test/output/sample-recipient.nzip` with `entryPath: "references.txt"` and `maxChars: 500`.

**Requires:** `NEOZIP_IDENTITY_PRIVATE_KEY_HEX` or neozip-connect wallet unwrap (see Prerequisites). Your identity must be listed as a recipient (Scenario 1f with `includeSenderAsRecipient: true` and matching connect profile email).

**Expect:** JSON with refer-format content (`%A`, `%T` lines), `has_more`, and `total_characters`. Without identity env, the tool should explain that recipient decryption is not configured.

---

## Scenario 1i — Grep inside recipient-encrypted archive

> With identity configured, call **grep_entries** on `test/output/sample-recipient.nzip` with pattern `%A` and `pathFilter: "references.txt"`.

**Expect:** At least one match in `references.txt` (`%A` author lines), same as Scenario 4 on a plain archive — proves in-memory decrypt + search without extracting to disk.

---

## Scenario 1j — Multiple recipients

> Call **lookup_recipient** for `you@example.com` and for `peer@example.com` (second verified account). Then **compress** `../../test-corpus/sample/messages.txt` into `test/output/sample-recipient-multi.nzip` with `recipientEmails: ["you@example.com", "peer@example.com"]`, `includeSenderAsRecipient: false`, and `overwrite: true`.

**Requires:** Both emails provisioned on Token Service.

**Expect:** Success; **info** lists both recipient identities. Only identities with private keys in MCP env can **read_entry** / **grep_entries** their copy of the payload.

---

## Scenario 1k — List manifest on recipient archive

> Call **list** on `test/output/sample-recipient.nzip` with `options.format: "json"`.

**Expect:** Manifest includes `references.txt` (and `META-INF/ACCESS.NZIP` if exposed in listing). With identity configured, sizes/methods reflect decrypted metadata where applicable.

---

## Scenario 2 — JSON manifest (SHA-256 archive)

> First rebuild with SHA-256: compress `../../test-corpus/sample` into `test/output/sample.nzip` with `useSHA256: true` and `overwrite: true`. Then call **info** on `test/output/sample.nzip` with `options.format: "json"`. Summarize entry count, merkle root, compression methods, and how many entries are `isTextSafe`.

**Expect:** JSON manifest with `merkleRoot`, `compressionMethods` including Zstandard, and per-entry `isTextSafe` flags (text files like `references.txt`, `messages.txt`, `compress.c`; binary files like `bitmap.bin`, `readings.bin` may be `false`).

---

## Scenario 3 — Filename search

> Use **search_entries** on `test/output/sample.nzip` with query `report`.

**Expect:** A match for `report.md`.

---

## Scenario 4 — Content grep (bibliography)

> Use **grep_entries** on `test/output/sample.nzip` with pattern `%A` and `pathFilter: "references.txt"`.

**Expect:** At least one match in `references.txt` with line number and snippet (`%A` author lines).

---

## Scenario 5 — Read single file (paginated)

> Use **read_entry** on `test/output/sample.nzip` for `entryPath: "references.txt"` with `maxChars: 500`.

**Expect:** JSON with bibliography content, `has_more`, and `total_characters`.

---

## Scenario 6 — Content grep (source code)

> Use **grep_entries** with pattern `Compress` and `pathFilter: "compress.c"` on `test/output/sample.nzip`.

**Expect:** Match in `compress.c` (the `CompressRuns` function).

---

## Scenario 7 — Integrity test

> Run **test** on `test/output/sample.nzip`.
> Run **test** on `test/output/sample-timestamped.nzip`.
> Run **test** on `test/output/sample-tokenized.nzip`.
> If you built Scenario 1f, run **test** on `test/output/sample-recipient.nzip`.

**Expect:** `Archive integrity check: PASSED` for all three. Unupgraded timestamped archive (`META-INF/TS-SUBMIT.NZIP`) should show a **WARNING** that verification depends on the Token Service and is not independently verifiable until **upgrade** embeds `META-INF/TIMESTAMP.NZIP`. If the batch is not yet on-chain, **test** should also note that the digest is queued at Token Service and the timestamp stays pending until the batch is submitted. Tokenized archive should show **VERIFIED**. Recipient archive should pass integrity; with identity env, entry checks should succeed after decrypt.

---

## Troubleshooting

| Issue | Fix |
|-------|-----|
| MCP server errored | Run `pnpm start` in terminal; fix build/deps errors on stderr |
| Path outside sandbox | Add the monorepo root to `NEOZIP_MCP_SANDBOX_PATHS` in `.cursor/mcp.json` |
| Tool not found | Set `NEOZIP_MCP_CAPABILITIES` to include `zip`, `blockchain`, or `readonly` as needed |
| Email not verified for timestamping | Run **token_service_status**; use **token_service_register** + **token_service_verify**, or verify outside MCP (`pnpm verify:email` in neozip-token-service) |
| `lookup_recipient` / compress fails for email | Email not on Token Service or X25519 not provisioned; try **lookup_recipient** first; confirm `TOKEN_SERVICE_URL` |
| Cannot read recipient archive | Set `NEOZIP_IDENTITY_PRIVATE_KEY_HEX` or wallet + `NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN` in MCP env; reload MCP; ensure your email was a recipient (`includeSenderAsRecipient` or listed in `recipientEmails`) |
| `recipientEmails cannot be combined with timestamp or tokenize` | Use a separate compress call; recipient mode is exclusive |
| `timestamp and tokenize are mutually exclusive` | Use `tokenize: true` when a wallet is configured; use `timestamp: true` only for Token Service batching without minting |
| Archive missing | Run the compress prompt for that archive first |

---

## Headless smoke (no Cursor)

```bash
pnpm test:e2e       # plain + password-encrypted sample archives (offline, temp dir)
pnpm test:network   # tokenized sample archive, verified on-chain (needs neozip-connect; mints)
```

Both build archives in a temp dir and check them with the same tool executors the MCP server exposes.
