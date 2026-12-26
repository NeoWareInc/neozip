import { findEntryByPath } from "./find-entry.js";
import { extractEntryToBuffer } from "./extract-entry-buffer.js";

export async function readEntryBuffer(
  zip: any,
  entries: any[],
  entryPath: string
): Promise<{ entry: any; buffer: Buffer }> {
  const entry = findEntryByPath(entries, entryPath);

  if (entry.isDirectory) {
    throw new Error(`Entry is a directory, not a file: ${entryPath}`);
  }

  const buffer = await extractEntryToBuffer(zip, entry);

  return { entry, buffer };
}
