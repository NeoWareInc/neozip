/**
 * Reserved NeoZip META-INF path helpers (APPNOTE §2.3).
 *
 * Path discovery / META-INF checks live in neozipkit.
 * Token / timestamp filenames live in neozip-blockchain/constants/metadata.
 * OTS path constants are local: neozip-blockchain ≥1.6 removed OpenTimestamps.
 */

import {
  META_MANIFEST_JSON,
  asciiPathEqualsIgnoreCase,
  findReservedMetaEntry,
  isMetaInfPath,
  isReservedMetaPath,
} from 'neozipkit';

export {
  META_MANIFEST_JSON as MANIFEST_JSON,
  asciiPathEqualsIgnoreCase,
  isMetaInfPath,
  isReservedMetaPath,
};

export {
  TOKEN_NZIP,
  TOKEN_NZIP_LEGACY,
  TS_SUBMIT_NZIP,
  TIMESTAMP_NZIP,
} from 'neozip-blockchain/constants/metadata';

/** Deprecated OpenTimestamps sidecar paths (recognition only; library OTS APIs removed in 1.6). */
export const TS_SUBMIT_OTS = 'META-INF/TS-SUBMIT.OTS';
export const TIMESTAMP_OTS = 'META-INF/TIMESTAMP.OTS';

/** ASCII case fold + normalize path separators for META path compare. */
export function asciiFoldMetaPath(path: string): string {
  return path.replace(/\\/g, '/').toLowerCase();
}

/** Case-insensitive path compare (also normalizes `\` → `/`). */
export function metaPathsEqual(a: string, b: string): boolean {
  return asciiFoldMetaPath(a) === asciiFoldMetaPath(b);
}

/** ASCII case-insensitive equality of an entry name against one or more canonical paths. */
export function entryFilenameEquals(
  filename: string | undefined | null,
  ...canonicalNames: string[]
): boolean {
  if (!filename) return false;
  const folded = asciiFoldMetaPath(filename);
  return canonicalNames.some((n) => asciiFoldMetaPath(n) === folded);
}

/** First matching reserved meta entry among preferred names (exact then case-folded). */
export function findEntryByMetaPaths<T extends { filename?: string }>(
  entries: T[],
  ...preferredCanonicalNames: string[]
): T | null {
  return findReservedMetaEntry(entries, preferredCanonicalNames);
}

export const RESERVED_META_PATHS = [
  'META-INF/TOKEN.NZIP',
  'META-INF/NZIP.TOKEN',
  'META-INF/TS-SUBMIT.NZIP',
  'META-INF/TIMESTAMP.NZIP',
  'META-INF/TS-SUBMIT.OTS',
  'META-INF/TIMESTAMP.OTS',
  'META-INF/manifest.json',
] as const;
