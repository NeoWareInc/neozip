import { getTokenServiceUrl } from 'neozip-blockchain/token-service';
import { readConnectionCredentials } from './core';
import { computeConnectionPhase } from './core';
import { getActiveConnection, readActiveConnectionSecrets } from './core';
import { isAccessTokenExpired } from './core';
import { recommendedConnectCommand } from './core';

export function isTokenServiceConfigured(): boolean {
  if (computeConnectionPhase() === 'ready') return true;

  const meta = getActiveConnection();
  const secrets = readActiveConnectionSecrets();
  if (meta?.emailVerified && secrets?.accessToken?.trim()) {
    if (isAccessTokenExpired(secrets)) return false;
    return true;
  }
  return false;
}

export function formatConnectGuidance(ability: string): string {
  const phase = computeConnectionPhase();
  const next = recommendedConnectCommand();
  const creds = readConnectionCredentials();
  const infoUrl = creds.tokenServiceUrl
    ? `${getTokenServiceUrl({ serverUrl: creds.tokenServiceUrl }).replace(/\/+$/, '')}/info`
    : 'https://testnet.token-service.neozip.io/info';

  return [
    `${ability} requires Token Service setup via neozip connect (current phase: ${phase}).`,
    '',
    'Run:',
    `  ${next}`,
    '',
    'Or check status:',
    '  neozip connect status',
    '',
    `More information: ${infoUrl}`,
  ].join('\n');
}

/**
 * Guidance for the specific case where the account is otherwise set up but the
 * Token Service access token has expired. Points at `neozip connect refresh`
 * rather than the generic setup flow.
 */
export function formatTokenExpiredGuidance(ability: string): string {
  const email = getActiveConnection()?.email ?? null;
  const refreshCmd = email
    ? `neozip connect refresh --email ${email}`
    : 'neozip connect refresh';
  return [
    `${ability} needs a current Token Service access token, but the saved token has expired.`,
    '',
    'Refresh it (a 6-digit code is emailed to you):',
    `  ${refreshCmd}`,
    `  ${refreshCmd} --code 123456`,
    '',
    'Or check status:',
    '  neozip connect status',
  ].join('\n');
}

/**
 * Which capability an operation needs:
 *  - 'wallet'       on-chain operations (-b tokenization, mint). Need the local
 *                   EVM wallet key only. The Token Service access token is NOT
 *                   used, so its expiry must not block these.
 *  - 'tokenService' Token Service operations (-ts timestamp). Need a valid
 *                   (non-expired) access token plus verified email + service URL.
 */
export type ConnectionAbilityKind = 'wallet' | 'tokenService';

/** Unified preflight for -b, -ts, mint, and other gated blockchain operations. */
export function requireConnectionReady(
  ability: string,
  kind: ConnectionAbilityKind = 'tokenService'
): string | null {
  const phase = computeConnectionPhase();
  if (phase !== 'ready') {
    return formatConnectGuidance(ability);
  }

  const creds = readConnectionCredentials();
  // Every gated operation needs the local wallet key (phase 'ready' guarantees
  // it exists, but a one-off connection without it should still be caught).
  if (!creds.walletKey?.trim()) {
    return formatConnectGuidance(ability);
  }

  // Token Service requirements apply only to Token Service operations. On-chain
  // operations (-b, mint) sign locally and do not use the access token, so an
  // expired/absent Token Service token must not block them.
  if (kind === 'tokenService') {
    const secrets = readActiveConnectionSecrets();
    if (isAccessTokenExpired(secrets)) {
      return formatTokenExpiredGuidance(ability);
    }
    if (!creds.recipientEmail?.trim() || !creds.tokenServiceUrl?.trim()) {
      return formatConnectGuidance(ability);
    }
  }

  return null;
}

/** @deprecated Use requireConnectionReady */
export function requireTimestampReady(): string | null {
  return requireConnectionReady('Blockchain timestamp (-ts)', 'tokenService');
}

/** @deprecated Use requireConnectionReady */
export function requireWalletReady(): string | null {
  return requireConnectionReady('On-chain blockchain operation', 'wallet');
}
