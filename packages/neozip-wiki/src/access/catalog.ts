/**
 * Human / agent catalog: one row per input document with OKF, parse, original, next-read hints.
 */
import {
  loadPackageInventory,
  useZipHandle,
  readZipEntryVerified,
  listZipEntries,
} from "../archive/index.js";
import { isConceptPath, layoutFromManifest } from "../core/layout.js";
import { parseFrontmatterFields, splitFrontmatter } from "../core/frontmatter.js";
import { isTextDocumentSource } from "../core/text-source.js";
import { buildReadHints, type CatalogReadHints } from "../query/hints.js";
import { resolvePackagePath, rethrowAccess } from "./resolve.js";

export {
  buildReadHints,
  readHintsForSearchHit,
  type CatalogReadHints,
} from "../query/hints.js";
export { formatSearchText } from "../query/search.js";

export type CatalogRow = {
  /** Primary path P (logical). */
  primary: string;
  /** OKF title, or null when no concept card. */
  title: string | null;
  /** OKF type, or null when no concept card. */
  type: string | null;
  hasOkf: boolean;
  okfPath: string | null;
  hasParsed: boolean;
  parsedPath: string | null;
  /** Original bytes present in the archive. */
  hasOriginal: boolean;
  originalPath: string | null;
  /** Extra Field 0x014F URI when known (remote or file:). */
  originUri: string | null;
  readHints: CatalogReadHints;
};

export type CatalogResult = {
  package: string;
  digest: string | null;
  primaryCount: number;
  okfPresent: boolean;
  conceptCount: number;
  rows: CatalogRow[];
};

/** Keys on each catalog row — CLI `open --json` and MCP `open.catalog.rows[]`. */
export const CATALOG_ROW_FIELDS = [
  "primary",
  "title",
  "type",
  "hasOkf",
  "okfPath",
  "hasParsed",
  "parsedPath",
  "hasOriginal",
  "originalPath",
  "originUri",
  "readHints",
] as const satisfies readonly (keyof CatalogRow)[];

/** Keys on the catalog object — CLI `open --json` and MCP `open.catalog`. */
export const CATALOG_RESULT_FIELDS = [
  "package",
  "digest",
  "primaryCount",
  "okfPresent",
  "conceptCount",
  "rows",
] as const satisfies readonly (keyof CatalogResult)[];

export type SearchHitWithHints = {
  score: number;
  kind: "okf" | "parsed" | "text";
  path: string;
  title?: string;
  snippet: string;
  sources?: string[];
  evidence?: boolean;
  readHints: CatalogReadHints;
};

function readOkfMeta(
  zipPath: string,
  okfPath: string,
): { title: string | null; type: string | null } {
  try {
    const md = readZipEntryVerified(zipPath, okfPath).data.toString("utf8");
    const { frontmatter } = splitFrontmatter(md);
    if (!frontmatter) return { title: null, type: null };
    const fields = parseFrontmatterFields(frontmatter);
    return {
      title: fields.title ? String(fields.title) : null,
      type: fields.type ? String(fields.type) : null,
    };
  } catch (err) {
    rethrowAccess(err);
  }
}

/**
 * Build a catalog of every logical primary (including unparsed / no-OKF).
 */
export function buildCatalog(packagePath?: string): CatalogResult {
  const path = resolvePackagePath(packagePath);
  return useZipHandle(path, () => buildCatalogLoaded(path));
}

