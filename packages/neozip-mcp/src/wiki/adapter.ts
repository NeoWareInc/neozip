/**
 * ZipWiki (.zipwiki) access for MCP tools, backed by neozip-wiki — the same
 * library `neozip wiki …` in neozip-cli calls.
 *
 * neozip-wiki resolves relative paths and the default `wiki.zipwiki` against
 * process.cwd(); MCP hosts start servers in arbitrary directories, so every
 * path handed to the library here is absolute and PathSandbox-validated.
 */

import * as fs from "fs";
import * as path from "path";
import * as neozipWiki from "neozip-wiki";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";

export const wiki = neozipWiki;

export const DEFAULT_WIKI_PACKAGE = neozipWiki.DEFAULT_PACKAGE_NAME;
const PACKAGE_EXT = /\.(zipwiki|nzip|zip)$/i;

export class WikiToolError extends Error {
  readonly code: string;
  constructor(message: string, code = "invalid_args") {
    super(message);
    this.name = "WikiToolError";
    this.code = code;
  }
}

/**
 * Resolve the `package` tool arg to an absolute, sandboxed path. When omitted,
 * use the first sandbox root that contains `wiki.zipwiki`.
 */
export async function resolveWikiPackage(
  packageArg: string | undefined,
  sandbox: PathSandbox,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig
): Promise<string> {
  const raw = packageArg?.trim();
  let resolved: string;
  if (raw) {
    if (!PACKAGE_EXT.test(raw)) {
      throw new WikiToolError(
        `Unsupported package extension: ${raw} (expected .zipwiki, .nzip, or .zip)`
      );
    }
    resolved = await sandbox.validatePath(raw);
  } else {
    const found = config.sandboxPaths
      .map((root) => path.resolve(root, DEFAULT_WIKI_PACKAGE))
      .find((candidate) => fs.existsSync(candidate));
    if (!found) {
      throw new WikiToolError(
        `No ${DEFAULT_WIKI_PACKAGE} found in sandbox roots (${config.sandboxPaths.join(", ")}). Pass \`package\`.`,
        "not_found"
      );
    }
    resolved = await sandbox.validatePath(found);
  }
  if (!fs.existsSync(resolved)) {
    throw new WikiToolError(`Package not found: ${resolved}`, "not_found");
  }
  await resourceLimiter.checkFileSize(resolved);
  assertZipWikiPackage(resolved);
  return resolved;
}

/**
 * A package is ZipWiki only when its manifest says so: NeoZip `format` and a
 * `"zipwiki"` feature claim in `profiles` (NEOZIP_APPNOTE manifest registry).
 * Plain .zip and regular .nzip archives — including .nzip files that carry a
 * NeoZip manifest for integrity/token profiles — are not ZipWiki.
 */
export function isZipWikiManifest(manifest: unknown): boolean {
  if (!manifest || typeof manifest !== "object") return false;
  const m = manifest as { format?: unknown; profiles?: unknown };
  return (
    m.format === "neozip" &&
    Array.isArray(m.profiles) &&
    m.profiles.includes("zipwiki")
  );
}

/** wiki_* tools only; ZIP/NZIP tools never call this. */
function assertZipWikiPackage(packagePath: string): void {
  let manifest: unknown;
  try {
    const read = neozipWiki.readManifest({ package: packagePath, maxBytes: 1024 * 1024 });
    manifest = read.text ? JSON.parse(read.text) : undefined;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === "integrity_failed" || code === "invalid_package") throw err;
    manifest = undefined;
  }
  if (!isZipWikiManifest(manifest)) {
    throw new WikiToolError(
      `Not a ZipWiki package (manifest does not declare the "zipwiki" profile): ${packagePath}. Use list / info / read_entry / grep_entries / extract for regular ZIP and NZIP archives.`
    );
  }
}

/** Clamp a caller-supplied byte budget to the server's read limit. */
export function clampMaxBytes(
  requested: number | undefined,
  config: NeoZipMcpConfig
): number {
  const cap = config.maxReadChars;
  if (requested == null || !Number.isFinite(requested) || requested <= 0) return cap;
  return Math.min(Math.floor(requested), cap);
}

export const WIKI_MAX_LIMIT = 50;

export function clampLimit(requested: number | undefined): number | undefined {
  if (requested == null || !Number.isFinite(requested)) return undefined;
  return Math.max(1, Math.min(Math.floor(requested), WIKI_MAX_LIMIT));
}

const CODE_LABEL: Record<string, string> = {
  not_found: "Not found",
  integrity_failed: "Integrity check failed",
  invalid_args: "Invalid arguments",
};

/** Human-readable error text with the neozip-wiki AccessError code. */
export function formatWikiError(err: unknown): string {
  const e = err as { code?: unknown; message?: unknown };
  const message =
    typeof e?.message === "string" ? e.message : String(err);
  const code = typeof e?.code === "string" ? e.code : undefined;
  if (code && CODE_LABEL[code]) {
    return `${CODE_LABEL[code]} [${code}]: ${message}`;
  }
  return message;
}
