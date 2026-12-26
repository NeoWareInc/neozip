# Connection store — CLI on-chain preferences

Optional fields on each connection's `public.json`. MCP and Desktop may ignore these until they adopt the same schema.

| Field | Type | Purpose |
|-------|------|---------|
| `defaultNetwork` | string | Default for `-b` / `-ts` / mint when `--network` is omitted |
| `rpcOverrides` | object | Map of network name → custom RPC URL |
| `gas.multiplier` | number | Gas price multiplier |
| `gas.maxPriceGwei` | number | Max gas price cap |
| `debug.verbose` | boolean | Verbose logging |
| `debug.enabled` | boolean | Debug mode |

`defaultNetwork` is set from the Token Service origin when the connection is created. Production connections start on `base-mainnet`; hosted testnet and local start on `base-sepolia`.

## Origin → network

Billing is **per Token Service**, not per chain. `--network` and `connect settings` are clamped to chains that origin supports.

| Token Service | URL | Default chain | Allowed chains | Stripe |
|---------------|-----|---------------|----------------|--------|
| Hosted testnet | `https://testnet.token-service.neozip.io` | Base Sepolia (84532) | 84532 only | None |
| Production | `https://token-service.neozip.io` | Base Mainnet (8453) | 8453 only | Live; membership required |
| Local | `http://localhost:14789` | Base Sepolia (84532) | 8453 and 84532 | Sandbox; membership required |

Local users pay sandbox Stripe even when staying on Sepolia. After paying they may switch to mainnet (`connect settings` / `--network`) without a second product.

## Resolution order

- **Network:** `--network` / `-n` > `defaultNetwork` on active connection > `NEOZIP_NETWORK` > origin default (`base-mainnet` or `base-sepolia`). Explicit `--network` that the origin does not support is an error.
- **RPC:** `rpcOverrides[network]` > env (`NEOZIP_BASE_SEPOLIA_RPC_URL`, etc.) > neozip-blockchain defaults
- **Gas / debug:** connection `public.json` > env > built-in defaults

## Commands

```bash
neozip connect settings                         # interactive prefs editor (networks filtered by origin)
neozip connect membership status --json         # GET /membership/status
neozip connect membership checkout              # Stripe Checkout URL (opens in browser on TTY)
neozip connect membership portal                # Stripe Customer Portal
neozip connect fund [request|status|policy]     # testnet gas only — mainnet (8453) is refused
neozip config                                   # dashboard (includes prefs menu)
```

HTTP 402 on stamp / prepare-mint prints checkout against **this connection's origin** (`neozip connect membership checkout`).

## Migration

`neozip connect migrate` imports legacy `~/.neozip/wallet.json` into the active connection and renames it to `wallet.json.migrated`.

Canonical store schema: [NEOZIP_CONNECTION_STORE.md](https://github.com/NeoWare/neozip-mcp/blob/main/docs/NEOZIP_CONNECTION_STORE.md) in neozip-mcp.
