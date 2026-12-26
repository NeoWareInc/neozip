import type { ArchiveEntrySummary, ArchiveManifest } from "../types/index.js";
import { detectTextSafety } from "./detect-text.js";
import { getEntryEncryptionLabel, isEntryEncrypted } from "./encryption.js";
import { PRUNE_ITEM_METHOD, PRUNE_METHOD } from "../prune/detect.js";

export function compressionMethodName(cmpMethod: number): string {
  if (cmpMethod === 0) return "Stored";
  if (cmpMethod === 8) return "Deflate";
  if (cmpMethod === 93) return "Zstd";
  if (cmpMethod === PRUNE_METHOD) return "Prune";
  if (cmpMethod === PRUNE_ITEM_METHOD) return "PruneItem";
  return `Method ${cmpMethod}`;
}

export function buildEntrySummary(entry: any): ArchiveEntrySummary {
  const filePath = entry.fileName || entry.filename || "";
  const detection = detectTextSafety(filePath);

  const encrypted = isEntryEncrypted(entry);
  const encryptionScheme = getEntryEncryptionLabel(entry);

  return {
    path: filePath,
    uncompressedSize: entry.uncompressedSize || 0,
    compressedSize: entry.compressedSize || 0,
    compressionMethod: compressionMethodName(entry.cmpMethod ?? -1),
    lastModified: entry.lastModDate
      ? new Date(entry.lastModDate).toISOString()
      : null,
    encrypted,
    encryptionScheme,
    hasSha256: Boolean(entry.sha256),
    isDirectory: Boolean(entry.isDirectory),
    isTextSafe: detection.isTextSafe && !entry.isDirectory,
    contentType: detection.contentType,
    recommendedTool: entry.isDirectory ? "extract" : detection.recommendedTool,
  };
}

export function buildArchiveManifest(
  archivePath: string,
  entries: any[],
  extras?: Partial<ArchiveManifest>
): ArchiveManifest {
  const summaries = entries.map(buildEntrySummary);
  let totalUncompressed = 0;
  let totalCompressed = 0;

  for (const s of summaries) {
    totalUncompressed += s.uncompressedSize;
    totalCompressed += s.compressedSize;
  }

  const compressionRatio =
    totalUncompressed > 0
      ? Number(((1 - totalCompressed / totalUncompressed) * 100).toFixed(2))
      : 0;

  return {
    archive: archivePath,
    entryCount: entries.length,
    totalUncompressed,
    totalCompressed,
    compressionRatio,
    entries: summaries,
    ...extras,
  };
}
