import * as crypto from "node:crypto";
import * as os from "node:os";

const PROFILE_KDF_INFO = "NeoZip/McpProfileSecrets/v1";
const PROFILE_KDF_SALT = Buffer.from("NeoZipMcpProfileStoreSalt-v1", "utf8");

export function deriveProfileKey(): Buffer {
  const passphrase =
    process.env.NEOZIP_UNLOCK_PASSPHRASE?.trim() ||
    `${os.hostname()}:${os.userInfo().username}:neozip-mcp-profile`;
  const okm = crypto.hkdfSync(
    "sha256",
    Buffer.from(passphrase, "utf8"),
    PROFILE_KDF_SALT,
    PROFILE_KDF_INFO,
    32
  );
  return Buffer.from(okm);
}

export function encryptJson(payload: unknown): string {
  const key = deriveProfileKey();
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

export function decryptJson<T>(encrypted: string): T {
  const key = deriveProfileKey();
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
