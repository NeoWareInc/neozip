import { Wallet } from "ethers";

export interface EvmIdentity {
  address: string;
  privateKey: string;
  /** BIP-39 phrase when created from mnemonic or new wallet; null for raw hex import. */
  mnemonic: string | null;
}

export function generateEvmIdentity(): EvmIdentity {
  const wallet = Wallet.createRandom();
  return {
    address: wallet.address,
    privateKey: wallet.privateKey,
    mnemonic: wallet.mnemonic?.phrase ?? null,
  };
}

export function evmIdentityFromMnemonic(mnemonic: string): EvmIdentity {
  const phrase = mnemonic.trim().split(/\s+/).join(" ");
  const wallet = Wallet.fromPhrase(phrase);
  return {
    address: wallet.address,
    privateKey: wallet.privateKey,
    mnemonic: wallet.mnemonic?.phrase ?? phrase,
  };
}

export function evmIdentityFromPrivateKey(privateKey: string): EvmIdentity {
  const raw = privateKey.trim();
  const normalized = raw.startsWith("0x") ? raw : `0x${raw}`;
  const wallet = new Wallet(normalized);
  return {
    address: wallet.address,
    privateKey: wallet.privateKey,
    mnemonic: null,
  };
}

export function signEvmMessage(privateKey: string, message: string): Promise<string> {
  const wallet = new Wallet(privateKey);
  return wallet.signMessage(message);
}

export function rawEoaBytes(privateKey: string): Buffer {
  const stripped = privateKey.startsWith("0x")
    ? privateKey.slice(2)
    : privateKey;
  return Buffer.from(stripped, "hex");
}
