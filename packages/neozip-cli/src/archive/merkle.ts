/**
 * Archive Merkle helpers for NeoZip CLI (APPNOTE §6).
 *
 * Leaves = non-META-INF central-directory content entries.
 * New archives: v1 (RFC 6962–style domain separation).
 * Verify: v1 first, then v0 legacy with a warning.
 *
 * Prefer ZipkitNode streaming getMerkleRootAsync() / precomputed merkleLeafV1;
 * avoid buffering whole archives when a file-backed handle is open.
 */

import * as fs from 'fs';
import ZipkitNode from 'neozipkit/node';
import {
  computeArchiveMerkleRoot,
  matchMerkleRoot,
  type MerkleAlgorithm,
  type MerkleContentEntry,
} from 'neozipkit';
import { isPrunedArchive, pruneMerkleRoot } from 'neozip-prune/blockchain';
import { isMetaInfPath } from './meta-paths';

export type { MerkleAlgorithm, MerkleContentEntry };

export interface MerkleMatchResult {
  /** Root that matched (lowercase hex). */
  root: string;
  algorithm: MerkleAlgorithm;
  security: 'high' | 'legacy';
}

/**
 * Load a ZIP into a buffer-backed ZipkitNode (memory-heavy fallback).
 */
export function loadZipAsBuffer(archivePath: string): ZipkitNode {
  const buf = fs.readFileSync(archivePath);
  const zip = new ZipkitNode();
  zip.loadZip(buf);
  return zip;
}

function isBufferBacked(zip: ZipkitNode): boolean {
  return Boolean((zip as any).inBuffer && (zip as any).inBuffer.length > 0);
}

function isFileBacked(zip: ZipkitNode): boolean {
  return Boolean((zip as any).fileHandle || (zip as any).filePath);
}

function normalizeDeclaredRoot(declaredRoot: string): string {
  return declaredRoot.toLowerCase().replace(/^0x/, '');
}

/**
 * Compute the preferred (v1) content Merkle root for an open archive.
 * ZipkitNode streams v1 leaves via testEntry when file-backed — no full-archive buffer.
 */
