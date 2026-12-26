---
name: neozip-connect
description: "Set up the NeoZip Token Service account and wallet via neozip connect, required before blockchain tokenization/timestamping operations."
metadata:
  version: 1.99.0
  openclaw:
    category: "productivity"
    requires:
      bins:
        - neozip
      skills:
        - neozip-shared
    cliHelp: "neozip connect --help"
---

# Token Service setup (`neozip connect`)

Blockchain features (`neozip -b`, `-ts`, `mint`) require a connection in
`~/.neozip/connection/` (shared with NeoZip Desktop and the neozip-mcp server).

## Structured output

Pass `--json` to any non-interactive subcommand for a `ConnectCliResult`:

```json
{ "phase": "...", "connectionId": "...", "message": "...", "nextCommand": "..." }
```

The bare wizard (`neozip connect` with no subcommand) requires a TTY — do not
call it from a non-interactive agent; use the explicit subcommands instead.

## Common subcommands

```bash
neozip connect status --json
neozip connect register --email you@example.com --json
neozip connect verify --email you@example.com --code 123456 --json
neozip connect refresh --email you@example.com --json            # sends a code
neozip connect refresh --email you@example.com --code 123456 --json
neozip connect wallet create --ack-backup --json
neozip connect finish --json
neozip connect migrate --json
neozip connect fund --json                                       # request gas (default)
neozip connect fund status --json                                # eligibility, no spend
neozip connect fund policy --json                                # grant size/cooldown, no auth
neozip connect membership status --json                          # $10/year Stripe status
neozip connect membership checkout --json                        # Stripe Checkout URL
neozip connect membership portal --json                          # Stripe Customer Portal
```

## Funding the Data Wallet (`neozip connect fund`)

On-chain operations (`-b`, `-ts`, `-ots`, `mint`) need native gas in the local
Data Wallet. The Token Service can send a small fixed grant to your **primary
linked wallet** (recipient is server-authoritative — the client cannot redirect
funds). Policy is fixed per chain (e.g. 0.001 ETH per grant, 4-hour cooldown).

```bash
neozip connect fund policy --json            # grant size + cooldown (no auth)
neozip connect fund status --json            # recipient, last/next-eligible, recent grants
neozip connect fund --json                   # request a grant (default action)
neozip connect fund --chain 84532 --json     # target a specific chain id
neozip connect fund --network base-sepolia --json
```

- The chain defaults to the connection's `defaultNetwork` (override with
  `--network NAME` or `--chain ID`). Mainnet (`8453` / `base-mainnet`) is
  refused — fund that wallet with ETH on Base instead.
- `status` and `request` need a current access token; an expired one is silently
  renewed via wallet signature first (same as `connect refresh`).
- A second `request` inside the cooldown returns a non-zero exit with an
  `errorCode: "COOLDOWN"` and `nextEligibleAt` — not a double spend.
- Older Token Service deployments without funding return a clear message and
  point to the public faucet as a fallback.

## Membership (`neozip connect membership`)

Production Token Service requires a **$10/year** Stripe membership to stamp
and prepare-mint. Hosted testnet is free.

```bash
neozip connect membership status --json
neozip connect membership checkout --json
neozip connect membership portal --json
```

Checkout hits **this connection's origin**, not a hardcoded production URL.
HTTP 402 on `-ts` / mint includes `neozip connect membership checkout`.

## Expired access tokens

The Token Service access token expires over time. `connect status --json --verbose`
reports it per account as `accessTokenExpired` / `accessTokenExpiresAt`.

- An expired token blocks **`-ts`** (Token Service timestamp) but **not** `-b`
  tokenization or `mint`, which sign on-chain with the local wallet key.
- `connect refresh` prefers a **silent wallet-signature login**: it signs a
  challenge with the local Data Wallet key and receives a fresh token with no
  email round-trip. Just run `neozip connect refresh --json` (no code needed).
- `-ts` also auto-renews an expired token via wallet signature before failing,
  so timestamping usually needs no manual step.
- Fallback (older Token Service without wallet login, or no local wallet key):
  the email OTP flow. `connect refresh --email …` sends a 6-digit code, then
  `connect refresh --email … --code 123456` completes it (or pass `--magic-token`).
- Either way only the access token is replaced, so a `ready` account stays
  `ready` (wallet and identity are untouched).

## Rules

1. When a `neozip`/`neounzip` blockchain operation fails with a config error,
   the JSON `error.nextCommand` will point here (`neozip connect`).
2. Follow `result.nextCommand` to advance the setup phase step by step.
3. `connect dump` prints a no-secrets snapshot of the connection store.
