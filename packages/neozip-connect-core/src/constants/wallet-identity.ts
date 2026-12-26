/** Wallet-encrypted X25519 identity key wrap format (Token Service API_IDENTITY.md). */
export const WRAP_FORMAT_VERSION = 1;
export const WRAP_KDF_INFO = "NeoZip/WalletEncIK/v1";
export const WRAP_AEAD = "AES-256-GCM";
export const WRAP_KDF_SALT_LEN = 32;
export const WRAP_IV_LEN = 12;

/** SPKI-DER prefix for X25519 public keys (12 bytes). */
export const X25519_SPKI_PREFIX = Buffer.from(
  "302a300506032b656e032100",
  "hex"
);

/** neozipkit-pro identity type for Token Service email recipients. */
export const TOKEN_SERVICE_RECIPIENT_IDENTITY_TYPE = "zipstamp" as const;
