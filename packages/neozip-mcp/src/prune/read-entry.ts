import * as fs from "fs";
import {
  openPrunedArchive,
  readPruneMethodExtra,
  readSha256Extra,
  restoreNzp1Entry,
  scanZipLayoutFromFd,
  type MemberLocation,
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
    const central = new Map(
      archive.reader.entries().map((e) => [e.name.toUpperCase(), e.centralExtra])
    );
    const members = new Map<string, MemberLocation>();
    for (const m of scanZipLayoutFromFd(fd, fs.fstatSync(fd).size).members) {
      const key = m.name.toUpperCase();
      const extra = central.get(key);
      members.set(key, {
        name: m.name,
        dataStart: m.dataStart,
        compressedSize: m.compressedSize,
        method: m.method,
        realMethod: extra ? readPruneMethodExtra(extra) : null,
      });
    }
    const key = entryName.toUpperCase();
    const loc = members.get(key);
    if (!loc) throw new Error(`Entry not found: ${entryName}`);
    const extra = central.get(key);
    const chunks: Buffer[] = [];
    restoreNzp1Entry({
      archiveFd: fd,
      entry: loc,
      uncompressedSize,
      declaredSha256: extra ? readSha256Extra(extra) : null,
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
