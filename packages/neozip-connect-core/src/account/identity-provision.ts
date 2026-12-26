import { IdentityKeyTamperError } from "../archive/identity-key.js";
import { fetchCryptoSelf } from "../archive/crypto-self.js";
import type { ConnectionConfig } from "../product.js";
import {
  buildIdentityKeyInitMessage,
  wrapNewX25519Keypair,
} from "./identity-wrap.js";
import {
  IdentityKeyConflictError,
  completeIdentityKeyInit,
  getIdentityKeyBundle,
  requestIdentityKeyInitChallenge,
} from "neozip-blockchain/token-service";
import { rawEoaBytes, signEvmMessage } from "./wallet-evm.js";

export async function provisionWalletIdentityKey(params: {
  baseUrl: string;
  accessToken: string;
  walletId: number;
  evmPrivateKey: string;
  evmAddress: string;
}): Promise<{
  identityKeyId: number;
  x25519PublicKey: string;
  provisioned: boolean;
}> {
  const existing = await getIdentityKeyBundle(
    params.baseUrl,
    params.accessToken,
    params.walletId
  );
  if (existing.found) {
    return {
      identityKeyId: existing.identityKeyId,
      x25519PublicKey: existing.x25519PublicKey,
      provisioned: false,
    };
  }

  const eoaPriv = rawEoaBytes(params.evmPrivateKey);
  try {
    const wrap = wrapNewX25519Keypair({
      rawEoaPrivBytes: eoaPriv,
      evmAddress: params.evmAddress,
    });
    const bundleBody = {
      x25519PublicKeyB64: wrap.x25519PublicKeyB64,
      ...wrap.bundle,
    };

    const challenge = await requestIdentityKeyInitChallenge(
      params.baseUrl,
      params.accessToken,
      params.walletId,
      bundleBody
    );

    const expectedMessage = buildIdentityKeyInitMessage({
      walletId: params.walletId,
      challengeId: challenge.challengeId,
      evmAddress: params.evmAddress,
      formatVersion: wrap.bundle.wrapFormatVersion,
      x25519PublicKeyB64: wrap.x25519PublicKeyB64,
      wrappedSha256Hex: wrap.wrappedSha256Hex,
    });
    if (challenge.message !== expectedMessage) {
      throw new IdentityKeyTamperError(
        "Server init message does not match canonical form expected by this client."
      );
    }

    const evmSignature = await signEvmMessage(
      params.evmPrivateKey,
      challenge.message
    );

    try {
      const completed = await completeIdentityKeyInit(
        params.baseUrl,
        params.accessToken,
        params.walletId,
        bundleBody,
        challenge.challengeId,
        evmSignature
      );
      return {
        identityKeyId: completed.identityKeyId,
        x25519PublicKey: completed.x25519PublicKey,
        provisioned: true,
      };
    } catch (err) {
      if (err instanceof IdentityKeyConflictError) {
        const reloaded = await getIdentityKeyBundle(
          params.baseUrl,
          params.accessToken,
          params.walletId
        );
        if (reloaded.found) {
          return {
            identityKeyId: reloaded.identityKeyId,
            x25519PublicKey: reloaded.x25519PublicKey,
            provisioned: false,
          };
        }
      }
      throw err;
    }
  } finally {
    eoaPriv.fill(0);
  }
}

/** Sync profile metadata with live /crypto/self when token is available. */
export async function refreshIdentityFromCryptoSelf(
  config: ConnectionConfig
): Promise<{ identityKeyId: number | null; walletId: number | null }> {
  const self = await fetchCryptoSelf(config);
  if (!self.ok) {
    return { identityKeyId: null, walletId: null };
  }
  return {
    identityKeyId: self.data.identityKeyId,
    walletId: self.data.walletId,
  };
}
