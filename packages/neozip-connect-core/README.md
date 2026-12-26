# neozip-connect-core

Shared NeoZip Connect code for [`neozip-cli`](../neozip-cli) and [`neozip-mcp`](../neozip-mcp): the encrypted connection store at `~/.neozip/connection/`, Token Service onboarding (email, phone, Data Wallet, identity key), account status, membership, and funding.

The package ships both ESM (`import`) and CommonJS (`require`) builds, because the CLI is CommonJS and the MCP server is ESM.

## Product adapter

Each tool configures the package once, before calling anything else:

```ts
import { configureConnectCore } from "neozip-connect-core";

configureConnectCore({
  product: "cli",                 // or "mcp"
  commandName: "neozip connect",  // shown in next-step hints, e.g. "neozip-connect" for MCP
  allowTokenServiceUrlEnv: false, // MCP honors TOKEN_SERVICE_URL as a fallback origin
});
```

`neozip-cli` also passes `legacyWalletMigration` to import the pre-connection-store `~/.neozip/wallet.json`. Token refresh guidance (`connect refresh`) is shown only for the CLI.

Without a call to `configureConnectCore`, the MCP defaults apply (`neozip-connect`, `TOKEN_SERVICE_URL` allowed).

## Store location

`NEOZIP_CONNECTION_DIR` overrides the store directory (tests use a temp directory). The on-disk format is shared with NeoZip Desktop; `src/connection/desktop-parity.test.ts` guards it.

## Testing

Tests are colocated `src/**/*.test.ts` files run by Vitest directly on the TypeScript sources (no build needed). Every test file gets a throwaway connection store, so tests never touch `~/.neozip`.

```bash
pnpm test           # vitest run
pnpm test:watch
pnpm test:coverage
pnpm typecheck      # ESM, CJS and test (tsconfig.test.json) configs
```

## License

MIT. See [LICENSE](LICENSE).
