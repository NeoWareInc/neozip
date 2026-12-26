/** {@link ZipSource} over NeoZipKit's `ZipReaderBrowser`. */
import { ZipReaderBrowser, parseOriginFromExtra, type ZipReaderBrowserEntry } from "neozipkit/browser";
import {
  decodeUtf8,
  dosDateTimeToUnixSeconds,
  originLocatorToApiFields,
  type OriginLocatorLike,
  type WikiEntry,
  type ZipSource,
} from "../core/entry.js";

/** Entry as listed in the browser: central-directory fields, origin, and mtime. */
export type BrowserEntry = WikiEntry & {
  /** Unix seconds from the DOS last-mod fields (local calendar). */
  mtimeSeconds: number;
};

export type BrowserZipSource = Omit<ZipSource, "entries"> & {
  reader: ZipReaderBrowser;
  entries(): readonly BrowserEntry[];
};

/** Anything that carries a browser reader: the reader, a source, or an opened package. */
export type PackageLike = ZipReaderBrowser | { reader: ZipReaderBrowser };

/** Map a kit reader entry (+ Extra Field 0x014F) onto {@link BrowserEntry}. */
export function toBrowserEntry(e: ZipReaderBrowserEntry): BrowserEntry {
  const origin = parseOriginFromExtra(
    e.centralExtra as Parameters<typeof parseOriginFromExtra>[0],
  ) as OriginLocatorLike | null;
  return {
    name: e.name,
    method: e.method,
    compressedSize: e.compressedSize,
    uncompressedSize: e.uncompressedSize,
    crc32: e.crc32,
    localHeaderOffset: e.localHeaderOffset,
    dosTime: e.dosTime,
    dosDate: e.dosDate,
    mtimeSeconds: dosDateTimeToUnixSeconds(e.dosTime, e.dosDate),
    ...originLocatorToApiFields(origin),
  };
}

const sources = new WeakMap<ZipReaderBrowser, BrowserZipSource>();

/** One cached source per reader. Reads verify size, then 0x014E SHA-256 or else CRC-32. */
export function browserZipSource(pkg: PackageLike): BrowserZipSource {
  const reader = pkg instanceof ZipReaderBrowser ? pkg : pkg.reader;
  const cached = sources.get(reader);
  if (cached) return cached;
  let listed: BrowserEntry[] | null = null;
  const source: BrowserZipSource = {
    reader,
    entries: () => (listed ??= reader.entries().map(toBrowserEntry)),
    readBytes: (name) => reader.readEntry(name),
    readText: async (name) => decodeUtf8(await reader.readEntry(name)),
  };
  sources.set(reader, source);
  return source;
}

/** List entries (directories included) for a reader. */
export function listEntries(pkg: PackageLike): BrowserEntry[] {
  return [...browserZipSource(pkg).entries()];
}

/** Inflate one entry. Throws on a size, SHA-256 or CRC-32 mismatch. */
export async function readEntryBytes(
  pkg: PackageLike,
  entry: string | { name: string },
): Promise<Uint8Array> {
  const reader = pkg instanceof ZipReaderBrowser ? pkg : pkg.reader;
  return reader.readEntry(typeof entry === "string" ? entry : entry.name);
}

/** Verified UTF-8 text, cut to `maxBytes` (default 256 KiB). */
export async function readEntryText(
  pkg: PackageLike,
  entryName: string,
  maxBytes = 256 * 1024,
): Promise<string> {
  const reader = pkg instanceof ZipReaderBrowser ? pkg : pkg.reader;
  if (!reader.getEntry(entryName)) throw new Error(`ZIP entry not found: ${entryName}`);
  const raw = await reader.readEntry(entryName);
  return decodeUtf8(raw.byteLength > maxBytes ? raw.subarray(0, maxBytes) : raw);
}
