/**
 * Local orchestration for linking the Data Wallet to a Token Service account.
 *
 * The individual HTTP calls live in `neozip-blockchain/token-service`; this
 * module composes the challenge/complete pairs around a local EVM signer, since
 * signing requires the wallet's private key, which never leaves the CLI host.
 */
import {
  requestWalletEnsureChallenge,
  completeWalletEnsure,
  requestWalletAttachChallenge,
  completeWalletAttach,
} from "neozip-blockchain/token-service";
import { signEvmMessage } from "./wallet-evm.js";

/**
 * Ensure a wallet record exists for `evmAddress` and attach it to the
 * authenticated account as the primary wallet, signing both challenges locally.
 */
export async function runWalletEnsureAndAttach(
  baseUrl: string,
  accessToken: string,
  evmPrivateKey: string,
  evmAddress: string
): Promise<{ walletId: number; evmAddress: string; linkId: number }> {
  const ensureCh = await requestWalletEnsureChallenge(baseUrl, evmAddress);
  const ensureSig = await signEvmMessage(evmPrivateKey, ensureCh.message);
  const ensured = await completeWalletEnsure(baseUrl, {
    evmAddress,
    challengeId: ensureCh.challengeId,
    evmSignature: ensureSig,
  });
  const attachCh = await requestWalletAttachChallenge(
    baseUrl,
    accessToken,
    ensured.walletId
  );
  const attachSig = await signEvmMessage(evmPrivateKey, attachCh.message);
  const { linkId } = await completeWalletAttach(baseUrl, accessToken, ensured.walletId, {
    challengeId: attachCh.challengeId,
    evmSignature: attachSig,
  });
  return { walletId: ensured.walletId, evmAddress: ensured.evmAddress, linkId };
}
