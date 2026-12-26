import {
  BUNDLE_PATHS,
  listZipEntries,
  loadPackageInventory,
  pickOriginApiFields,
  readZipEntryVerified,
  useZipHandle,
  type ZipListEntry,
} from "../archive/index.js";
import {
  findManifestEntry,
  isConceptPath,
  isMetaPath,
  layoutFromManifest,
  type PackageLayout,
} from "../core/layout.js";
import {
  bufferLooksUtf8,
  clipBytes,
  clipUtf8,
  DEFAULT_MAX_BYTES,
} from "./clip.js";
import {
  AccessError,
  normalizeEntryName,
  resolvePackagePath,
  rethrowAccess,
} from "./resolve.js";
import { buildCatalog, type CatalogResult } from "./catalog.js";
import {
  entryHasOrigin,
  mergeOriginApiFields,
  originSummaryInPackage,
  primaryPathFromParsed,
  type OriginSummary,
} from "./origin.js";

export const OPEN_SEQUENCE = [
  "1. open (done)",
  "2. Prefer search or query; else read_okf_index. query includes cited passages. A gap means no extract was stored at pack time",
  "3. read_okf for top concepts",
  "4. read_parsed when a parsed file exists; text files are stored as-is, so read_entry returns their text. read_entry does not extract an unparsed PDF or Office file",
  "5. origin (fetch=true) to download the original and verify CRC-32; extract only when a filesystem path is required",
] as const;

function entryExists(entries: ZipListEntry[], name: string): boolean {
  return entries.some((e) => e.name === name || e.name === `${name}/`);
}

function okfConceptPaths(entries: ZipListEntry[], layout: PackageLayout): string[] {
  return entries.map((e) => e.name).filter((name) => isConceptPath(name, layout));
}

/** Layout the package declares. Call inside `useZipHandle`. */
function packageLayout(zipPath: string): PackageLayout {
  return layoutFromManifest(loadPackageInventory(zipPath).manifest);
}

function readVerified(zipPath: string, entryName: string): Buffer {
  try {
    return readZipEntryVerified(zipPath, entryName).data;
  } catch (err) {
    rethrowAccess(err);
  }
}

export type OpenResult = {
  package: string;
  format: unknown;
  packageSpecVersion: unknown;
  profiles: unknown;
  aiRoot: unknown;
  digest: unknown;
  primaryCount: number;
  parsedCount: unknown;
  okf: {
    present: boolean;
    root: unknown;
    index: unknown;
    version: unknown;
    conceptCount: number;
    concepts: string[];
  };
  /** Manifest primaries enriched with Extra Field 0x014F from the parse entry. */
  primaries: Array<Record<string, unknown>>;
  /** Parsed members that carry an original locator. */
  origins: Array<{
    /** Absent when the package stores no parse for the document. */
    parsedPath?: string;
    primaryPath: string;
    originUri?: string;
    originCrc32?: string;
    originSize?: number;
    originMtime?: number;
    originMtimeUtc?: string;
    originSha256?: string;
  }>;
  entryCount: number;
  openSequence: readonly string[];
  /** One row per primary: OKF title/type, parsed?, original?, next-read hints. */
  catalog: CatalogResult;
};

export function openPackage(packagePath?: string): OpenResult {
  const path = resolvePackagePath(packagePath);
  return useZipHandle(path, () => openPackageLoaded(path));
}

