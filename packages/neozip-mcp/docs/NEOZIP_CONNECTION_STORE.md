# NeoZip Connect — connection store

This document describes how **`neozip-connect`** persists account data on disk, what each field means, and how **Token Services**, **workspaces**, and **multiple accounts** fit together.

The MCP server (`neozip-mcp`) reads this store at startup. It does not shell out to the CLI during normal operation.

For setup commands, see [NEOZIP_CONNECT_CLI.md](./NEOZIP_CONNECT_CLI.md). For Cursor setup, see the package README and [`.cursor/mcp.json.global.example`](../.cursor/mcp.json.global.example).

---

## Overview

`neozip-connect` runs the same onboarding chain as NeoZip Desktop:

1. Choose a **Token Service** deployment (testnet, production, local, or custom URL).
2. Register and verify **email** (6-digit OTP in the terminal).
3. Create or import a **Data Wallet** (EVM key).
4. **Link** the wallet on the Token Service (signed challenges).
5. Provision an **X25519 identity key** (wallet-encrypted on the server).

The result is a **connection** — one NeoZip account bound to one Token Service origin. You can save **many connections** on one machine (different emails, different deployments, or multiple accounts on the same deployment).

---

## Where data is stored

| Item | Default path |
|------|----------------|
| Connection store root | `~/.neozip/connection/` |
| Override | Set `NEOZIP_CONNECTION_DIR` |

Legacy profiles under `~/.neozip/mcp/` are migrated automatically into the connection store on first use.

---

## Directory layout

```
~/.neozip/connection/
├── manifest.json                          # Global index + active account
└── connections/
    └── <connection-uuid>/
        ├── public.json                    # Non-secret metadata (plain JSON)
        └── secrets.enc                    # Encrypted credentials (AES-256-GCM)
```

Each **connection** is a UUID directory. The **manifest** tracks which connections exist, grouped by Token Service, and which one is **active** for MCP and CLI.

---

## `manifest.json`

The manifest is the top-level index. It does not contain secrets.

```json
{
  "version": 1,
  "activeConnectionId": "71725972-096b-498e-bdee-71a9fe3ebabb",
  "workspaces": {
    "https://testnet.token-service.neozip.io": {
      "connectionIds": ["71725972-096b-498e-bdee-71a9fe3ebabb"],
      "activeConnectionId": "71725972-096b-498e-bdee-71a9fe3ebabb"
    },
    "http://localhost:14789": {
      "connectionIds": ["1c8aee67-9785-4603-a143-e972447162df"],
      "activeConnectionId": "1c8aee67-9785-4603-a143-e972447162df"
    }
  }
}
```

| Field | Meaning |
|-------|---------|
| `version` | Schema version (currently `1`). |
| `activeConnectionId` | The connection MCP and `neozip-connect` use by default. |
| `workspaces` | Map of **Token Service origin → workspace**. |
| `workspaces[<origin>].connectionIds` | All account IDs registered for that deployment. |
| `workspaces[<origin>].activeConnectionId` | Last-selected account for that deployment (may differ from global active when you switch). |

**Workspace key** = normalized Token Service URL (scheme, host, port, path; trailing slashes removed). Example: `http://localhost:14789`.

---

## `public.json` (per connection)

Plain JSON metadata for one account. Safe to inspect; never contains Bearer tokens or private keys.

| Field | Meaning |
|-------|---------|
| `id` | Connection UUID (matches directory name). |
| `label` | Display name (e.g. `NeoZip Testnet`, `Local Development`, or custom URL). |
| `tokenServiceOrigin` | Base URL of the Token Service this account belongs to. |
| `defaultNetwork` | On-chain network for stamp/mint (`base-sepolia` or `base-mainnet`), set from the Token Service origin at create time. Change later with `neozip-connect settings`. |
| `email` | Verified email on the Token Service (null until verified). |
| `emailVerified` | Whether email OTP completed. |
| `emailVerifiedAt` | ISO timestamp of verification. |
| `evmAddress` | Data Wallet EVM address (`0x…`). |
| `walletId` | Token Service wallet id after link step. |
| `linkId` | Token Service wallet-link id. |
| `identityKeyId` | Token Service identity key id after provision step. |
| `x25519PublicKeySpkiB64` | Base64 SPKI public key for recipient encryption. |
| `x25519Fingerprint` | Short fingerprint for display (masked in status output). |
| `onboardingCompleteAt` | ISO timestamp when identity provisioning finished (`phase: ready`). |
| `phoneE164` | Verified phone (E.164), when Token Service requires phone OTP. |
| `phoneVerifiedAt` | ISO timestamp of phone verification (Desktop or CLI). |
| `onboardingExitToAppAt` | Desktop: user entered basic mode without full setup (preserved by MCP). |
| `identitySetupDeferralReason` | Desktop: deferred identity setup reason (preserved by MCP). |
| `createdAt` / `updatedAt` | Connection lifecycle timestamps. |

When `onboardingCompleteAt` is set and wallet/identity ids are present, the connection is **ready** for MCP.

---

## `secrets.enc` (per connection)

Encrypted blob (AES-256-GCM). Decrypted JSON shape:

