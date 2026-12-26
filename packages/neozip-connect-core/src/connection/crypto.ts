import * as crypto from "node:crypto";
import * as os from "node:os";

const CONNECTION_KDF_INFO = "NeoZip/ConnectionSecrets/v1";
const CONNECTION_KDF_SALT = Buffer.from("NeoZipConnectionStoreSalt-v1", "utf8");

/** Machine-local default when NEOZIP_UNLOCK_PASSPHRASE is unset. */
export function machineUnlockPassphrase(): string {
  return `${os.hostname()}:${os.userInfo().username}:neozip-connection`;
}

export function usesCustomUnlockPassphrase(): boolean {
  return Boolean(process.env.NEOZIP_UNLOCK_PASSPHRASE?.trim());
}

/** Passphrase for encrypting connection secrets at rest. */
export function resolveUnlockPassphrase(): string {
  return process.env.NEOZIP_UNLOCK_PASSPHRASE?.trim() || machineUnlockPassphrase();
}

function deriveKey(): Buffer {
  const passphrase = resolveUnlockPassphrase();
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(passphrase, "utf8"),
      CONNECTION_KDF_SALT,
      CONNECTION_KDF_INFO,
      32
    )
  );
}

export function encryptSecrets(payload: unknown): string {
  const key = deriveKey();
  const iv = crypto.randomBytes(12);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  try {
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    return JSON.stringify({
      v: 1,
      iv: iv.toString("base64"),
      tag: tag.toString("base64"),
      data: ct.toString("base64"),
    });
  } finally {
    key.fill(0);
    plaintext.fill(0);
  }
}

export function decryptSecrets<T>(encrypted: string): T {
  const key = deriveKey();
  const parsed = JSON.parse(encrypted) as {
    v: number;
    iv: string;
    tag: string;
    data: string;
  };
  const iv = Buffer.from(parsed.iv, "base64");
  const tag = Buffer.from(parsed.tag, "base64");
  const ct = Buffer.from(parsed.data, "base64");
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
    return JSON.parse(pt.toString("utf8")) as T;
  } finally {
    key.fill(0);
  }
}
