import { ZipkitNode } from "../neozipkit-node.js";
import { extractEntryToBuffer } from "./extract-entry-buffer.js";

async function closeZipHandle(zip: any): Promise<void> {
  try {
    if (zip && typeof zip.closeFile === "function") {
      await zip.closeFile();
    }
  } catch {
    // ignore
  }
}

export type PasswordEncryptionMethod = "zipcrypto" | "aes256" | "neo-aes256";

/** Standard password for fixtures, smoke tests, and cursor scenarios (not for production). */
export const FIXTURE_TEST_PASSWORD = "test-password";

export const DEFAULT_PASSWORD_ENCRYPTION_METHOD: PasswordEncryptionMethod =
  "neo-aes256";

const STRENGTH_TO_METHOD: Record<1 | 2 | 3, PasswordEncryptionMethod> = {
  1: "zipcrypto",
  2: "aes256",
  3: "neo-aes256",
};

export interface CompressEncryptionInput {
  password?: string;
  encryptionMethod?: PasswordEncryptionMethod;
  encryptionStrength?: 1 | 2 | 3;
}

export interface ResolvedCompressEncryption {
  password?: string;
  encryptionMethod?: PasswordEncryptionMethod;
}

export function resolveEncryptionOptions(
  input: CompressEncryptionInput
): ResolvedCompressEncryption {
  const password = input.password?.trim() || undefined;
  const hasMethod = input.encryptionMethod != null;
  const hasStrength = input.encryptionStrength != null;

  if ((hasMethod || hasStrength) && !password) {
    throw new Error(
      "Password required when options.encryptionMethod or options.encryptionStrength is set."
    );
  }

  if (!password) {
    return {};
  }

  let encryptionMethod: PasswordEncryptionMethod =
    DEFAULT_PASSWORD_ENCRYPTION_METHOD;

  if (hasMethod) {
    encryptionMethod = input.encryptionMethod!;
  } else if (hasStrength) {
    encryptionMethod = STRENGTH_TO_METHOD[input.encryptionStrength!];
  }

  return { password, encryptionMethod };
}

/** neozipkit decrypt: set password on the ZipkitNode instance after load. */
export function applyArchivePassword(zip: unknown, password?: string): void {
  const key = password?.trim();
  if (!key) return;
  (zip as { password?: string }).password = key;
}

export function isEntryEncrypted(entry: {
  encrypted?: boolean;
  isEncrypted?: boolean;
}): boolean {
  return Boolean(entry.encrypted ?? entry.isEncrypted);
}

export function getEntryEncryptionLabel(entry: {
  encrypted?: boolean;
  isEncrypted?: boolean;
  aesVersion?: number;
  neoCryptoAlgorithm?: number;
}): string | undefined {
  if (!isEntryEncrypted(entry)) return undefined;

  if ((entry.neoCryptoAlgorithm ?? 0) > 0) {
    return "NeoZip AES";
  }

  const aesVersion = entry.aesVersion ?? 0;
  if (aesVersion === 1) return "AES-128";
  if (aesVersion === 2) return "AES-192";
  if (aesVersion >= 3) return "AES-256";

  return "ZipCrypto";
}

export function encryptionMethodDisplayName(
  method: PasswordEncryptionMethod
): string {
  switch (method) {
    case "zipcrypto":
      return "PKZIP (ZipCrypto)";
    case "aes256":
      return "WinZip AES-256";
    case "neo-aes256":
      return "NeoZip AES-256";
  }
}

export interface PasswordDecryptVerification {
  encryptedEntryCount: number;
  verified: number;
  failed: string[];
  wrongPasswordRejected: boolean;
}

function payloadEncryptedEntries(
  entries: any[],
  skipEntry?: (name: string) => boolean
): any[] {
  return entries.filter((entry) => {
    if (entry.isDirectory) return false;
    const name = entry.fileName || entry.filename || "";
    if (skipEntry?.(name)) return false;
    return isEntryEncrypted(entry);
  });
}

/**
 * Decrypt encrypted payload entries with the given password and confirm a wrong
 * password does not yield the same plaintext.
 */
export async function verifyEncryptedArchivePassword(
  archivePath: string,
  zipWithPassword: any,
  entries: any[],
  password: string,
  skipEntry?: (name: string) => boolean
): Promise<PasswordDecryptVerification> {
  const encrypted = payloadEncryptedEntries(entries, skipEntry);
  const failed: string[] = [];
  let verified = 0;
  let wrongPasswordRejected = true;

  if (encrypted.length === 0) {
    return {
      encryptedEntryCount: 0,
      verified: 0,
      failed: [],
      wrongPasswordRejected: true,
    };
  }

  const goodBuffers = new Map<string, Buffer>();

  for (const entry of encrypted) {
    const name = entry.fileName || entry.filename || "";
    try {
      const buf = await extractEntryToBuffer(zipWithPassword, entry);
      if (buf.length === 0) {
        failed.push(`${name}: decrypt produced empty data`);
        continue;
      }
      goodBuffers.set(name, buf);
      verified++;
    } catch (err) {
      failed.push(
        `${name}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  const sample = encrypted[0];
  const sampleName = sample.fileName || sample.filename || "";

  const zipNoPassword = new ZipkitNode();
  await zipNoPassword.loadZipFile(archivePath);
  try {
    const withoutPwd = await extractEntryToBuffer(zipNoPassword, sample);
    const good = goodBuffers.get(sampleName);
    if (good && withoutPwd.length > 0 && withoutPwd.equals(good)) {
      wrongPasswordRejected = false;
      failed.push(
        `${sampleName}: decrypt without password matched password-protected plaintext`
      );
    }
  } catch {
    // Expected when decryption requires a password
  } finally {
    await closeZipHandle(zipNoPassword);
  }

  const zipWrongPassword = new ZipkitNode();
  await zipWrongPassword.loadZipFile(archivePath);
  applyArchivePassword(zipWrongPassword, `${password}-invalid`);
  try {
    const wrongPwd = await extractEntryToBuffer(zipWrongPassword, sample);
    const good = goodBuffers.get(sampleName);
    if (good && wrongPwd.length > 0 && wrongPwd.equals(good)) {
      wrongPasswordRejected = false;
      failed.push(
        `${sampleName}: wrong password produced same plaintext as correct password`
      );
    }
  } catch {
    // Expected for wrong password
  } finally {
    await closeZipHandle(zipWrongPassword);
  }

  return {
    encryptedEntryCount: encrypted.length,
    verified,
    failed,
    wrongPasswordRejected,
  };
}

export function formatPasswordDecryptVerification(
  result: PasswordDecryptVerification
): string[] {
  const lines: string[] = [];
  if (result.encryptedEntryCount === 0) {
    lines.push("Password verification: skipped (no encrypted payload entries)");
    return lines;
  }
  lines.push(
    `Password verification: ${result.verified}/${result.encryptedEntryCount} entries decrypted`
  );
  if (result.wrongPasswordRejected) {
    lines.push("Wrong-password check: PASSED");
  } else {
    lines.push("Wrong-password check: FAILED");
  }
  for (const msg of result.failed) {
    lines.push(`  FAIL: ${msg}`);
  }
  const passed =
    result.failed.length === 0 &&
    result.verified === result.encryptedEntryCount &&
    result.wrongPasswordRejected;
  lines.push(
    `Password decrypt verification: ${passed ? "PASSED" : "FAILED"}`
  );
  return lines;
}
