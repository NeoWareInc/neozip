/**
 * Sidecar lifecycle conflict rules (APPNOTE §8.4 / §8.6). Pure — no ZIP I/O.
 */

import {
  TS_SUBMIT_NZIP,
  TIMESTAMP_NZIP,
  TOKEN_NZIP,
  TOKEN_NZIP_LEGACY,
} from '../constants/metadata';

export const PROFILE_TIMESTAMPED = 'timestamped';
export const PROFILE_TOKENIZED = 'tokenized';

/** ASCII case-insensitive META-INF name compare (APPNOTE §2.3). */
export function sameSidecarName(a: string, b: string): boolean {
  return a === b || a.toLowerCase() === b.toLowerCase();
}

export function hasSidecarName(names: readonly string[], target: string): boolean {
  return names.some((n) => sameSidecarName(n, target));
}

/**
 * Sidecars that become stale when `added` is written (AppNote §8.4 / §8.6):
 *
 * | adding       | removed                                   | kept        |
 * | ------------ | ----------------------------------------- | ----------- |
 * | `TS-SUBMIT`  | `TIMESTAMP`, `TOKEN`, legacy `NZIP.TOKEN` | —           |
 * | `TIMESTAMP`  | `TS-SUBMIT`                               | `TOKEN`     |
 * | `TOKEN`      | `TS-SUBMIT`, legacy `NZIP.TOKEN`          | `TIMESTAMP` |
 *
 * A fresh submit starts a new lifecycle for the (possibly changed) root, so
 * older proofs are dropped. A mint supersedes the pending submit but keeps the
 * confirmed `TIMESTAMP.NZIP` (TOKEN's `timestampProof` binds the same root).
 */
export function conflictingSidecars(added: readonly string[]): string[] {
  const out = new Set<string>();
  if (hasSidecarName(added, TS_SUBMIT_NZIP)) {
    out.add(TIMESTAMP_NZIP);
    out.add(TOKEN_NZIP);
    out.add(TOKEN_NZIP_LEGACY);
  }
  if (hasSidecarName(added, TIMESTAMP_NZIP)) {
    out.add(TS_SUBMIT_NZIP);
  }
  if (hasSidecarName(added, TOKEN_NZIP)) {
    out.add(TS_SUBMIT_NZIP);
    out.add(TOKEN_NZIP_LEGACY);
  }
  return [...out];
}
