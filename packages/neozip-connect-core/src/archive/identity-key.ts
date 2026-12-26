import * as crypto from "node:crypto";
import { Wallet } from "ethers";
import {
  WRAP_AEAD,
  WRAP_FORMAT_VERSION,
  WRAP_IV_LEN,
  WRAP_KDF_INFO,
  WRAP_KDF_SALT_LEN,
  X25519_SPKI_PREFIX,
} from "../constants/wallet-identity.js";
import { fetchCryptoSelf } from "./crypto-self.js";
import { resolveTokenServiceBaseUrl } from "./recipient-lookup.js";
import type { ConnectionConfig } from "../product.js";

export interface WrapBundle {
  wrappedPrivateKeyB64: string;
  wrapFormatVersion: number;
  wrapKdfInfo: string;
  wrapKdfSaltB64: string;
  wrapAead: string;
  wrapIvB64: string;
  wrapAadB64: string;
}

export class IdentityKeyTamperError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IdentityKeyTamperError";
  }
}

export class IdentityKeyVersionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IdentityKeyVersionError";
  }
}

function buildCanonicalAad(params: {
  evmAddress: string;
  x25519SpkiDer: Buffer;
}): Buffer {
  const lowerAddr = params.evmAddress.toLowerCase();
  const addrBytes = Buffer.from(lowerAddr, "ascii");
  if (params.x25519SpkiDer.length !== 44) {
    throw new Error(
      `Unexpected SPKI DER length ${params.x25519SpkiDer.length}, expected 44 bytes`
    );
  }
  return Buffer.concat([
    addrBytes,
    Buffer.from([WRAP_FORMAT_VERSION]),
    params.x25519SpkiDer,
  ]);
}

function deriveKek(rawEoaPrivBytes: Buffer, saltB64: string): Buffer {
  if (rawEoaPrivBytes.length !== 32) {
    throw new Error("EOA private key must be 32 bytes");
  }
  const salt = Buffer.from(saltB64, "base64");
  if (salt.length !== WRAP_KDF_SALT_LEN) {
    throw new Error(`Wrap KDF salt must be ${WRAP_KDF_SALT_LEN} bytes`);
  }
  const okm = crypto.hkdfSync(
    "sha256",
    rawEoaPrivBytes,
    salt,
    WRAP_KDF_INFO,
    32
  );
  return Buffer.from(okm);
}

function pkcs8FromRaw(rawPriv: Buffer): Buffer {
  const prefix = Buffer.from("302e020100300506032b656e04200420", "hex");
  return Buffer.concat([prefix, rawPriv]);
}

export function unwrapX25519PrivateKey(params: {
  rawEoaPrivBytes: Buffer;
  bundle: WrapBundle;
  expectedEvmAddress: string;
  expectedSpkiDerB64: string;
}): Buffer {
  const { bundle } = params;

  if (bundle.wrapFormatVersion !== WRAP_FORMAT_VERSION) {
    throw new IdentityKeyVersionError(
      `Unsupported wrap format version ${bundle.wrapFormatVersion}`
    );
  }
  if (bundle.wrapAead !== WRAP_AEAD || bundle.wrapKdfInfo !== WRAP_KDF_INFO) {
    throw new IdentityKeyVersionError("Unsupported wrap format");
  }

  const expectedSpki = Buffer.from(params.expectedSpkiDerB64, "base64");
  if (
    expectedSpki.length !== 44 ||
    !expectedSpki.subarray(0, X25519_SPKI_PREFIX.length).equals(X25519_SPKI_PREFIX)
  ) {
    throw new IdentityKeyTamperError("Invalid server X25519 SPKI");
  }

  const recomputedAad = buildCanonicalAad({
    evmAddress: params.expectedEvmAddress,
    x25519SpkiDer: expectedSpki,
  });
  const advertisedAad = Buffer.from(bundle.wrapAadB64, "base64");
  if (
    advertisedAad.length !== recomputedAad.length ||
    !crypto.timingSafeEqual(advertisedAad, recomputedAad)
  ) {
    throw new IdentityKeyTamperError("Wrap AAD does not match local recomputation");
  }

  const kek = deriveKek(params.rawEoaPrivBytes, bundle.wrapKdfSaltB64);
  const iv = Buffer.from(bundle.wrapIvB64, "base64");
  if (iv.length !== WRAP_IV_LEN) {
    kek.fill(0);
    throw new IdentityKeyVersionError(`Invalid wrap IV length ${iv.length}`);
  }

  const wrapped = Buffer.from(bundle.wrappedPrivateKeyB64, "base64");
  const ct = wrapped.subarray(0, wrapped.length - 16);
  const tag = wrapped.subarray(wrapped.length - 16);

  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", kek, iv);
    decipher.setAAD(recomputedAad);
    decipher.setAuthTag(tag);
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
    if (pt.length !== 32) {
      pt.fill(0);
      throw new IdentityKeyTamperError("Unwrapped key length is not 32 bytes");
    }
    return pt;
  } finally {
    kek.fill(0);
  }
}

