import { createHash } from 'crypto';
import { closeSync, existsSync, fstatSync, openSync } from 'fs';
import { computeMerkleRootV1FromLeaves, isMetaInfPath } from 'neozipkit';
import {
  IntegrityError,
  MANIFEST_NAME,
  PRUNE_ITEM_METHOD,
  PRUNE_METHOD,
  openPrunedArchive,
  readPruneMethodExtra,
  readSha256Extra,
  restoreNzp1Entry,
  restorePlainEntry,
} from '../archive';
import type { MemberLocation } from '../archive';
import { scanZipCentralDirectoryFromFd, scanZipLayoutFromFd } from '../zip';

/**
 * One content entry of an archive Merkle tree (APPNOTE section 7.4, algorithm v1).
 */
export interface PruneMerkleLeaf {
  /** Entry name as stored in the central directory. */
  path: string;
  /** `SHA-256(0x00 || rebuilt bytes)`, lowercase hex. */
  merkleLeafV1: string;
  /** Bare SHA-256 of the rebuilt bytes (the value of Extra Field 0x014E), lowercase hex. */
  sha256: string;
  /** Size of the rebuilt bytes. */
  size: number;
}

export interface PruneMerkleResult {
  /** v1 archive Merkle root; `null` when the archive has no content entries. */
  root: string | null;
  leaves: PruneMerkleLeaf[];
}

/**
 * True when the file is a ZIP that holds a NeoZip prune layout: a method 0xD0 or
 * 0xD1 entry, or a `META-INF/PRUNE.NZIP` manifest. Reads only the Central
 * Directory. Returns false for a missing file or anything that is not a ZIP.
 */
export function isPrunedArchive(archivePath: string): boolean {
  if (!existsSync(archivePath)) return false;
  let fd: number | undefined;
  try {
    fd = openSync(archivePath, 'r');
    const manifest = MANIFEST_NAME.toUpperCase();
    const dir = scanZipCentralDirectoryFromFd(fd, fstatSync(fd).size);
    return dir.members.some(
      (m) =>
        m.method === PRUNE_METHOD ||
        m.method === PRUNE_ITEM_METHOD ||
        m.name.toUpperCase() === manifest
    );
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function rethrow(name: string, err: unknown): never {
  if (err instanceof IntegrityError) throw new IntegrityError(`${name}: ${err.message}`, name);
  throw new Error(`${name}: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
}

/**
 * Rebuild every content entry as a stream and hash the rebuilt bytes into its
 * v1 Merkle leaf. Nothing is written to disk and no file is held whole in memory.
 *
 * Size, CRC-32 and any stored SHA-256 are checked while each entry is rebuilt, so
 * damaged data raises {@link IntegrityError} instead of yielding a root. Entries
 * under `META-INF/` (proof sidecars, the prune table and shared parts) are not
 * leaves. Works on archives with and without method 0xD0 entries.
 */
export async function pruneMerkleLeaves(archivePath: string): Promise<PruneMerkleLeaf[]> {
  const archive = openPrunedArchive(archivePath);
  const fd = openSync(archivePath, 'r');
  try {
    const realMethodByName = new Map(
      archive.reader
        .entries()
        .map((e) => [e.name.toUpperCase(), readPruneMethodExtra(e.centralExtra)] as const)
    );
    const members = new Map<string, MemberLocation>();
    for (const m of scanZipLayoutFromFd(fd, fstatSync(fd).size).members) {
      members.set(m.name.toUpperCase(), {
        name: m.name,
        dataStart: m.dataStart,
        compressedSize: m.compressedSize,
        method: m.method,
        realMethod: realMethodByName.get(m.name.toUpperCase()) ?? null,
      });
    }
    const sha256ByName = new Map<string, Buffer>(
      (archive.manifest?.entries ?? []).flatMap((e) =>
        e.sha256 ? [[e.name, Buffer.from(e.sha256, 'hex')] as const] : []
      )
    );

    const leaves: PruneMerkleLeaf[] = [];
    const packCache = {};
    for (const e of archive.reader.entries()) {
      if (isMetaInfPath(e.name) || e.name.endsWith('/') || e.method === PRUNE_ITEM_METHOD) continue;
      const loc = members.get(e.name.toUpperCase());
      if (!loc) throw new Error(`${e.name}: entry data not found`);

      const leafHash = createHash('sha256').update(Buffer.from([0x00]));
      const bareHash = createHash('sha256');
      const onChunk = (chunk: Buffer) => {
        leafHash.update(chunk);
        bareHash.update(chunk);
      };
      let restored: { size: number };
      try {
        restored =
          e.method === PRUNE_METHOD
            ? restoreNzp1Entry({
                archiveFd: fd,
                entry: loc,
                uncompressedSize: e.uncompressedSize,
                declaredSha256: readSha256Extra(e.centralExtra),
                manifest: archive.manifest,
                members,
                packCache,
                onChunk,
              })
            : await restorePlainEntry({
                archivePath,
                entry: loc,
                uncompressedSize: e.uncompressedSize,
                crc32: e.crc32,
                sha256: sha256ByName.get(e.name) ?? null,
                onChunk,
              });
      } catch (err) {
        rethrow(e.name, err);
      }
      leaves.push({
        path: e.name,
        merkleLeafV1: leafHash.digest('hex'),
        sha256: bareHash.digest('hex'),
        size: restored.size,
      });
    }
    return leaves;
  } finally {
    closeSync(fd);
    archive.close();
  }
}

/**
 * The v1 archive Merkle root over the rebuilt bytes of every content entry. It
 * equals the root of a standard ZIP that holds the same files under the same
 * names, so one root covers an archive however it is stored.
 */
export async function pruneMerkleRoot(archivePath: string): Promise<PruneMerkleResult> {
  const leaves = await pruneMerkleLeaves(archivePath);
  const root = computeMerkleRootV1FromLeaves(
    leaves.map((l) => ({ path: l.path, merkleLeafV1: l.merkleLeafV1 }))
  );
  return { root, leaves };
}
