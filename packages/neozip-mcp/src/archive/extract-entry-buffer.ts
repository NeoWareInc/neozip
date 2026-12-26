/**
 * Extract a ZIP entry to a Buffer using neozipkit's file-based streaming API.
 *
 * neozipkit 1.0+ has no separate full-archive in-memory mode for Node.
 * Use ZipkitNode.extractToBuffer() (chunked) — not core Zipkit.extract(),
 * which only works for Buffer-loaded archives.
 *
 * Method 208 entries in pruned archives (META-INF/PRUNE.NZIP) are rebuilt by
 * neozip-prune instead; neozipkit refuses that method.
 */

import { PRUNE_ITEM_METHOD, getPruneContext, isPrunedEntry } from "../prune/detect.js";
import { readPrunedEntryToBuffer } from "../prune/read-entry.js";

/** In-memory rebuild cap for one pruned entry (read_entry / grep / resources). */
const PRUNED_ENTRY_MAX_BYTES = 256 * 1024 * 1024;

export async function extractEntryToBuffer(zip: any, entry: any): Promise<Buffer> {
  const prune = getPruneContext(zip);
  if (prune && entry.cmpMethod === PRUNE_ITEM_METHOD) {
    throw new Error(
      `${entry.filename ?? entry.fileName} is a neozip-prune shared part (META-INF/PRUNE/ITEMS/), not a user file`
    );
  }
  if (prune && isPrunedEntry(entry)) {
    return readPrunedEntryToBuffer(
      prune.archivePath,
      entry.filename ?? entry.fileName,
      Number(entry.uncompressedSize ?? 0),
      prune.manifest,
      PRUNED_ENTRY_MAX_BYTES
    );
  }

  if (
    entry.cmpMethod === 0 &&
    (entry.realCmpMethod == null || entry.realCmpMethod < 0)
  ) {
    entry.realCmpMethod = 0;
  }

  if (typeof zip.extractToBuffer !== "function") {
    throw new Error(
      "extractToBuffer is required for file-based archives (neozipkit streaming I/O). " +
        "Buffer-only zip.extract() is not supported on ZipkitNode.loadZipFile()."
    );
  }

  const buffer = await zip.extractToBuffer(entry);
  if (!buffer || !Buffer.isBuffer(buffer)) {
    throw new Error("Failed to extract entry");
  }

  return buffer;
}
