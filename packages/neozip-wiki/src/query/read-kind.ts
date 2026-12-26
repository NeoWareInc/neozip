import { isOmittableDocumentSource } from "../core/constants.js";
import { isTextDocumentSource } from "../core/text-source.js";

export const NO_EXTRACT_REASON = "No extracted text was stored for this file at pack time.";

/** Text primaries larger than this are not scanned by search or phrase reads. */
export const TEXT_PRIMARY_SCAN_BYTES = 16 * 1024 * 1024;

export type QueryReadKind = "text" | "binary" | "reject";

function normalizeName(path: string): string {
  return path.trim().replace(/\\/g, "/").replace(/^\/+/, "");
}

function isPackagePath(name: string): boolean {
  return name.startsWith("wiki/") || name.startsWith("META-INF/");
}

/**
 * What a follow-up read may open: stored text (OKF, parsed markdown, or a
 * text primary of a known text type), a binary original (refused with
 * {@link NO_EXTRACT_REASON}), or nothing. Unknown file types are not read.
 * Keep in step with the hosted query route.
 */
export function queryReadKind(path: string): QueryReadKind {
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
  if (name.startsWith("wiki/okf/") && name.endsWith(".md")) return "text";
  if (name.startsWith("wiki/parsed/") && name.endsWith(".md")) return "text";
  if (isPackagePath(name)) return "reject";
  if (isTextDocumentSource(name)) return "text";
  if (isOmittableDocumentSource(name)) return "binary";
  return "reject";
}

/** True when `name` is a primary (not `wiki/` or `META-INF/`) of a known text type. */
export function isTextPrimaryEntry(name: string): boolean {
  const n = normalizeName(name);
  return !isPackagePath(n) && queryReadKind(n) === "text";
}
