import {
  ACCESS_NZIP_PATH,
  parseAccessMetadata,
  type AccessControlMetadata,
} from "neozip-blockchain/encryption";
import { extractEntryToBuffer } from "./extract-entry-buffer.js";

export type { AccessControlMetadata };

export { ACCESS_NZIP_PATH };

export function hasRecipientAccessMetadata(entries: any[]): boolean {
  return entries.some((entry) => {
    const name = entry.fileName || entry.filename || "";
    return name.replace(/\\/g, "/") === ACCESS_NZIP_PATH;
  });
}

export function findAccessMetadataEntry(entries: any[]): any | undefined {
  return entries.find((entry) => {
    const name = entry.fileName || entry.filename || "";
    return name.replace(/\\/g, "/") === ACCESS_NZIP_PATH;
  });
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
