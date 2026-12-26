/**
 * Silent Token Service token renewal via the local Data Wallet (EVM) signature.
 *
 * The Token Service has no refresh-token grant, but it accepts a SIWE-style
 * wallet-login: prove control of the Data Wallet private key (already the master
 * key for the account's data wallet) and receive a fresh access token without an
 * email OTP. This module performs that exchange and persists the new token,
 * leaving the wallet/identity untouched.
 */
import {
  requestWalletLoginChallenge,
  walletLogin,
  WalletLoginUnavailableError,
} from 'neozip-blockchain/token-service';
import { signEvmMessage } from '../account/wallet-evm.js';
import { resolveTokenServiceOrigin } from './origin.js';
import {
  applyActiveConnectionToEnv,
  getActiveConnection,
  readActiveConnectionSecrets,
  saveAccessToken,
} from './store.js';
import { isAccessTokenExpired } from './token-auth.js';

export type WalletRefreshResult =
  | { ok: true; expiresAt: number | null }
  | { ok: false; reason: 'no_wallet' | 'unsupported' | 'error'; message?: string };

/** Attempt a silent wallet-signature token renewal for the active connection. */
export async function refreshAccessTokenViaWallet(options?: {
  tokenServiceUrl?: string;
}): Promise<WalletRefreshResult> {
  const meta = getActiveConnection();
  const secrets = readActiveConnectionSecrets();
  const evmAddress = meta?.evmAddress?.trim();
  const privateKeyHex = secrets?.evmPrivateKeyHex?.trim();

  if (!meta || !evmAddress || !privateKeyHex) {
    return { ok: false, reason: 'no_wallet' };
  }

  const origin = resolveTokenServiceOrigin(options?.tokenServiceUrl ?? meta.tokenServiceOrigin);
  const privateKey = privateKeyHex.startsWith('0x') ? privateKeyHex : `0x${privateKeyHex}`;

  try {
    const challenge = await requestWalletLoginChallenge(origin, evmAddress);
    const signature = await signEvmMessage(privateKey, challenge.message);
    const out = await walletLogin(origin, {
      evmAddress,
      challengeId: challenge.challengeId,
      evmSignature: signature,
    });
    saveAccessToken(meta.id, out.accessToken, meta.email ?? out.email ?? '', out.expiresAt);
    applyActiveConnectionToEnv();
    return { ok: true, expiresAt: out.expiresAt };
  } catch (err) {
    if (err instanceof WalletLoginUnavailableError) {
      return { ok: false, reason: 'unsupported', message: err.message };
    }
    return {
      ok: false,
      reason: 'error',
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Best-effort: if the active access token is expired and a wallet is available,
 * silently renew it via wallet login. Never throws; callers proceed and let the
 * normal readiness checks surface any remaining problem.
 */
export async function ensureFreshTokenServiceToken(options?: {
  tokenServiceUrl?: string;
}): Promise<void> {
  const secrets = readActiveConnectionSecrets();
  if (!secrets?.accessToken || !isAccessTokenExpired(secrets)) {
    return;
  }
  await refreshAccessTokenViaWallet(options);
}
