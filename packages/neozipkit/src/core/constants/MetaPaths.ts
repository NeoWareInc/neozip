/**
 * NeoZip reserved META-INF paths and ASCII case-insensitive discovery.
 * Matches NEOZIP_APPNOTE.md §2.3: writers emit canonical spellings; readers fold case.
 */

/** Canonical writers MUST emit these spellings. */
export const META_TOKEN_NZIP = 'META-INF/TOKEN.NZIP';
export const META_TOKEN_NZIP_LEGACY = 'META-INF/NZIP.TOKEN';
export const META_TS_SUBMIT_NZIP = 'META-INF/TS-SUBMIT.NZIP';
export const META_TIMESTAMP_NZIP = 'META-INF/TIMESTAMP.NZIP';
export const META_MANIFEST_JSON = 'META-INF/manifest.json';
/** Recipient-encryption key wrap metadata (APPNOTE §9.3). */
export const META_ACCESS_NZIP = 'META-INF/ACCESS.NZIP';
/** Part-pruned archive descriptor (APPNOTE §9.1.2). */
export const META_PRUNE_NZIP = 'META-INF/PRUNE.NZIP';
/** Solid pack of inflated Deflate/Flate members in a part-pruned archive (APPNOTE §9.1.2). */
export const META_PRUNE_FLATE_NZFP = 'META-INF/PRUNE/FLATE.NZFP';
/** Obsolete OpenTimestamps sidecars — writers MUST NOT emit; readers may only show a migration notice (APPNOTE §1.1). */
export const META_TS_SUBMIT_OTS_OBSOLETE = 'META-INF/TS-SUBMIT.OTS';
export const META_TIMESTAMP_OTS_OBSOLETE = 'META-INF/TIMESTAMP.OTS';

/** @deprecated Prefer META_TOKEN_NZIP — kept for existing imports (canonical TOKEN.NZIP). */
export const TOKENIZED_METADATA = META_TOKEN_NZIP;

const RESERVED_CANONICAL = [
  META_TOKEN_NZIP,
  META_TOKEN_NZIP_LEGACY,
  META_TS_SUBMIT_NZIP,
  META_TIMESTAMP_NZIP,
  META_MANIFEST_JSON,
  META_ACCESS_NZIP,
  META_PRUNE_NZIP,
  META_PRUNE_FLATE_NZFP,
] as const;

/**
 * Fold a name for reserved-path comparison (APPNOTE §1.3): only `A`–`Z` become
 * `a`–`z` (no Unicode folding), and `\` counts as `/`.
 */
function foldMetaPath(name: string): string {
  return name.replace(/[A-Z]/g, (c) => c.toLowerCase()).replace(/\\/g, '/');
}

/** True for obsolete `*.OTS` timestamp sidecars (any casing). */
export function isObsoleteOtsMetaPath(filename: string): boolean {
  return (
    asciiPathEqualsIgnoreCase(filename, META_TS_SUBMIT_OTS_OBSOLETE) ||
    asciiPathEqualsIgnoreCase(filename, META_TIMESTAMP_OTS_OBSOLETE)
  );
}

export type ZipEntryLikeFilename = { filename?: string };

/** Reserved-path compare: ASCII case-insensitive, with `\` equal to `/` (APPNOTE §1.3). */
export function asciiPathEqualsIgnoreCase(a: string, b: string): boolean {
  return foldMetaPath(a) === foldMetaPath(b);
}

/** True when path is under META-INF/ (compared as in APPNOTE §1.3). */
export function isMetaInfPath(filename: string): boolean {
  return foldMetaPath(filename).startsWith('meta-inf/');
}

/**
 * True when an entry is an archive Merkle leaf (APPNOTE §7.2): not under
 * META-INF/ and not a directory entry (name ending in `/`).
 */
export function isMerkleContentPath(filename: string): boolean {
  return !isMetaInfPath(filename) && !filename.endsWith('/');
}

/** True when filename is a reserved NeoZip meta path (any casing). */
export function isReservedMetaPath(filename: string): boolean {
  return canonicalReservedMetaName(filename) !== null;
}

/**
 * True for any META-INF/** entry (integrity merkle leaves exclude these per APPNOTE §6.2).
 */
export function isMetadataFile(filename: string): boolean {
  return isMetaInfPath(filename);
}

/** Canonical spelling for a reserved meta path (any casing), or null when not reserved. */
export function canonicalReservedMetaName(filename: string): string | null {
  return RESERVED_CANONICAL.find((c) => asciiPathEqualsIgnoreCase(c, filename)) ?? null;
}

/**
 * Reject malformed reserved-meta layouts (APPNOTE §1.3): throws when two
 * central-directory entries match the same reserved canonical name under ASCII
 * case-folding — either two copies of the same spelling or different spellings
 * (e.g. `META-INF/manifest.json` and `meta-inf/MANIFEST.JSON`).
 *
 * Accepts entries shaped `{ filename }` (ZipEntry) or `{ name }` (reader entries).
 */
export function validateReservedMeta(
  entries: ReadonlyArray<{ filename?: string; name?: string }>
): void {
  const seen = new Map<string, string>();
  for (const e of entries) {
    const n = e.filename ?? e.name;
    if (typeof n !== 'string') continue;
    const canonical = canonicalReservedMetaName(n);
    if (!canonical) continue;
    const prior = seen.get(canonical);
    if (prior === undefined) {
      seen.set(canonical, n);
    } else if (prior === n) {
      throw new Error(`malformed archive: duplicate reserved entry "${n}"`);
    } else {
      throw new Error(
        `malformed archive: reserved entry ${canonical} appears as both "${prior}" and "${n}"`
      );
    }
  }
}

/**
 * Find a reserved meta entry among ZIP directory entries (any ASCII casing).
 * When multiple preferred names are given, earlier names win.
 *
 * Throws when more than one entry matches the same name: the archive is malformed and
 * no spelling may be picked silently (APPNOTE §1.3). `TOKEN.NZIP` next to the legacy
 * `NZIP.TOKEN` is two different names and is not an error.
 */
export function findReservedMetaEntry<T extends ZipEntryLikeFilename>(
  entries: T[],
  preferredCanonicalNames: string | readonly string[]
): T | null {
  const preferred =
    typeof preferredCanonicalNames === 'string' ? [preferredCanonicalNames] : preferredCanonicalNames;

  for (const name of preferred) {
    const matches = entries.filter(
      (e) => typeof e.filename === 'string' && asciiPathEqualsIgnoreCase(e.filename, name)
    );
    if (matches.length > 1) {
      throw new Error(
        `malformed archive: ${name} appears ${matches.length} times: ${matches
          .map((e) => `"${e.filename}"`)
          .join(', ')}`
      );
    }
    if (matches.length === 1) return matches[0];
  }

  return null;
}
