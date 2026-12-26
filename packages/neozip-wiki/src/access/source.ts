/** Node {@link ZipSourceSync} over a package file, and query drivers bound to it. */
import type { ZipSourceSync } from "../core/entry.js";
import { readZipEntryVerified } from "../archive/integrity.js";
import { listZipEntries, useZipHandle, type ZipListEntry } from "../archive/zip-list.js";
import { runSync, syncTextReader, type QuerySkipped, type ReadStep } from "../query/drive.js";
import { rethrowAccess } from "./resolve.js";

export type NodeZipSource = Omit<ZipSourceSync, "entries"> & {
  path: string;
  entries(): readonly ZipListEntry[];
};

/** Verified reader over one package path. Call inside `useZipHandle` to reuse the fd. */
export function nodeZipSource(zipPath: string): NodeZipSource {
  let cached: ZipListEntry[] | null = null;
  return {
    path: zipPath,
    entries: () => (cached ??= listZipEntries(zipPath)),
    readBytesSync: (name) => readZipEntryVerified(zipPath, name).data,
    readTextSync: (name) => readZipEntryVerified(zipPath, name).data.toString("utf8"),
  };
}

/**
 * Run a query step over a package file. Strict reads surface as `AccessError`
 * (`integrity_failed` for CRC-32 / SHA-256 mismatches); lenient reads skip.
 */
export function runOnPackage<T>(
  zipPath: string,
  build: (entries: readonly ZipListEntry[]) => ReadStep<T>,
  skipped?: QuerySkipped[],
): T {
  return useZipHandle(zipPath, () => {
    const source = nodeZipSource(zipPath);
    const entries = source.entries();
    const read = syncTextReader(source, { onStrictError: rethrowAccess, skipped });
    return runSync(build(entries), read);
  });
}
