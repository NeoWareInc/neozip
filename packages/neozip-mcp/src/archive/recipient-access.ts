import { findReservedMetaEntry } from "neozipkit";
import {
  ACCESS_NZIP_PATH,
  parseAccessMetadata,
  type AccessControlMetadata,
} from "neozip-blockchain/encryption";
import { extractEntryToBuffer } from "./extract-entry-buffer.js";

export type { AccessControlMetadata };

export { ACCESS_NZIP_PATH };

export function hasRecipientAccessMetadata(entries: any[]): boolean {
  return findAccessMetadataEntry(entries) !== undefined;
}

/** ASCII case-insensitive ACCESS.NZIP discovery; throws when two names match (APPNOTE §1.3). */
export function findAccessMetadataEntry(entries: any[]): any | undefined {
  const named = entries.map((entry) => ({
    filename: String(entry.fileName || entry.filename || "").replace(/\\/g, "/"),
    entry,
  }));
  return findReservedMetaEntry(named, ACCESS_NZIP_PATH)?.entry;
}

export async function parseRecipientAccessMetadata(
  zip: any,
  entries: any[]
): Promise<AccessControlMetadata | null> {
  const accessEntry = findAccessMetadataEntry(entries);
  if (!accessEntry) return null;
  const raw = await extractEntryToBuffer(zip, accessEntry);
  return parseAccessMetadata(raw);
}

export function recipientIdentitiesFromMetadata(
  metadata: AccessControlMetadata
): string[] {
  return metadata.recipients.map((r: { identity: string }) => r.identity);
}