function openPackageLoaded(path: string): OpenResult {
  const entries = listZipEntries(path);
  let manifest: Record<string, unknown> | null = null;
  const manifestEntry = findManifestEntry(entries);
  if (manifestEntry) {
    const raw = readVerified(path, manifestEntry.name).toString("utf8");
    manifest = JSON.parse(raw) as Record<string, unknown>;
  }
  const ai = (manifest?.ai ?? null) as Record<string, unknown> | null;
  const okf = (ai?.okf ?? null) as Record<string, unknown> | null;
  const primariesRaw = Array.isArray(ai?.primaries) ? ai.primaries : [];
  const layout = layoutFromManifest(manifest);
  const { aiRoot, parsedDir, rootPrefix } = layout;

  const originByPrimary = new Map<
    string,
    ReturnType<typeof pickOriginApiFields> & { parsedPath?: string }
  >();
  for (const e of entries) {
    if (!entryHasOrigin(e)) continue;
    const fromParse = primaryPathFromParsed(e.name, aiRoot, parsedDir);
    // A primary with no parse (e.g. a text primary) carries 0x014F itself.
    const onPrimary =
      !fromParse && !e.name.startsWith(rootPrefix) && !isMetaPath(e.name);
    const primaryPath = fromParse ?? (onPrimary ? e.name : null);
    if (!primaryPath || (onPrimary && originByPrimary.has(primaryPath))) continue;
    const fields = pickOriginApiFields(e);
    originByPrimary.set(primaryPath, {
      ...fields,
      ...(fromParse ? { parsedPath: e.name } : {}),
    });
  }
  for (const p of primariesRaw) {
    if (!p || typeof p !== "object") continue;
    const rec = p as {
      path?: string;
      origin?: { uri?: string; size?: number; mtime?: number };
    };
    if (typeof rec.path !== "string" || !rec.origin) continue;
    const existing = originByPrimary.get(rec.path);
    const fields = mergeOriginApiFields(existing ?? {}, rec.origin);
    const parsedPath = `${layout.parsed}${rec.path}.md`;
    originByPrimary.set(rec.path, {
      ...fields,
      ...(entryExists(entries, parsedPath) ? { parsedPath } : {}),
    });
  }
  const origins: OpenResult["origins"] = [...originByPrimary.entries()].map(
    ([primaryPath, fields]) => ({
      ...(fields.parsedPath ? { parsedPath: fields.parsedPath } : {}),
      primaryPath,
      ...pickOriginApiFields(fields),
    }),
  );

  const primaries = primariesRaw.map((p) => {
    if (!p || typeof p !== "object") return {};
    const rec = { ...(p as Record<string, unknown>) };
    const pathKey = typeof rec.path === "string" ? rec.path : null;
    if (pathKey && originByPrimary.has(pathKey)) {
      const o = originByPrimary.get(pathKey)!;
      Object.assign(rec, pickOriginApiFields(o));
    }
    return rec;
  });

  const concepts = okfConceptPaths(entries, layout);
  const catalog = buildCatalog(path);
  return {
    package: path,
    format: manifest?.format ?? null,
    packageSpecVersion: manifest?.specVersion ?? null,
    profiles: manifest?.profiles ?? null,
    aiRoot,
    digest: ai?.digest ?? null,
    primaryCount: Number(ai?.primaryCount ?? primaries.length),
    parsedCount: ai?.parsedCount ?? null,
    okf: {
      present: Boolean(okf?.present) || concepts.length > 0,
      root: layout.okfRoot,
      index: layout.okfIndex,
      version: okf?.version ?? null,
      conceptCount: concepts.length,
      concepts,
    },
    primaries,
    origins,
    entryCount: entries.length,
    openSequence: OPEN_SEQUENCE,
    catalog,
  };
}

export type ListResult = {
  package: string;
  entries: Array<{
    path: string;
    size: number;
    compressedSize: number;
    method: number;
    originUri?: string;
    originCrc32?: string;
    originSize?: number;
    originMtime?: number;
    originMtimeUtc?: string;
    originSha256?: string;
  }>;
};

export function listPackage(args: {
  package?: string;
  prefix?: string;
  limit?: number;
}): ListResult {
  const path = resolvePackagePath(args.package);
  return useZipHandle(path, () => listPackageLoaded(path, args.prefix, args.limit));
}

function listPackageLoaded(
  path: string,
  prefixArg?: string,
  limitArg?: number,
): ListResult {
  const prefix = prefixArg?.trim() ?? "";
  const limit = Math.min(Math.max(limitArg ?? 500, 1), 5000);
  let entries = listZipEntries(path);
  if (prefix) {
    entries = entries.filter((e) => e.name.startsWith(prefix));
  }
  entries = entries.slice(0, limit);
  return {
    package: path,
    entries: entries.map((e) => ({
      path: e.name,
      size: e.uncompressedSize,
      compressedSize: e.compressedSize,
      method: e.method,
      ...pickOriginApiFields(e),
    })),
  };
}

export type ReadResult = {
  package: string;
  path: string | null;
  truncated?: boolean;
  totalBytes?: number;
  offset?: number;
  /** UTF-8 text when encoding is utf8 (default). */
  text?: string;
  /** Present when encoding is base64 (binary / non-UTF-8). */
  encoding?: "utf8" | "base64";
  /** Base64 payload when encoding is base64. */
  data?: string;
  note?: string;
  concepts?: string[];
  /** Extra Field 0x014F on this parse (or matching parse for a primary). */
  origin?: OriginSummary;
};

function clipForAgent(
  zipPath: string,
  entry: string,
  buf: Buffer,
  maxBytes: number,
  offset: number,
  preferBinary: boolean,
): ReadResult {
  if (preferBinary || !bufferLooksUtf8(buf)) {
    const clipped = clipBytes(buf, maxBytes, offset);
    return {
      package: zipPath,
      path: entry,
      encoding: "base64",
      truncated: clipped.truncated,
      totalBytes: clipped.totalBytes,
      offset,
      data: clipped.slice.toString("base64"),
      note: preferBinary
        ? "Binary entry streamed as base64 (prefer extract only if a filesystem path is required)."
        : "Non-UTF-8 payload streamed as base64.",
    };
  }
  const clipped = clipUtf8(buf, maxBytes, offset);
  return {
    package: zipPath,
    path: entry,
    encoding: "utf8",
    truncated: clipped.truncated,
    totalBytes: clipped.totalBytes,
    offset,
    text: clipped.text,
  };
}

