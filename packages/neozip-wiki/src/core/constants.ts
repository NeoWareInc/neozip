/**
 * ZipWiki package layout shared by the Node and browser entry points.
 *
 * Each `.zipwiki` (legacy `.nzip`) is a ZIP per NEOZIP_APPNOTE 0.2: primaries
 * plus an AI root (`wiki/`) with `parsed/` and optional `okf/`.
 */

/** Default on-disk extension for ZipWiki packages. */
export const NZIP_EXTENSION = ".zipwiki" as const;

/** Older extension still accepted when opening packages. */
export const LEGACY_NZIP_EXTENSION = ".nzip" as const;

/** @deprecated Use {@link NZIP_EXTENSION}. Kept for older call sites. */
export const ZIPWIKI_EXTENSION = NZIP_EXTENSION;

/**
 * Canonical entry paths inside a ZipWiki package (NEOZIP_APPNOTE 0.2).
 * Originals are primaries at the zip path chosen by the writer; AI material
 * lives under {@link BUNDLE_PATHS.aiRoot} (default `wiki/`).
 */
export const BUNDLE_PATHS = {
  metaInf: "META-INF/",
  manifest: "META-INF/manifest.json",
  /** Default AI root name (no trailing slash). */
  aiRoot: "wiki",
  /** Default parse directory under the AI root. */
  parsedDir: "parsed",
  /** Default prefix for whole-document parse: `wiki/parsed/`. */
  parsed: "wiki/parsed/",
  /** Default OKF root. */
  okfRoot: "wiki/okf/",
  okfIndex: "wiki/okf/index.md",
  okfDocument: "wiki/okf/document.md",
  /** Legacy only. Writers must not emit this. */
  okfLog: "wiki/okf/log.md",
  /** Legacy only. Writers must not emit this. Search scans OKF markdown. */
  searchIndex: "wiki/search.json",
} as const;

export type BundlePath = (typeof BUNDLE_PATHS)[keyof typeof BUNDLE_PATHS];

/**
 * Entries a writer must never emit. `update` deletes them when an older
 * archive still has them.
 */
export const FORBIDDEN_PACKAGE_PATHS = [
  BUNDLE_PATHS.searchIndex,
  BUNDLE_PATHS.okfLog,
  "wiki/okf/topics/pdf.md",
] as const;

export function isForbiddenPackagePath(
  name: string,
  aiRoot: string = BUNDLE_PATHS.aiRoot,
): boolean {
  const n = name.replace(/\\/g, "/").replace(/^\/+/, "");
  const root = `${aiRoot.replace(/\/+$/, "")}/`;
  if (!n.startsWith(root)) return false;
  return (FORBIDDEN_PACKAGE_PATHS as readonly string[]).includes(
    `${BUNDLE_PATHS.aiRoot}/${n.slice(root.length)}`,
  );
}

/** Document type labels used for dictionary selection & compression. */
export const DOCUMENT_TYPES = [
  "Financial_Report",
  "Legal_Contract",
  "Receipt_Scan",
  "Technical_Doc",
  "Generic",
] as const;

export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export function isDocumentType(value: string): value is DocumentType {
  return (DOCUMENT_TYPES as readonly string[]).includes(value);
}

/** Validate a user-supplied `--category` value against the archive spec. */
export function parseCategoryOverride(value: string): DocumentType {
  if (!isDocumentType(value)) {
    throw new Error(
      `Unknown category "${value}". Expected one of: ${DOCUMENT_TYPES.join(", ")}`,
    );
  }
  return value;
}

/** Which parser produced structured output for a source file. */
export type ParserEngine = "liteparse" | "llamaparse";

export function isNzipPath(filename: string): boolean {
  const lower = filename.toLowerCase();
  return (
    lower.endsWith(NZIP_EXTENSION) || lower.endsWith(LEGACY_NZIP_EXTENSION)
  );
}

/** Strip `.zipwiki` / `.nzip` from a package basename for titles / stems. */
export function stripPackageExtension(filename: string): string {
  return filename.replace(/\.(zipwiki|nzip)$/i, "") || filename;
}

/** @deprecated Use {@link isNzipPath}. */
export function isZipWikiPath(filename: string): boolean {
  return isNzipPath(filename) || filename.toLowerCase().endsWith(".zipwiki");
}

/** Last path segment of a `/`- or `\`-separated name. */
export function posixBasename(name: string): string {
  const n = name.replace(/\\/g, "/").replace(/\/+$/, "");
  const at = n.lastIndexOf("/");
  return at >= 0 ? n.slice(at + 1) : n;
}

/**
 * Document formats whose originals may be omitted when a parse exists.
 * Plain text, markdown, and CSV always keep their primary bytes.
 */
const OMITTABLE_DOCUMENT_EXTENSIONS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".bmp",
  ".tiff",
  ".tif",
  ".webp",
  ".pdf",
  ".epub",
  ".doc",
  ".docx",
  ".docm",
  ".dot",
  ".dotm",
  ".dotx",
  ".odt",
  ".ott",
  ".rtf",
  ".pages",
  ".ppt",
  ".pptx",
  ".pptm",
  ".pot",
  ".potm",
  ".potx",
  ".odp",
  ".otp",
  ".key",
  ".xls",
  ".xlsx",
  ".xlsm",
  ".xlsb",
  ".ods",
  ".ots",
  ".numbers",
]);

/** True when `name` is a binary/office document eligible for omit-original. */
export function isOmittableDocumentSource(name: string): boolean {
  const base = posixBasename(name).toLowerCase();
  const dot = base.lastIndexOf(".");
  if (dot < 0) return false;
  return OMITTABLE_DOCUMENT_EXTENSIONS.has(base.slice(dot));
}

/**
 * Display name for a ZIP compression method. Terminal listings use the
 * Info-ZIP style `zipMethodLabel` from `archive/` (`Defl:N`) instead.
 */
export function zipMethodDisplayName(method: number): string {
  if (method === 0) return "Stored";
  if (method === 8) return "Deflate";
  if (method === 93) return "Zstd";
  return `Unk:${String(method).padStart(3, "0")}`;
}
