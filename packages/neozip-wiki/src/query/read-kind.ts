import { isOmittableDocumentSource } from "../core/constants.js";
import { DEFAULT_LAYOUT, isMetaPath, type PackageLayout } from "../core/layout.js";
import { isTextDocumentSource, isTextMimeType } from "../core/text-source.js";

export const NO_EXTRACT_REASON = "No extracted text was stored for this file at pack time.";

/** Text primaries larger than this are not scanned by search or phrase reads. */
export const TEXT_PRIMARY_SCAN_BYTES = 16 * 1024 * 1024;

export type QueryReadKind = "text" | "binary" | "reject";

function normalizeName(path: string): string {
  return path.trim().replace(/\\/g, "/").replace(/^\/+/, "");
}

function isPackagePath(name: string, layout: PackageLayout): boolean {
  return name.startsWith(layout.rootPrefix) || isMetaPath(name);
}

/**
 * What a follow-up read may open: stored text (OKF, parsed markdown, or a
 * text primary of a known text type), a binary original (refused with
 * {@link NO_EXTRACT_REASON}), or nothing. Unknown file types are not read. A
 * text-named primary whose manifest `mimeType` is not textual (an MPEG stream
 * named `clip.ts`) is binary.
 * Keep in step with the hosted query route.
 */
export function queryReadKind(
  path: string,
  layout: PackageLayout = DEFAULT_LAYOUT,
): QueryReadKind {
  const name = normalizeName(path);
  if (
    !name ||
    name.length > 512 ||
    name.includes("..") ||
    name.includes("\0") ||
    name.includes("://") ||
    name.endsWith("/")
  ) {
    return "reject";
  }
  if (name.startsWith(layout.okfRoot) && name.endsWith(".md")) return "text";
  if (name.startsWith(layout.parsed) && name.endsWith(".md")) return "text";
  if (isPackagePath(name, layout)) return "reject";
  if (isTextDocumentSource(name)) {
    const mimeType = layout.mimeTypes.get(name);
    return mimeType === undefined || isTextMimeType(mimeType) ? "text" : "binary";
  }
  if (isOmittableDocumentSource(name)) return "binary";
  return "reject";
}

/** True when `name` is a primary (not the AI root or `META-INF/`) of a known text type. */
export function isTextPrimaryEntry(
  name: string,
  layout: PackageLayout = DEFAULT_LAYOUT,
): boolean {
  const n = normalizeName(name);
  return !isPackagePath(n, layout) && queryReadKind(n, layout) === "text";
}