export function readOkfIndex(args: {
  package?: string;
  maxBytes?: number;
  offset?: number;
}): ReadResult {
  const path = resolvePackagePath(args.package);
  return useZipHandle(path, () => readOkfIndexLoaded(path, args));
}

function readOkfIndexLoaded(
  path: string,
  args: { maxBytes?: number; offset?: number },
): ReadResult {
  const maxBytes = args.maxBytes ?? DEFAULT_MAX_BYTES;
  const offset = args.offset ?? 0;
  const entries = listZipEntries(path);
  const layout = packageLayout(path);
  const indexPath = layout.okfIndex;
  if (entryExists(entries, indexPath)) {
    const clipped = clipUtf8(readVerified(path, indexPath), maxBytes, offset);
    return {
      package: path,
      path: indexPath,
      encoding: "utf8",
      truncated: clipped.truncated,
      totalBytes: clipped.totalBytes,
      offset,
      text: clipped.text,
    };
  }
  return {
    package: path,
    path: null,
    note: `No OKF index; listing concept files under ${layout.okfRoot}`,
    concepts: okfConceptPaths(entries, layout),
  };
}

export function readOkf(args: {
  package?: string;
  path?: string;
  stem?: string;
  maxBytes?: number;
  offset?: number;
}): ReadResult {
  const zipPath = resolvePackagePath(args.package);
  return useZipHandle(zipPath, () => readOkfLoaded(zipPath, args));
}

function readOkfLoaded(
  zipPath: string,
  args: {
    path?: string;
    stem?: string;
    maxBytes?: number;
    offset?: number;
  },
): ReadResult {
  const maxBytes = args.maxBytes ?? DEFAULT_MAX_BYTES;
  const offset = args.offset ?? 0;
  const { okfRoot } = packageLayout(zipPath);
  let entry = args.path?.trim();
  if (!entry && args.stem?.trim()) {
    const stem = args.stem.trim().replace(/\.md$/i, "");
    entry = `${okfRoot}${stem}.md`;
  }
  if (!entry) {
    throw new AccessError("Provide `path` (e.g. wiki/okf/foo.md) or `stem`.");
  }
  entry = normalizeEntryName(entry);
  if (!entry.startsWith(okfRoot)) {
    entry = `${okfRoot}${entry.replace(/^wiki\/okf\//, "")}`;
  }
  const clipped = clipUtf8(readVerified(zipPath, entry), maxBytes, offset);
  return {
    package: zipPath,
    path: entry,
    encoding: "utf8",
    truncated: clipped.truncated,
    totalBytes: clipped.totalBytes,
    offset,
    text: clipped.text,
  };
}

export function readParsed(args: {
  package?: string;
  path?: string;
  name?: string;
  maxBytes?: number;
  offset?: number;
}): ReadResult {
  const zipPath = resolvePackagePath(args.package);
  return useZipHandle(zipPath, () => readParsedLoaded(zipPath, args));
}

function readParsedLoaded(
  zipPath: string,
  args: {
    path?: string;
    name?: string;
    maxBytes?: number;
    offset?: number;
  },
): ReadResult {
  const maxBytes = args.maxBytes ?? DEFAULT_MAX_BYTES;
  const offset = args.offset ?? 0;
  const layout = packageLayout(zipPath);
  let entry = args.path?.trim();
  let data: Buffer | undefined;
  if (!entry && args.name?.trim()) {
    const name = args.name.trim();
    const names = new Set(listZipEntries(zipPath).map((e) => e.name));
    if (name.startsWith(layout.parsed)) {
      entry = name;
    } else if (name.endsWith(".md")) {
      // `notes.md` names a parse file or a markdown primary (parse `notes.md.md`).
      const direct = `${layout.parsed}${name}`;
      entry = names.has(direct) || !names.has(`${direct}.md`) ? direct : `${direct}.md`;
    } else {
      entry = `${layout.parsed}${name}.md`;
    }
    // Hints name parses by basename; find a unique one stored in a subfolder.
    if (!names.has(entry) && !name.includes("/")) {
      const suffix = `/${entry.slice(layout.parsed.length)}`;
      const nested = [...names].filter((n) => n.startsWith(layout.parsed) && n.endsWith(suffix));
      if (nested.length === 1) entry = nested[0]!;
    }
    // Text primaries have no parse; the stored file is the text.
    const primary = normalizeEntryName(name);
    if (!names.has(normalizeEntryName(entry)) && names.has(primary) && !primary.startsWith(layout.rootPrefix)) {
      const bytes = readVerified(zipPath, primary);
      if (bufferLooksUtf8(bytes)) {
        entry = primary;
        data = bytes;
      }
    }
  }
  if (!entry) {
    throw new AccessError(
      "Provide `path` (e.g. wiki/parsed/doc.pdf.md) or `name`.",
    );
  }
  entry = normalizeEntryName(entry);
  const clipped = clipUtf8(data ?? readVerified(zipPath, entry), maxBytes, offset);
  const origin = originSummaryInPackage(zipPath, entry);
  return {
    package: zipPath,
    path: entry,
    encoding: "utf8",
    truncated: clipped.truncated,
    totalBytes: clipped.totalBytes,
    offset,
    text: clipped.text,
    ...(origin ? { origin } : {}),
  };
}

