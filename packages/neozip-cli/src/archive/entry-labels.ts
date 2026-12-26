/** Display helpers that neozip, neounzip and neolist share. */

import { HDR_ID } from 'neozipkit';

const PRUNE_METHOD_EXTRA_VERSION = 1;

/** Encryption of an entry for text output, or `null` when it is not encrypted. */
export function encryptionLabel(entry: {
  isEncrypted?: boolean;
  neoCryptoAlgorithm?: number;
  aesVersion?: number;
  cmpMethod?: number;
}): 'NeoEncrypt AES-256' | 'WinZip AES-256' | 'PKZIP' | null {
  if (!entry.isEncrypted) return null;
  if ((entry.neoCryptoAlgorithm ?? 0) > 0) return 'NeoEncrypt AES-256';
  if ((entry.aesVersion ?? 0) > 0 || entry.cmpMethod === 99) return 'WinZip AES-256';
  return 'PKZIP';
}

/** Extra Field 0x034E: real payload codec of a prune or prune-item entry. */
export function readPruneRealMethod(extraField?: Buffer | null): number | null {
  if (!extraField) return null;
  for (let i = 0; i + 4 <= extraField.length;) {
    const id = extraField.readUInt16LE(i);
    const len = extraField.readUInt16LE(i + 2);
    if (id === HDR_ID.PRUNE_METHOD && len >= 4 && i + 4 + len <= extraField.length) {
      if (extraField.readUInt8(i + 4) === PRUNE_METHOD_EXTRA_VERSION) {
        return extraField.readUInt16LE(i + 6);
      }
    }
    i += 4 + len;
  }
  return null;
}
