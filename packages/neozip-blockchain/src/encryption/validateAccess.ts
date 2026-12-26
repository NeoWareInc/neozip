/**
 * Validation of parsed `META-INF/ACCESS.NZIP` JSON, shared by the Node and browser
 * readers (AppNote §9.3.4 and §9.3.5).
 */

import { isEncryptionScheme, isIdentityType } from '../identity/types';
import type { AccessControlMetadata } from './types';

export function validateAccessMetadata(value: unknown): AccessControlMetadata {
  const parsed = value as AccessControlMetadata | null;
  if (!parsed?.version || !parsed.scheme || !Array.isArray(parsed.recipients)) {
    throw new Error('Invalid ACCESS.NZIP: missing version, scheme, or recipients');
  }
  if (!isEncryptionScheme(parsed.scheme)) {
    throw new Error(`Invalid ACCESS.NZIP: unknown scheme "${String(parsed.scheme)}"`);
  }
  if (parsed.recipients.length === 0) {
    throw new Error('Invalid ACCESS.NZIP: no recipients');
  }

  for (const r of parsed.recipients) {
    if (!r?.identityType || !isIdentityType(r.identityType)) {
      throw new Error(
        `Invalid ACCESS.NZIP recipient "${r?.identity ?? '?'}": unknown or missing identityType`,
      );
    }
    if (!r.wrappedKey || !r.ephemeralPublicKey || !r.keyAlgorithm) {
      throw new Error(
        `Invalid ACCESS.NZIP recipient "${r.identity}": missing wrappedKey, ephemeralPublicKey, or keyAlgorithm`,
      );
    }
  }

  const first = parsed.recipients[0].identityType;
  const other = parsed.recipients.find((r) => r.identityType !== first);
  if (parsed.version === '1.0' && other) {
    throw new Error(
      `Invalid ACCESS.NZIP: version 1.0 recipients must share one identityType (found "${first}" and "${other.identityType}")`,
    );
  }
  return parsed;
}
