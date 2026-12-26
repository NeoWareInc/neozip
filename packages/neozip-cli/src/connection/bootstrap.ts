import { readConnectionCredentials, type ConnectionCredentials } from './core';
import { promoteReadyActiveConnection } from './core';
import { applyActiveConnectionToEnv } from './core';
import { computeConnectionPhase } from './core';
import type { ConnectionPhase } from './core';

export interface BootstrapResult {
  applied: boolean;
  connectionId: string | null;
  phase: ConnectionPhase;
  creds: ConnectionCredentials;
}

/** Non-blocking first-pass: promote ready account if needed, read connection store. */
export function bootstrapConnectionContext(): BootstrapResult {
  try {
    promoteReadyActiveConnection();
    applyActiveConnectionToEnv();
  } catch {
    // Ignore promotion errors — normal zip ops must still run
  }

  const creds = readConnectionCredentials();
  const phase = computeConnectionPhase();

  return {
    applied: creds.connectionId !== null,
    connectionId: creds.connectionId,
    phase,
    creds,
  };
}

export function readCliConnectionCredentials(): ConnectionCredentials {
  return readConnectionCredentials();
}

export interface TokenServiceRuntimeOptions {
  serverUrl: string;
  recipientEmail: string;
  debug?: boolean;
}

export function getTokenServiceRuntimeOptions(debug = false): TokenServiceRuntimeOptions | null {
  const creds = readConnectionCredentials();
  if (!creds.recipientEmail) {
    return null;
  }
  // Prefer connection-store URL; else network profile (TOKEN_SERVICE_NETWORK / chain)
  let serverUrl = creds.tokenServiceUrl?.trim() || '';
  if (!serverUrl) {
    try {
      // Lazy import avoids pulling blockchain into pure zip paths too early
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { getTokenServiceUrl } = require('neozip-blockchain/token-service') as {
        getTokenServiceUrl: (opts?: { network?: string; chainId?: number }) => string;
      };
      serverUrl = getTokenServiceUrl({
        network: process.env.TOKEN_SERVICE_NETWORK,
        chainId: process.env.TOKEN_SERVICE_CHAIN_ID
          ? parseInt(process.env.TOKEN_SERVICE_CHAIN_ID, 10)
          : process.env.NEOZIP_CHAIN_ID
            ? parseInt(process.env.NEOZIP_CHAIN_ID, 10)
            : undefined,
      });
    } catch {
      return null;
    }
  }
  if (!serverUrl) {
    return null;
  }
  return {
    serverUrl,
    recipientEmail: creds.recipientEmail,
    debug,
  };
}

/** Server URL for verifyDigest: archive metadata first, then active connection, then network profile. */
export function resolveVerifyServerUrl(metadataServerUrl?: string | null): string | undefined {
  if (metadataServerUrl?.trim()) {
    return metadataServerUrl.trim();
  }
  const fromStore = readConnectionCredentials().tokenServiceUrl;
  if (fromStore?.trim()) {
    return fromStore.trim();
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { getTokenServiceUrl } = require('neozip-blockchain/token-service') as {
      getTokenServiceUrl: (opts?: { network?: string; chainId?: number }) => string;
    };
    return getTokenServiceUrl({
      network: process.env.TOKEN_SERVICE_NETWORK,
      chainId: process.env.TOKEN_SERVICE_CHAIN_ID
        ? parseInt(process.env.TOKEN_SERVICE_CHAIN_ID, 10)
        : undefined,
    });
  } catch {
    return undefined;
  }
}

/**
 * Legacy zipstamp* Token Service hosts (e.g. zipstamp-git-dev-neoware.vercel.app)
 * are deprecated and no longer usable for verify/upgrade.
 */
export function isDeprecatedZipstampServerUrl(serverUrl?: string | null): boolean {
  if (!serverUrl?.trim()) return false;
  const raw = serverUrl.trim();
  try {
    const host = new URL(raw).hostname;
    return /^zipstamp/i.test(host);
  } catch {
    // Non-URL strings: treat a leading "zipstamp" host segment as deprecated
    return /^zipstamp/i.test(raw.replace(/^https?:\/\//i, '').split(/[/:?]/)[0] || '');
  }
}

/** User-facing failure text when an archive stamped against a zipstamp* host is verified. */
export function formatDeprecatedZipstampMessage(serverUrl: string): string {
  return [
    `Token Service host is deprecated: ${serverUrl.trim()}`,
    'Legacy zipstamp* deployments are no longer supported and cannot verify timestamps.',
    'Re-stamp with the current Token Service (neozip -ts after neozip connect),',
    'or use --skip-blockchain to test archive integrity only.',
  ].join('\n');
}
