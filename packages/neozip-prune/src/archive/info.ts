import { statSync } from 'fs';
import { PRUNE_METHOD, type EntryMode, type PruneManifest } from './manifest';
import { isMetaEntry, openPrunedArchive } from './open';

export interface InfoEntry {
  name: string;
  size: number;
  /** Bytes the entry's own payload occupies in the archive. */
  storedSize: number;
  pruned: boolean;
  mode?: EntryMode;
  /** Parts restored from `META-INF/PRUNE/ITEMS/` on extraction. */
  restoredParts: number;
}

export interface ArchiveInfo {
  path: string;
  archiveSize: number;
  manifest: PruneManifest | null;
  entries: InfoEntry[];
  totalSize: number;
  prunedItems: number;
  /** Stored bytes of the shared parts. */
  prunedItemBytes: number;
}

export function archiveInfo(path: string): ArchiveInfo {
  const archive = openPrunedArchive(path);
  try {
    const byName = new Map((archive.manifest?.entries ?? []).map((e) => [e.name, e]));
    const entries: InfoEntry[] = [];
    for (const e of archive.reader.entries()) {
      if (isMetaEntry(e.name) || e.name.endsWith('/')) continue;
      const me = byName.get(e.name);
      entries.push({
        name: e.name,
        size: e.uncompressedSize,
        storedSize: e.compressedSize,
        pruned: e.method === PRUNE_METHOD,
        mode: me?.mode,
        restoredParts: me?.restoredParts?.length ?? 0,
      });
    }
    const items = archive.manifest?.prunedItems ?? [];
    return {
      path,
      archiveSize: statSync(path).size,
      manifest: archive.manifest,
      entries,
      totalSize: entries.reduce((n, e) => n + e.size, 0),
      prunedItems: items.length,
      prunedItemBytes: items.reduce((n, it) => n + it.compressedSize, 0),
    };
  } finally {
    archive.close();
  }
}