function buildCatalogLoaded(path: string): CatalogResult {
  const inv = loadPackageInventory(path);
  const listed = listZipEntries(path);
  const layout = layoutFromManifest(inv.manifest);
  const originUriByEntry = new Map<string, string>();
  for (const e of listed) {
    if (e.originUri) originUriByEntry.set(e.name, e.originUri);
  }
  const digest =
    typeof inv.manifest?.ai?.digest === "string"
      ? inv.manifest.ai.digest
      : null;
  const conceptCount = [...inv.names].filter((n) => isConceptPath(n, layout)).length;
  const okfPresent =
    Boolean(inv.manifest?.ai?.okf?.present) || conceptCount > 0;

  const rows: CatalogRow[] = [];
  for (const primary of [...inv.primaries.keys()].sort()) {
    const slot = inv.primaries.get(primary)!;
    const hasOkf = inv.names.has(slot.okfPath);
    const okfPath = hasOkf ? slot.okfPath : null;
    let title: string | null = null;
    let type: string | null = null;
    if (okfPath) {
      const meta = readOkfMeta(path, okfPath);
      title = meta.title;
      type = meta.type;
    } else if (slot.manifest?.documentType) {
      type = String(slot.manifest.documentType);
    }
    const originUri =
      slot.manifest?.origin?.uri ||
      // 0x014F sits on the parse member, or on the primary when it has no parse.
      originUriByEntry.get(slot.parsedPath ?? primary) ||
      null;
    const hasOriginal = slot.sourceIncluded && slot.hasPrimaryEntry;
    rows.push({
      primary,
      title,
      type,
      hasOkf,
      okfPath,
      hasParsed: slot.hasParsed,
      parsedPath: slot.parsedPath,
      hasOriginal,
      originalPath: hasOriginal ? primary : null,
      originUri,
      readHints: buildReadHints({
        hasOkf,
        okfPath,
        hasParsed: slot.hasParsed,
        parsedPath: slot.parsedPath,
        hasOriginal,
        primary,
        originUri,
      }),
    });
  }

  return {
    package: path,
    digest,
    primaryCount: rows.length,
    okfPresent,
    conceptCount,
    rows,
  };
}

function pad(s: string, w: number): string {
  if (s.length > w) return s.slice(0, w - 1) + "…";
  return s + " ".repeat(w - s.length);
}

function yesNo(v: boolean): string {
  return v ? "yes" : "no";
}

/** Pretty catalog for terminals (not JSON). `cli` names the command in the footer. */
export function formatCatalogText(catalog: CatalogResult, cli = "zipwiki"): string {
  const lines: string[] = [];
  lines.push(`Package: ${catalog.package}`);
  const digest = catalog.digest?.trim();
  if (digest) lines.push(`Digest:  ${digest}`);
  lines.push(
    `Documents: ${catalog.primaryCount}  |  OKF: ${catalog.okfPresent ? `yes (${catalog.conceptCount} concepts)` : "no"}`,
  );
  lines.push("");
  if (catalog.rows.length === 0) {
    lines.push("(no documents)");
    return `${lines.join("\n")}\n`;
  }

  const colPrimary = Math.min(
    36,
    Math.max(12, ...catalog.rows.map((r) => r.primary.length)),
  );
  const colOkf = 28;
  lines.push(
    `${pad("DOCUMENT", colPrimary)}  ${pad("OKF", colOkf)}  PARSED  ORIG  NEXT`,
  );
  lines.push(
    `${"-".repeat(colPrimary)}  ${"-".repeat(colOkf)}  ------  ----  ----`,
  );

  for (const r of catalog.rows) {
    const okfLabel = r.hasOkf
      ? [r.title, r.type ? `(${r.type})` : null].filter(Boolean).join(" ") ||
        r.okfPath ||
        "yes"
      : r.type
        ? `(no OKF · ${r.type})`
        : "(no OKF)";
    const next = r.readHints.next[0] ?? "—";
    const parsedLabel =
      !r.hasParsed && r.hasOriginal && isTextDocumentSource(r.primary) ? "text" : yesNo(r.hasParsed);
    lines.push(
      `${pad(r.primary, colPrimary)}  ${pad(okfLabel, colOkf)}  ${pad(parsedLabel, 6)}  ${pad(yesNo(r.hasOriginal), 4)}  ${next}`,
    );
    for (const extra of r.readHints.next.slice(1)) {
      lines.push(
        `${" ".repeat(colPrimary)}  ${" ".repeat(colOkf)}  ${" ".repeat(6)}  ${" ".repeat(4)}  ${extra}`,
      );
    }
  }
  lines.push("");
  lines.push(
    `Next: ${cli} search <package> "<query>"  |  ${cli} read <package> --okf <stem>`,
  );
  return `${lines.join("\n")}\n`;
}
