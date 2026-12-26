import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Wallet } from 'ethers';
import {
  getActiveConnection,
  getActiveConnectionId,
  readActiveConnectionSecrets,
  saveEvmWallet,
  updateConnection,
} from 'neozip-connect-core';

/** Legacy ~/.neozip/wallet.json shape (migration only). */
export interface LegacyWalletJson {
  wallet?: { privateKey?: string; network?: string };
  rpc?: Record<string, string | undefined>;
  gas?: { multiplier?: number; maxPriceGwei?: number };
  debug?: { verbose?: boolean; enabled?: boolean };
}

const WALLET_JSON = path.join(os.homedir(), '.neozip', 'wallet.json');
const WALLET_JSON_MIGRATED = `${WALLET_JSON}.migrated`;

const LEGACY_RPC_KEY_TO_NETWORK: Record<string, string> = {
  baseSepolia: 'base-sepolia',
  baseMainnet: 'base-mainnet',
};

export function walletJsonExists(): boolean {
  return fs.existsSync(WALLET_JSON);
}

export function loadWalletJson(): LegacyWalletJson | null {
  if (!walletJsonExists()) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(WALLET_JSON, 'utf8')) as LegacyWalletJson;
  } catch {
    return null;
  }
}

export function archiveWalletJson(): boolean {
  if (!walletJsonExists()) {
    return false;
  }
  try {
    if (fs.existsSync(WALLET_JSON_MIGRATED)) {
      fs.unlinkSync(WALLET_JSON_MIGRATED);
    }
    fs.renameSync(WALLET_JSON, WALLET_JSON_MIGRATED);
    return true;
  } catch {
    return false;
  }
}

export function migrateFromWalletJson(): {
  migratedPrefs: boolean;
  importedKey: boolean;
  archived: boolean;
  messages: string[];
} {
  const legacy = loadWalletJson();
  if (!legacy) {
    return { migratedPrefs: false, importedKey: false, archived: false, messages: [] };
  }

  const messages: string[] = [];
  let migratedPrefs = false;
  let importedKey = false;
  const connectionId = getActiveConnectionId();
  const meta = getActiveConnection();
  const secrets = readActiveConnectionSecrets();

  if (connectionId && meta) {
    const patch: Parameters<typeof updateConnection>[1] = {};
    if (legacy.wallet?.network && !meta.defaultNetwork) {
      patch.defaultNetwork = legacy.wallet.network;
      migratedPrefs = true;
    }
    if (legacy.rpc && Object.keys(legacy.rpc).length > 0) {
      const rpcOverrides = { ...(meta.rpcOverrides ?? {}) };
      for (const [key, url] of Object.entries(legacy.rpc)) {
        if (!url?.trim()) continue;
        const networkKey = LEGACY_RPC_KEY_TO_NETWORK[key] ?? key;
        if (!rpcOverrides[networkKey]) {
          rpcOverrides[networkKey] = url.trim();
          migratedPrefs = true;
        }
      }
      if (Object.keys(rpcOverrides).length > 0) {
        patch.rpcOverrides = rpcOverrides;
      }
    }
    if (legacy.gas && !meta.gas) {
      patch.gas = legacy.gas;
      migratedPrefs = true;
    }
    if (legacy.debug && !meta.debug) {
      patch.debug = legacy.debug;
      migratedPrefs = true;
    }
    if (Object.keys(patch).length > 0) {
      updateConnection(connectionId, patch);
      messages.push('Imported wallet.json preferences into active connection.');
    }

    const privateKey = legacy.wallet?.privateKey?.trim();
    if (privateKey && !secrets?.evmPrivateKeyHex) {
      if (meta.emailVerified && secrets?.accessToken) {
        try {
          const normalized = privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`;
          const wallet = new Wallet(normalized);
          saveEvmWallet(connectionId, wallet.privateKey, wallet.address);
          importedKey = true;
          messages.push(
            `Imported wallet private key (${wallet.address}). Run neozip connect finish if linking is incomplete.`
          );
        } catch (err) {
          messages.push(
            `Could not import wallet key: ${err instanceof Error ? err.message : String(err)}. Run: neozip connect wallet import-key`
          );
        }
      } else {
        messages.push(
          'wallet.json contains a private key but connection email is not verified. Run neozip connect, then: neozip connect wallet import-key --private-key 0x...'
        );
      }
    } else if (privateKey && secrets?.evmPrivateKeyHex) {
      messages.push('Skipped wallet.json private key (connection store already has a wallet).');
    }
  } else if (legacy.wallet?.privateKey || legacy.wallet?.network) {
    messages.push(
      'wallet.json found but no active connection. Run neozip connect first, then neozip connect migrate.'
    );
  }

  const archived = migratedPrefs || importedKey ? archiveWalletJson() : false;
  if (archived) {
    messages.push(`Archived ${WALLET_JSON} → wallet.json.migrated`);
  }

  return { migratedPrefs, importedKey, archived, messages };
}
