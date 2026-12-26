import * as fs from "fs";
import {
  loadMemberIndex,
  openPrunedArchive,
  readSha256Extra,
  restoreNzp1Entry,
  type PruneManifest,
} from "neozip-prune";

/**
 * Rebuild one method-208 entry into memory, checking size and CRC-32 (and
 * SHA-256 when the archive recorded it) against the values stored at create time.
 */
export function readPrunedEntryToBuffer(
  archivePath: string,
  entryName: string,
  uncompressedSize: number,
  manifest: PruneManifest,
  maxBytes: number
): Buffer {
  if (uncompressedSize > maxBytes) {
    throw new Error(
      `${entryName}: rebuilt size ${uncompressedSize} exceeds limit of ${maxBytes} bytes`
    );
  }
  const archive = openPrunedArchive(archivePath);
  const fd = fs.openSync(archivePath, "r");
  try {
    const members = loadMemberIndex(fd, archive.reader);
    const loc = members.get(entryName);
    const entry = archive.reader.entries().find((e) => e.name === loc?.name);
    if (!loc || !entry) throw new Error(`Entry not found: ${entryName}`);
    const chunks: Buffer[] = [];
    restoreNzp1Entry({
      archiveFd: fd,
      entry: loc,
      uncompressedSize,
      declaredSha256: readSha256Extra(entry.centralExtra),
      manifest,
      members,
      onChunk: (chunk) => chunks.push(Buffer.from(chunk)),
    });
    return Buffer.concat(chunks);
  } finally {
    fs.closeSync(fd);
    archive.close();
  }
}
