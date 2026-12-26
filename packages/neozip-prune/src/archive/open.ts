import { ZipReaderNode } from 'neozipkit/node';
import { MANIFEST_NAME, parseManifest, type PruneManifest } from './manifest';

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

export function openPrunedArchive(path: string): OpenedArchive {
  const reader = ZipReaderNode.open(path);
  try {
    const manifestEntry = reader.getEntry(MANIFEST_NAME, { caseInsensitiveMeta: true });
    const manifest = manifestEntry ? parseManifest(reader.readEntry(manifestEntry)) : null;
    return { path, reader, manifest, close: () => reader.close() };
  } catch (err) {
    reader.close();
    throw err;
  }
}