export function readEntry(args: {
  package?: string;
  path: string;
  maxBytes?: number;
  offset?: number;
  /** Force base64 even for UTF-8 text. */
  asBinary?: boolean;
}): ReadResult {
  const zipPath = resolvePackagePath(args.package);
  return useZipHandle(zipPath, () => readEntryLoaded(zipPath, args));
}

function readEntryLoaded(
  zipPath: string,
  args: {
    path: string;
    maxBytes?: number;
    offset?: number;
    asBinary?: boolean;
  },
): ReadResult {
  const entry = normalizeEntryName(args.path);
  if (!entry) {
    throw new AccessError("Provide `path` for the archive entry.");
  }
  const lower = entry.toLowerCase();
  const binaryish =
    /\.(png|jpe?g|gif|webp|pdf|zip|nzip|docx?|xlsx?|pptx?|bin|exe|dll|so|dylib)$/i.test(
      lower,
    );
  const maxBytes = args.maxBytes ?? DEFAULT_MAX_BYTES;
  const offset = args.offset ?? 0;
  const buf = readVerified(zipPath, entry);
  const preferBinary =
    args.asBinary === true ||
    (binaryish && !lower.endsWith(".md") && !lower.endsWith(".json"));
  const result = clipForAgent(zipPath, entry, buf, maxBytes, offset, preferBinary);
  const origin = originSummaryInPackage(zipPath, entry);
  return origin ? { ...result, origin } : result;
}

export function readEntries(args: {
  package?: string;
  paths: string[];
  maxBytes?: number;
  offset?: number;
  asBinary?: boolean;
}): ReadResult[] {
  const paths = args.paths.map((p) => p.trim()).filter(Boolean);
  if (paths.length === 0) {
    throw new AccessError("Provide at least one entry path.", "invalid_args");
  }
  const zipPath = resolvePackagePath(args.package);
  return useZipHandle(zipPath, () =>
    paths.map((path) =>
      readEntryLoaded(zipPath, {
        path,
        maxBytes: args.maxBytes,
        offset: args.offset,
        asBinary: args.asBinary,
      }),
    ),
  );
}

/** `META-INF/manifest.json` in any ASCII case (raw JSON body). */
export function readManifest(args: {
  package?: string;
  maxBytes?: number;
}): ReadResult {
  const zipPath = resolvePackagePath(args.package);
  return useZipHandle(zipPath, () =>
    readEntryLoaded(zipPath, {
      path: findManifestEntry(listZipEntries(zipPath))?.name ?? BUNDLE_PATHS.manifest,
      maxBytes: args.maxBytes,
    }),
  );
}

/** Header line before a part when `read` dumps more than one entry. */
export function zipwikiReadBegin(path: string, encoding?: "utf8" | "base64"): string {
  const extra = encoding === "base64" ? " encoding=base64" : "";
  return `===== ZIPWIKI ${path}${extra} =====`;
}

export function zipwikiReadEnd(path: string): string {
  return `===== END ${path} =====`;
}

function payloadOf(r: ReadResult): string {
  if (r.encoding === "base64") return r.data ?? "";
  return r.text ?? "";
}

/**
 * Stdout body for `zipwiki read` / `read`.
 * One path: raw payload only (no headers).
 * Several paths: each part wrapped so an LLM can split files.
 */
export function formatReadStdout(results: ReadResult[]): string {
  if (results.length === 0) return "";
  if (results.length === 1) return payloadOf(results[0]!);
  return results
    .map((r) => {
      const path = r.path ?? "unknown";
      const body = payloadOf(r);
      const nl = body.endsWith("\n") ? "" : "\n";
      return `${zipwikiReadBegin(path, r.encoding)}\n${body}${nl}${zipwikiReadEnd(path)}`;
    })
    .join("\n\n");
}
