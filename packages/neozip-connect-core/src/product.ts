export type ConnectProduct = "cli" | "mcp";

export interface LegacyWalletMigrationResult {
  messages: string[];
  migratedPrefs: boolean;
  importedKey: boolean;
}

/** Product hook for a pre-connection-store wallet file (CLI `~/.neozip/wallet.json`). */
export interface LegacyWalletMigration {
  exists(): boolean;
  migrate(): LegacyWalletMigrationResult;
}

export interface ConnectCoreOptions {
  product: ConnectProduct;
  /** Command users run to set up or manage a connection, e.g. `neozip connect`. */
  commandName: string;
  /** Honor `TOKEN_SERVICE_URL` as a fallback Token Service origin. */
  allowTokenServiceUrlEnv: boolean;
  legacyWalletMigration?: LegacyWalletMigration;
}

/** Token Service fields read by the shared HTTP helpers; tool configs extend this. */
export interface ConnectionConfig {
  tokenServiceUrl: string | null;
  tokenServiceAccessToken: string | null;
  walletKey: string | null;
  identityPrivateKeyHex?: string | null;
}

const DEFAULT_OPTIONS: ConnectCoreOptions = {
  product: "mcp",
  commandName: "neozip-connect",
  allowTokenServiceUrlEnv: true,
};

let options: ConnectCoreOptions = { ...DEFAULT_OPTIONS };

export function configureConnectCore(next: ConnectCoreOptions): void {
  options = { ...next };
}

export function resetConnectCoreOptions(): void {
  options = { ...DEFAULT_OPTIONS };
}

export function getConnectCoreOptions(): Readonly<ConnectCoreOptions> {
  return options;
}

export function connectCommand(subcommand?: string): string {
  return subcommand ? `${options.commandName} ${subcommand}` : options.commandName;
}

/** `connect refresh` exists only in the CLI. */
export function supportsTokenRefresh(): boolean {
  return options.product === "cli";
}

export function tokenServiceUrlFromEnv(): string | undefined {
  if (!options.allowTokenServiceUrlEnv) return undefined;
  return process.env.TOKEN_SERVICE_URL?.trim() || undefined;
}