| Field | Meaning |
|-------|---------|
| `accessToken` | Token Service Bearer JWT (from email verification). |
| `accessTokenObtainedAt` | Unix ms when token was stored. |
| `accessTokenExpiresAt` | Optional expiry (Unix ms). |
| `evmPrivateKeyHex` | Data Wallet private key (hex, no `0x` prefix in storage). |

**Never** commit or paste `secrets.enc` contents. The `neozip-connect dump` command prints only `public.json` and the manifest.

### Encryption key

| Mode | How |
|------|-----|
| **Default** | Machine-local key derived from `hostname:username:neozip-connection`. No extra setup on a trusted workstation. |
| **Optional** | Set `NEOZIP_UNLOCK_PASSPHRASE` in the environment (same value for `neozip-connect` and MCP if you use a custom passphrase). |

This unlock passphrase is **not** the wallet **recovery phrase** shown when you create a new Data Wallet. The recovery phrase restores the wallet; the unlock passphrase only encrypts files under `~/.neozip/connection/`.

---

## Token Service deployments

During setup, `neozip-connect` offers these presets (plus custom URL):

| Label | Origin | Purpose |
|-------|--------|---------|
| **NeoZip Testnet** | `https://testnet.token-service.neozip.io` | Default; shared test environment. |
| **NeoZip Production** | `https://token-service.neozip.io` | Production Token Service. |
| **Local Development** | `http://localhost:14789` | Local `neozip-token-service` (must be running). |
| **Custom URL** | User-entered | Any compatible Token Service base URL. |

Each deployment is a separate **workspace**. Accounts on testnet and localhost are independent: different emails, wallets, and identity keys, even on the same machine.

Environment variable `TOKEN_SERVICE_URL` can suggest a default during setup; it does not replace the saved `tokenServiceOrigin` on each connection.

---

## Multiple accounts

You can store **several connections**:

- **Same Token Service, different accounts** — e.g. two testnet users (`test@neozip.io` and `dev@example.com`). Both appear under the same workspace key.
- **Different Token Services** — e.g. testnet + local dev. Each has its own workspace entry in `manifest.json`.

Only one connection is **globally active** at a time (`manifest.activeConnectionId`). MCP loads credentials from the active connection when the account gate is enabled.

### Switching and cleanup

In the interactive wizard (when at least one account is ready):

- **Switch active account** — pick another saved connection.
- **Delete an account** — removes that connection directory and updates the manifest.
- **Add another account** — same or different Token Service; runs email → wallet → link → identity again.

If setup fails mid-way (e.g. local Token Service not running), the wizard rolls back to the previous ready account and removes the incomplete shell when possible.

At MCP startup, if the active connection is incomplete but another connection is **ready**, MCP automatically switches to a ready account (preferring one whose `tokenServiceOrigin` matches `TOKEN_SERVICE_URL` in `mcp.json` when set).

---

## Onboarding phases

Each connection progresses through phases until **ready**:

| Phase | Meaning |
|-------|---------|
| `no_profile` | No connection or empty shell. |
| `email_unverified` | Connection created; email not verified yet. |
| `phone_required` | Email verified; Token Service requires SMS OTP (`phoneE164` / `phoneVerifiedAt`). |
| `no_wallet` | Email (and phone if required) verified; Data Wallet not saved. |
| `wallet_unlinked` | Wallet exists locally; not linked on Token Service. |
| `identity_missing` | Linked; X25519 identity not provisioned. |
| `ready` | Full onboarding complete; MCP can start (when account gate is on). |
| `degraded` | Token Service unreachable (status probe only; not stored on disk). |

---

## How MCP uses the store

1. On spawn, `neozip-mcp` may migrate legacy `~/.neozip/mcp/` data.
2. If account is required, it promotes a ready connection when needed, then checks `phase === ready`.
3. **`applyActiveConnectionToEnv()`** merges active connection into process env when not overridden:
   - `TOKEN_SERVICE_URL` ← `tokenServiceOrigin`
   - `NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN` ← Bearer
   - `NEOZIP_WALLET_PASSKEY` ← EVM private key
   - `NEOZIP_RECIPIENT_EMAIL` ← email

Values already set in `mcp.json` are not overwritten.

---

## Inspecting the store

```bash
neozip-connect dump
neozip-connect dump --connection-id <uuid>
```

Prints `connectionDir`, global `phase`, full `manifest`, and every `public.json` (no secrets). Useful for debugging multi-account setups.

```bash
neozip-connect status --json
```

Returns phase and connection id without dumping full JSON files.

---

## Security notes

- File modes: directories `0700`, files `0600` under `~/.neozip/connection/`.
- Recovery phrase is shown **once** in the terminal when creating a wallet; it is **not** written to the connection store.
- `logout` clears secrets and resets public onboarding fields but keeps the connection shell.
- `delete` removes the connection directory entirely.
- `reset --force` removes the whole connection store (and legacy MCP profiles).

---

## Related docs

- [NEOZIP_CONNECT_CLI.md](./NEOZIP_CONNECT_CLI.md) — CLI commands and wizard flow.
- Canonical schema reference (token-service repo): `NEOZIP_CONNECTION_FILE.md` in [neozip-token-service](https://github.com/neoware/neozip-token-service).
