/**
 * Minimal config shape for Token Service HTTP helpers in neozip-connect-core.
 */
export interface CliConnectionConfig {
  tokenServiceUrl: string | null;
  recipientEmail: string | null;
  tokenServiceAccessToken: string | null;
  walletKey: string | null;
  network: string;
  debug: boolean;
  identityPrivateKeyHex?: string | null;
}

export function emptyCliConnectionConfig(): CliConnectionConfig {
  return {
    tokenServiceUrl: null,
    recipientEmail: null,
    tokenServiceAccessToken: null,
    walletKey: null,
    network: 'base-sepolia',
    debug: false,
  };
}
