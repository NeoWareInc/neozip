# Blockchain fixture archive

Tokenized example built from the same [sample set](../../../sample/) as the plain fixture. Minting is synchronous — **test** can assert `VERIFIED` immediately without waiting for batch confirmation.

Output: `test/output/sample-tokenized.nzip` (gitignored)

| Field | Value |
|-------|-------|
| Type | Tokenized |
| Metadata | `META-INF/TOKEN.NZIP` |

See [manifest.json](./manifest.json) for compress options.

## Build (headless, same as MCP `compress`)

```bash
pnpm test:fixtures:build-blockchain
```

**Requires:** Wallet from `neozip-connect finish` (`~/.neozip/connection/`)

Optional: `NEOZIP_NETWORK` (default `base-sepolia`).

## Smoke test

```bash
pnpm test:fixtures:smoke-blockchain
```

Runs **info** (JSON) and **test** when the archive exists. Expects on-chain **VERIFIED**.

## Cursor MCP

Copy-paste prompts: [../../cursor-scenarios.md](../../cursor-scenarios.md) (scenario 1b and 7).
