import * as crypto from "node:crypto";
import {
  WRAP_AEAD,
  WRAP_FORMAT_VERSION,
  WRAP_IV_LEN,
  WRAP_KDF_INFO,
  WRAP_KDF_SALT_LEN,
  X25519_SPKI_PREFIX,
} from "../constants/wallet-identity.js";
import type { WrapBundle } from "../archive/identity-key.js";

function buildCanonicalAad(params: {
  evmAddress: string;
  x25519SpkiDer: Buffer;
}): Buffer {
  const lowerAddr = params.evmAddress.toLowerCase();
  const addrBytes = Buffer.from(lowerAddr, "ascii");
  return Buffer.concat([
    addrBytes,
    Buffer.from([WRAP_FORMAT_VERSION]),
    params.x25519SpkiDer,
  ]);
}

function deriveKek(rawEoaPrivBytes: Buffer, saltB64: string): Buffer {
  const salt = Buffer.from(saltB64, "base64");
  if (salt.length !== WRAP_KDF_SALT_LEN) {
    throw new Error(`Wrap KDF salt must be ${WRAP_KDF_SALT_LEN} bytes`);
  }
  return Buffer.from(
    crypto.hkdfSync("sha256", rawEoaPrivBytes, salt, WRAP_KDF_INFO, 32)
  );
}

function sha256Hex(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function buildIdentityKeyInitMessage(params: {
  walletId: number;
  challengeId: string;
  evmAddress: string;
  formatVersion: number;
  x25519PublicKeyB64: string;
  wrappedSha256Hex: string;
}): string {
  return [
    "NeoZip Token Service identity key init",
    `walletId:${params.walletId}`,
    `challenge:${params.challengeId}`,
    `address:${params.evmAddress.toLowerCase()}`,
    `formatVersion:${params.formatVersion}`,
    `x25519:${params.x25519PublicKeyB64}`,
    `wrappedSha256:${params.wrappedSha256Hex}`,
  ].join("\n");
}

export function wrapNewX25519Keypair(params: {
  rawEoaPrivBytes: Buffer;
  evmAddress: string;
}): {
  bundle: WrapBundle;
  x25519PublicKeyB64: string;
  wrappedSha256Hex: string;
} {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("x25519");
  const spkiDer = publicKey.export({ type: "spki", format: "der" }) as Buffer;
  const pkcs8Der = privateKey.export({ type: "pkcs8", format: "der" }) as Buffer;
  const rawPriv = pkcs8Der.subarray(pkcs8Der.length - 32);

  const saltB64 = crypto.randomBytes(WRAP_KDF_SALT_LEN).toString("base64");
  const ivB64 = crypto.randomBytes(WRAP_IV_LEN).toString("base64");
  const aad = buildCanonicalAad({
    evmAddress: params.evmAddress,
    x25519SpkiDer: spkiDer,
  });
  const kek = deriveKek(params.rawEoaPrivBytes, saltB64);
  const iv = Buffer.from(ivB64, "base64");
  const cipher = crypto.createCipheriv("aes-256-gcm", kek, iv);
  cipher.setAAD(aad);
  const ct = Buffer.concat([cipher.update(rawPriv), cipher.final()]);
  const tag = cipher.getAuthTag();
  const wrapped = Buffer.concat([ct, tag]);
  kek.fill(0);
  rawPriv.fill(0);
  pkcs8Der.fill(0);

  const bundle: WrapBundle = {
    wrappedPrivateKeyB64: wrapped.toString("base64"),
    wrapFormatVersion: WRAP_FORMAT_VERSION,
    wrapKdfInfo: WRAP_KDF_INFO,
    wrapKdfSaltB64: saltB64,
    wrapAead: WRAP_AEAD,
    wrapIvB64: ivB64,
    wrapAadB64: aad.toString("base64"),
  };

  return {
    bundle,
    x25519PublicKeyB64: spkiDer.toString("base64"),
    wrappedSha256Hex: sha256Hex(wrapped),
  };
}
