import { getAddress } from "ethers";
import { fetchCryptoSelf } from "../archive/crypto-self.js";
import type { ConnectionConfig } from "../product.js";
import type { EvmIdentity } from "../account/wallet-evm.js";
import {
  evmIdentityFromMnemonic,
  evmIdentityFromPrivateKey,
  generateEvmIdentity,
} from "../account/wallet-evm.js";
import {
  getActiveConnection,
  readActiveConnectionSecrets,
  saveEvmWallet,
} from "./store.js";
import type { ConnectionPublicMeta, ConnectionSecrets } from "./types.js";
import { needsPhoneVerification } from "./phone.js";
import { connectCommand } from "../product.js";

export function walletSetupHint(): string {
  return `Configure a Data Wallet first: ${connectCommand()} wallet create --ack-backup, wallet import-mnemonic, or wallet import-key. Or use finish --create-wallet to generate one (no recovery phrase shown).`;
}

export async function fetchServerLinkedWalletAddress(
  baseUrl: string,
  accessToken: string
): Promise<string | null> {
  const result = await fetchCryptoSelf(
    {
      tokenServiceAccessToken: accessToken,
      tokenServiceUrl: baseUrl,
    } as ConnectionConfig,
    { serverUrl: baseUrl }
  );
  if (!result.ok) return null;
  try {
    return getAddress(result.data.evmAddress);
  } catch {
    return null;
  }
}

export async function validateWalletImportAgainstServer(input: {
  origin: string;
  accessToken: string;
  derivedAddress: string;
  force?: boolean;
}): Promise<void> {
  if (input.force) return;
  const serverAddress = await fetchServerLinkedWalletAddress(
    input.origin,
    input.accessToken
  );
  if (!serverAddress) return;

  const derived = getAddress(input.derivedAddress);
  if (derived.toLowerCase() !== serverAddress.toLowerCase()) {
    throw new Error(
      `Imported wallet (${derived}) differs from the wallet linked on Token Service (${serverAddress}). ` +
        "Restore the correct recovery phrase or private key, or pass --force to replace the server wallet."
    );
  }
}

export function requireWalletPreconditions(
  conn: ConnectionPublicMeta,
  secrets: ConnectionSecrets | null
): void {
  if (!secrets?.accessToken || !conn.emailVerified) {
    throw new Error(`Verify email first. Run ${connectCommand()} verify.`);
  }
}

export async function requirePhonePreconditions(
  conn: ConnectionPublicMeta,
  origin: string
): Promise<void> {
  if (await needsPhoneVerification(conn, origin)) {
    throw new Error(
      `Phone verification required. Run ${connectCommand()} phone request and phone verify.`
    );
  }
}

export function walletAlreadyConfigured(conn: ConnectionPublicMeta, secrets: ConnectionSecrets | null): boolean {
  return Boolean(secrets?.evmPrivateKeyHex && conn.evmAddress);
}

export async function saveImportedWallet(
  connectionId: string,
  evm: EvmIdentity
): Promise<ConnectionPublicMeta> {
  return saveEvmWallet(connectionId, evm.privateKey, evm.address);
}

export function createLocalWalletIdentity(): EvmIdentity {
  const evm = generateEvmIdentity();
  if (!evm.mnemonic) {
    throw new Error("Failed to generate recovery phrase for new Data Wallet");
  }
  return evm;
}

export function importWalletFromMnemonic(mnemonic: string): EvmIdentity {
  return evmIdentityFromMnemonic(mnemonic);
}

export function importWalletFromPrivateKey(privateKey: string): EvmIdentity {
  return evmIdentityFromPrivateKey(privateKey);
}

export function activeWalletContext(): {
  conn: ConnectionPublicMeta;
  secrets: ConnectionSecrets;
  origin: string;
} {
  const conn = getActiveConnection();
  const secrets = readActiveConnectionSecrets();
  if (!conn || !secrets) {
    throw new Error(`No active connection. Run ${connectCommand()} first.`);
  }
  return { conn, secrets, origin: conn.tokenServiceOrigin };
}
