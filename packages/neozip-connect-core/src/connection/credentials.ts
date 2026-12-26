import {
  getActiveConnection,
  getActiveConnectionId,
  getConnectionDir,
  readActiveConnectionSecrets,
} from "./store.js";

export interface ConnectionCredentials {
  connectionId: string | null;
  label: string | null;
  tokenServiceUrl: string | null;
  recipientEmail: string | null;
  tokenServiceAccessToken: string | null;
  walletKey: string | null;
}

/** Token Service and wallet credentials from neozip connect only (not MCP env or wallet.json). */
export function readConnectionCredentials(): ConnectionCredentials {
  const connectionId = getActiveConnectionId();
  const meta = getActiveConnection();
  const secrets = readActiveConnectionSecrets();

  if (!meta || !secrets) {
    return {
      connectionId: null,
      label: null,
      tokenServiceUrl: null,
      recipientEmail: null,
      tokenServiceAccessToken: null,
      walletKey: null,
    };
  }

  return {
    connectionId,
    label: meta.label,
    tokenServiceUrl: meta.tokenServiceOrigin ?? null,
    recipientEmail: meta.emailVerified && meta.email ? meta.email : null,
    tokenServiceAccessToken: secrets.accessToken?.trim() || null,
    walletKey: secrets.evmPrivateKeyHex?.trim() || null,
  };
}

export function getConnectionStorePath(): string {
  return getConnectionDir();
}
