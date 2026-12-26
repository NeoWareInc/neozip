// ======================================
//  readerPolicy.ts — what every extract/test path checks before decrypting
// ======================================

import type ZipEntry from '../ZipEntry';
import { CMP_METHOD, GP_FLAG } from '../constants/Headers';

const AES_STRENGTH_NAMES: Record<number, string> = { 1: 'AES-128', 2: 'AES-192' };

export type EntryDecryption = 'none' | 'aes' | 'zipcrypto';

/**
 * Choose how to decrypt `entry` (NEOZIP_APPNOTE §9.2 rule 5). Throws when the kit
 * cannot decrypt it, so ciphertext is never returned as plaintext and an unsupported
 * scheme is not reported as a wrong password.
 */
export function entryDecryption(entry: ZipEntry, password: string | null | undefined): EntryDecryption {
  if (!entry.isEncrypted && (entry.bitFlags & GP_FLAG.ENCRYPTED) === 0) return 'none';

  const winZipAes = entry.cmpMethod === CMP_METHOD.AES_ENCRYPT || entry.aesVersion > 0;
  const aes = entry.neoCryptoAlgorithm > 0 || winZipAes;
  if (!aes && (entry.bitFlags & GP_FLAG.STRONG_ENCRYPT) !== 0) {
    throw new Error(`Unsupported encryption (PKWARE strong encryption): ${entry.filename}`);
  }
  if (entry.neoCryptoAlgorithm === 0 && winZipAes && entry.aesStrength !== 3) {
    const name = AES_STRENGTH_NAMES[entry.aesStrength] ?? `strength ${entry.aesStrength}`;
    throw new Error(`Unsupported AES strength (${name}, only AES-256 is supported): ${entry.filename}`);
  }
  if (!password) {
    throw new Error(`Entry is encrypted and needs a password: ${entry.filename}`);
  }
  return aes ? 'aes' : 'zipcrypto';
}

/**
 * WinZip AE-2 stores a CRC-32 of 0 that must not be checked; the authentication code
 * and any 0x014E digest protect the entry instead (NEOZIP_APPNOTE §7.5, §9.2.2).
 */
export function skipsHashCheck(entry: ZipEntry, requested: boolean | undefined): boolean | undefined {
  return entry.aesVersion === 2 && !entry.sha256 ? true : requested;
}
