/** Open a `.zipwiki` in the browser: manifest, catalog lists, origins, methods. */
import { ZipReaderBrowser } from "neozipkit/browser";
import { BUNDLE_PATHS, zipMethodDisplayName } from "../core/constants.js";
import { decodeUtf8, entryHasOrigin, type OriginApiFields } from "../core/entry.js";
import { pickOriginApiFields } from "../query/origin.js";
import { browserZipSource, type BrowserEntry, type BrowserZipSource } from "./source.js";

export type PackagePrimary = {
  path?: string;
  name?: string;
  [key: string]: unknown;
};

export type PackageOrigin = {
  parsedPath: string;
  primaryPath: string | null;
} & OriginApiFields;

export type OpenedPackage = {
  filename: string;
  byteLength: number;
  format: unknown;
  specVersion: unknown;
  profiles: unknown;
  aiRoot: string;
  /** Package-level one-line summary from `ai.digest`. */
  digest?: string;
  /** Statement from `ai.notice` (`.zipwiki-notice.md` at pack time). */
  notice?: string;
  primaryCount: number;
  /** Sum of original file sizes from `ai.originalBytes`. */
  originalBytes?: number;
  primaries: PackagePrimary[];
  okf: {
    present: boolean;
    root: string;
    index: string;
    version: unknown;
    concepts: string[];
  };
  parsed: string[];
  origins: PackageOrigin[];
  /** Compression method names in use (`Stored`, `Deflate`, `Zstd`). */
  methods: string[];
  /** Files (directories omitted). */
  entries: BrowserEntry[];
  entryCount: number;
  /** All entry reads go through this reader (size, then SHA-256 or else CRC-32 verified). */
  reader: ZipReaderBrowser;
  source: BrowserZipSource;
};

export type PackageInput = ArrayBuffer | Uint8Array | Blob | string | URL;

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/**
 * Manifest `primaries[].origin` (uri, size, mtime) wins. Extra Field 0x014F
 * fills anything the manifest did not record.
 */
export function applyManifestOrigin(primary: PackagePrimary, extra?: OriginApiFields): PackagePrimary {
  const origin = asRecord(primary.origin);
  const fromManifest = {
    ...(typeof origin?.uri === "string" && origin.uri ? { originUri: origin.uri } : {}),
    ...(typeof origin?.size === "number" ? { originSize: origin.size } : {}),
    ...(typeof origin?.mtime === "number" ? { originMtime: origin.mtime } : {}),
  };
  return { ...primary, ...extra, ...fromManifest };
}

function nameFromUrl(url: string): string {
  try {
    const path = new URL(url, "http://localhost/").pathname;
    return decodeURIComponent(path.split("/").pop() || "package.zipwiki");
  } catch {
    return "package.zipwiki";
  }
}

async function readerFor(
  input: PackageInput,
  fetchImpl: typeof fetch | undefined,
): Promise<{ reader: ZipReaderBrowser; byteLength: number; filename?: string }> {
  if (typeof input === "string" || input instanceof URL) {
    const url = String(input);
    const doFetch = fetchImpl ?? globalThis.fetch;
    const res = await doFetch(url);
    if (!res.ok) throw new Error(`Could not load ${url} (HTTP ${res.status})`);
    const buf = await res.arrayBuffer();
    return {
      reader: await ZipReaderBrowser.fromArrayBuffer(buf),
      byteLength: buf.byteLength,
      filename: nameFromUrl(url),
    };
  }
  if (typeof Blob !== "undefined" && input instanceof Blob) {
    const name = (input as Blob & { name?: unknown }).name;
    return {
      reader: await ZipReaderBrowser.fromBlob(input),
      byteLength: input.size,
      ...(typeof name === "string" && name ? { filename: name } : {}),
    };
  }
  if (input instanceof Uint8Array) {
    const copy = input.slice().buffer as ArrayBuffer;
    return { reader: await ZipReaderBrowser.fromArrayBuffer(copy), byteLength: copy.byteLength };
  }
  const buf = input as ArrayBuffer;
  return { reader: await ZipReaderBrowser.fromArrayBuffer(buf), byteLength: buf.byteLength };
}

/**
 * Open a package from bytes, a `File` / `Blob` (range reads), or a URL, and
 * return the overview and contents inventory (same open sequence as MCP `open`).
 */
