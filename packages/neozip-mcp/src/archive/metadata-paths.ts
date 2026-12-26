import {
  findReservedMetaEntry,
  isMetaInfPath,
  META_TOKEN_NZIP,
  META_TOKEN_NZIP_LEGACY,
} from "neozipkit";
import { TOKENIZED_METADATA } from "neozip-blockchain";
import { ACCESS_NZIP_PATH } from "./recipient-access.js";

function entryPath(entryPathOrEntry: string | { filename?: string; fileName?: string }): string {
  if (typeof entryPathOrEntry === "string") {
    return entryPathOrEntry.replace(/\\/g, "/");
  }
  return (entryPathOrEntry.filename || entryPathOrEntry.fileName || "").replace(
    /\\/g,
    "/"
  );
}

/** True for META-INF/** (ASCII case-insensitive) and reserved NeoZip sidecar names. */
export function isMetadataEntryPath(entryPathValue: string): boolean {
  const name = entryPath(entryPathValue);
  return (
    isMetaInfPath(name) ||
    name === TOKENIZED_METADATA ||
    name === ACCESS_NZIP_PATH
  );
}

/** ASCII case-insensitive TOKEN.NZIP / legacy NZIP.TOKEN discovery. */
export function findTokenMetadataEntry(entries: any[]): any | undefined {
  const wrapped = entries.map((entry) => ({
    filename: entryPath(entry),
    entry,
  }));
  const found = findReservedMetaEntry(wrapped, [
    META_TOKEN_NZIP,
    META_TOKEN_NZIP_LEGACY,
    TOKENIZED_METADATA,
  ]);
  return found?.entry;
}
