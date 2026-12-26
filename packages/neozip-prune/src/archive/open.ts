import { ZipReaderNode } from 'neozipkit/node';
import { FormatError } from '../core/varint';
import {
  MANIFEST_NAME,
  parseManifest,
  PRUNE_ITEM_METHOD,
  PRUNE_METHOD,
  type PruneManifest,
} from './manifest';

export interface OpenedArchive {
  path: string;
  reader: ZipReaderNode;
  /** Null when the archive has no PRUNE.NZIP (plain archive). */
  manifest: PruneManifest | null;
  close(): void;
}

export function isMetaEntry(name: string): boolean {
  return name.toUpperCase().startsWith('META-INF/');
}

/**
 * Open an archive for reading. Throws {@link FormatError} when it has method
 * 0xD0 or 0xD1 entries but no `META-INF/PRUNE.NZIP`, or when that manifest is invalid.
 */
export function openPrunedArchive(path: string): OpenedArchive {
  const reader = ZipReaderNode.open(path);
  try {
    const manifestEntry = reader.getEntry(MANIFEST_NAME, { caseInsensitiveMeta: true });
    const manifest = manifestEntry ? parseManifest(reader.readEntry(manifestEntry)) : null;
    if (!manifest) {
      const pruned = reader
        .entries()
        .find((e) => e.method === PRUNE_METHOD || e.method === PRUNE_ITEM_METHOD);
      if (pruned) {
        throw new FormatError(
          `malformed archive: ${pruned.name} uses pruning, but ${MANIFEST_NAME} is missing`
        );
      }
    }
    return { path, reader, manifest, close: () => reader.close() };
  } catch (err) {
    reader.close();
    throw err;
  }
}