export async function computeContentMerkleRootV1(
  zip: ZipkitNode,
  archivePath?: string
): Promise<string | null> {
  if (archivePath && isPrunedArchive(archivePath)) {
    try {
      return (await pruneMerkleRoot(archivePath)).root;
    } catch {
      return null;
    }
  }

  try {
    const fromOpen = await zip.getMerkleRootAsync({ algorithm: 'v1' });
    if (fromOpen) {
      return fromOpen;
    }
  } catch {
    // fall through
  }

  // Create-session zip with leaves only on live entries (no handle yet after close)
  try {
    const sync = zip.getMerkleRoot({ algorithm: 'v1' });
    if (sync) {
      return sync;
    }
  } catch {
    // fall through
  }

  // Memory fallback: only when stream path failed and path is available
  if (archivePath && fs.existsSync(archivePath) && !isBufferBacked(zip)) {
    const buffered = loadZipAsBuffer(archivePath);
    try {
      return await buffered.getMerkleRootAsync({ algorithm: 'v1' });
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Compute legacy v0 root from Extra Field digests (no content extract).
 */
export function computeContentMerkleRootV0(zip: ZipkitNode): string | null {
  return zip.getMerkleRoot({ algorithm: 'v0' });
}

/**
 * Collect content leaves from an open zip for matchMerkleRoot.
 * Prefers merkleLeafV1 / digests; only extracts full payload for buffer zips when leaves missing.
 */
export async function collectContentEntries(
  zip: ZipkitNode
): Promise<MerkleContentEntry[]> {
  let entries: any[];
  try {
    entries = zip.getDirectory() || [];
  } catch {
    return [];
  }

  const result: MerkleContentEntry[] = [];
  for (const entry of entries) {
    const path = entry.filename || '';
    if (!path || entry.isDirectory || isMetaInfPath(path)) continue;

    // Ensure streaming dual-hash leaf when file-backed and leaf missing
    if (!entry.merkleLeafV1 && isFileBacked(zip) && !isBufferBacked(zip)) {
      try {
        await (zip as any).getZipDecompressNode?.().testEntry(entry, {
          skipHashCheck: false,
        });
      } catch {
        try {
          // Public streaming path via getMerkleRootAsync fills leaves on all entries
          await zip.getMerkleRootAsync({ algorithm: 'v1' });
        } catch {
          // leave as digest-only
        }
      }
    }

    const item: MerkleContentEntry = {
      path,
      contentSha256: entry.sha256 || undefined,
      merkleLeafV1: entry.merkleLeafV1 || undefined,
    };

    // Only materialize full content for buffer-backed archives when v1 leaf still missing
    if (!item.merkleLeafV1 && isBufferBacked(zip)) {
      try {
        const data = await zip.extract(entry, true);
        if (data !== null) {
          item.content = data;
        } else if (entry.uncompressedSize === 0) {
          item.content = Buffer.alloc(0);
        }
      } catch {
        // keep digest/leaf-only
      }
    }

    if (item.merkleLeafV1 || item.content || item.contentSha256) {
      result.push(item);
    }
  }
  return result;
}

/**
 * APPNOTE §6.4: match declared root (on-chain / TOKEN.NZIP / TIMESTAMP).
 * Prefers streaming v1 on the open handle; falls back to pure match then v0.
 */
export async function matchDeclaredMerkleRoot(
  zip: ZipkitNode,
  declaredRoot: string,
  archivePath?: string
): Promise<MerkleMatchResult | null> {
  const expected = normalizeDeclaredRoot(declaredRoot);

  // The root of a pruned archive covers the rebuilt files, and is always v1 (§9.1.2)
  if (archivePath && isPrunedArchive(archivePath)) {
    const root = await computeContentMerkleRootV1(zip, archivePath);
    return root === expected ? { root, algorithm: 'v1', security: 'high' } : null;
  }

  // 1) Streaming / leaf path on the open archive (preferred)
  try {
    const v1 = await zip.getMerkleRootAsync({ algorithm: 'v1' });
    if (v1 && v1 === expected) {
      return { root: v1, algorithm: 'v1', security: 'high' };
    }
  } catch {
    // continue
  }
  // Proofs written before directory entries were excluded from the leaf set (§7.2)
  try {
    const withDirectories = await zip.getMerkleRootAsync({
      algorithm: 'v1',
      includeDirectoryEntries: true,
    });
    if (withDirectories && withDirectories === expected) {
      return { root: withDirectories, algorithm: 'v1', security: 'high' };
    }
  } catch {
    // continue
  }
  try {
    const v0 = zip.getMerkleRoot({ algorithm: 'v0' });
    if (v0 && v0 === expected) {
      return { root: v0, algorithm: 'v0', security: 'legacy' };
    }
  } catch {
    // continue
  }

  // 2) Pure §6.4 match from collected leaves/payloads
  let work = zip;
  let loaded: ZipkitNode | null = null;
  if (!isBufferBacked(zip) && !isFileBacked(zip) && archivePath && fs.existsSync(archivePath)) {
    loaded = loadZipAsBuffer(archivePath);
    work = loaded;
  }

  const entries = await collectContentEntries(work);
  if (entries.length > 0) {
    const match = matchMerkleRoot(entries, declaredRoot);
    if (match) {
      const root =
        match.algorithm === 'v1'
          ? computeArchiveMerkleRoot(entries, 'v1')
          : computeArchiveMerkleRoot(entries, 'v0');
      if (root) {
        return { root, algorithm: match.algorithm, security: match.security };
      }
    }
  }

  // 3) Last-resort buffer of path when streaming still failed
  if (archivePath && fs.existsSync(archivePath) && work === zip) {
    const buffered = loadZipAsBuffer(archivePath);
    try {
      const v1 = await buffered.getMerkleRootAsync({ algorithm: 'v1' });
      if (v1 && v1 === expected) {
        return { root: v1, algorithm: 'v1', security: 'high' };
      }
      const v0 = buffered.getMerkleRoot({ algorithm: 'v0' });
      if (v0 && v0 === expected) {
        return { root: v0, algorithm: 'v0', security: 'legacy' };
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Build archive root during create from known leaves / payloads / digests.
 * Prefer entries with `merkleLeafV1` or `content` so v1 is used.
 */
export function merkleRootFromContentEntries(
  entries: MerkleContentEntry[],
  algorithm: MerkleAlgorithm = 'v1'
): string | null {
  return computeArchiveMerkleRoot(entries, algorithm);
}

/** Stderr warning for legacy v0 verification success (APPNOTE §6.4). */
export function warnLegacyMerkleAlgorithm(context?: string): void {
  const where = context ? ` (${context})` : '';
  console.error(
    `⚠️  Legacy Merkle algorithm (v0)${where}: odd-leaf duplication / no domain separation. Prefer re-creating the archive with NeoZip for high-security (v1) bindings.`
  );
}