export async function openPackage(
  input: PackageInput,
  opts: { filename?: string; fetch?: typeof fetch } = {},
): Promise<OpenedPackage> {
  const opened = await readerFor(input, opts.fetch);
  const reader = opened.reader;
  const source = browserZipSource(reader);
  const files = source.entries().filter((e) => !e.name.endsWith("/"));

  const man = files.find((e) => e.name === BUNDLE_PATHS.manifest);
  if (!man) throw new Error(`Missing ${BUNDLE_PATHS.manifest} — not a ZipWiki package`);
  let manifest: Record<string, unknown>;
  try {
    manifest = JSON.parse(decodeUtf8(await reader.readEntry(man.name))) as Record<string, unknown>;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to read manifest: ${msg}`);
  }

  const ai = asRecord(manifest.ai);
  const okfMeta = asRecord(ai?.okf);
  const primariesRaw = Array.isArray(ai?.primaries) ? (ai.primaries as unknown[]) : [];
  const primaries = primariesRaw.filter(
    (p): p is PackagePrimary => Boolean(p) && typeof p === "object",
  );

  const okfConcepts = files
    .filter(
      (e) =>
        e.name.startsWith(BUNDLE_PATHS.okfRoot) &&
        e.name.endsWith(".md") &&
        e.name !== BUNDLE_PATHS.okfIndex &&
        !e.name.endsWith("/index.md") &&
        !e.name.endsWith("/log.md"),
    )
    .map((e) => e.name)
    .sort();
  const parsed = files
    .filter((e) => e.name.startsWith(BUNDLE_PATHS.parsed))
    .map((e) => e.name)
    .sort();

  const aiRoot = typeof ai?.root === "string" ? ai.root : BUNDLE_PATHS.aiRoot;
  const parsePrefix = `${aiRoot.replace(/\/+$/, "")}/parsed/`;
  const rootPrefix = `${aiRoot.replace(/\/+$/, "")}/`;
  const origins: PackageOrigin[] = files.filter(entryHasOrigin).map((e) => {
    const fromParse =
      e.name.startsWith(parsePrefix) && e.name.endsWith(".md")
        ? e.name.slice(parsePrefix.length, -".md".length)
        : null;
    // A primary with no parse (e.g. a text primary) carries 0x014F itself.
    const onPrimary =
      !fromParse && !e.name.startsWith(rootPrefix) && !e.name.startsWith(BUNDLE_PATHS.metaInf);
    return {
      parsedPath: e.name,
      primaryPath: fromParse ?? (onPrimary ? e.name : null),
      ...pickOriginApiFields(e),
    };
  });
  const originByPrimary = new Map(
    origins
      .filter((o) => o.primaryPath)
      .map((o) => [o.primaryPath!, pickOriginApiFields(o)] as const),
  );
  const primariesEnriched = primaries.map((p) => {
    const key = typeof p.path === "string" ? p.path : typeof p.name === "string" ? p.name : null;
    return applyManifestOrigin(p, key ? originByPrimary.get(key) : undefined);
  });

  return {
    filename: opts.filename ?? opened.filename ?? "package.zipwiki",
    byteLength: opened.byteLength,
    format: manifest.format ?? null,
    specVersion: manifest.specVersion ?? null,
    profiles: manifest.profiles ?? null,
    aiRoot,
    ...(typeof ai?.digest === "string" && ai.digest.trim() ? { digest: ai.digest.trim() } : {}),
    ...(typeof ai?.notice === "string" && ai.notice.trim() ? { notice: ai.notice.trim() } : {}),
    primaryCount: typeof ai?.primaryCount === "number" ? ai.primaryCount : primaries.length,
    ...(typeof ai?.originalBytes === "number" ? { originalBytes: ai.originalBytes } : {}),
    primaries: primariesEnriched,
    okf: {
      present: Boolean(okfMeta?.present) || okfConcepts.length > 0,
      root: typeof okfMeta?.root === "string" ? okfMeta.root : BUNDLE_PATHS.okfRoot,
      index: typeof okfMeta?.index === "string" ? okfMeta.index : BUNDLE_PATHS.okfIndex,
      version: okfMeta?.version ?? null,
      concepts: okfConcepts,
    },
    parsed,
    origins,
    methods: [...new Set(files.map((e) => zipMethodDisplayName(e.method)))].sort(),
    entries: files,
    entryCount: files.length,
    reader,
    source,
  };
}