async function fetchJson<T>(
  url: string,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const response = await fetch(url, init);
  const ct = response.headers.get("content-type") || "";
  if (!ct.includes("json")) {
    return { ok: response.ok, status: response.status, data: null };
  }
  try {
    return {
      ok: response.ok,
      status: response.status,
      data: (await response.json()) as T,
    };
  } catch {
    return { ok: response.ok, status: response.status, data: null };
  }
}

async function loadIdentityKeyFromWallet(
  config: ConnectionConfig
): Promise<string> {
  const accessToken = config.tokenServiceAccessToken?.trim();
  const walletKey = config.walletKey?.trim();
  if (!accessToken || !walletKey) {
    throw new Error(
      "Wallet identity key requires NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN and NEOZIP_WALLET_PASSKEY in MCP env."
    );
  }

  const self = await fetchCryptoSelf(config);
  if (!self.ok) {
    throw new Error(
      self.hint
        ? `${self.error} (${self.hint})`
        : self.error
    );
  }

  const walletId = self.data.walletId;
  const expectedSpkiB64 = self.data.x25519PublicKey;

  const baseUrl = resolveTokenServiceBaseUrl(config);
  const auth = { Authorization: `Bearer ${accessToken}` };

  const keyRes = await fetchJson<{
    success?: boolean;
    identityKey?: WrapBundle & {
      evmAddress?: string;
      x25519PublicKey?: string;
    };
    error?: string;
  }>(`${baseUrl}/identity/wallets/${walletId}/identity-key`, {
    headers: auth,
  });

  if (!keyRes.ok || !keyRes.data?.success || !keyRes.data.identityKey) {
    throw new Error(
      keyRes.data?.error ||
        `Failed to fetch identity key (HTTP ${keyRes.status})`
    );
  }

  const bundle = keyRes.data.identityKey;
  const wallet = new Wallet(walletKey);
  const rawEoa = Buffer.from(
    wallet.privateKey.startsWith("0x")
      ? wallet.privateKey.slice(2)
      : wallet.privateKey,
    "hex"
  );

  const expectedAddr = bundle.evmAddress || wallet.address;
  let x25519Private: Buffer | null = null;
  try {
    x25519Private = unwrapX25519PrivateKey({
      rawEoaPrivBytes: rawEoa,
      bundle,
      expectedEvmAddress: expectedAddr,
      expectedSpkiDerB64: expectedSpkiB64,
    });
    const hex = x25519Private.toString("hex");
    return hex;
  } finally {
    rawEoa.fill(0);
    if (x25519Private) x25519Private.fill(0);
  }
}

export function hasConfiguredIdentityKey(config: ConnectionConfig): boolean {
  return Boolean(
    config.identityPrivateKeyHex?.trim() ||
      (config.tokenServiceAccessToken?.trim() && config.walletKey?.trim())
  );
}

/**
 * Resolve X25519 private key hex for recipient-encrypted archives.
 * Never pass through MCP tool arguments — env/config only.
 */
export async function resolveIdentityPrivateKeyHex(
  config: ConnectionConfig
): Promise<string | null> {
  const envHex = config.identityPrivateKeyHex?.trim();
  if (envHex) {
    const clean = envHex.startsWith("0x") ? envHex.slice(2) : envHex;
    if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
      throw new Error(
        "NEOZIP_IDENTITY_PRIVATE_KEY_HEX must be 64 hex characters (32-byte X25519 key)"
      );
    }
    return clean.toLowerCase();
  }

  if (config.tokenServiceAccessToken && config.walletKey) {
    return loadIdentityKeyFromWallet(config);
  }

  return null;
}
