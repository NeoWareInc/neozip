/** Next-read hints for catalog rows and search hits (CLI `read` / MCP tools). */
import { BUNDLE_PATHS, posixBasename } from "../core/constants.js";
import { resolveOkfResource } from "../core/frontmatter.js";

export type CatalogReadHints = {
  /** Stem for `read --okf <stem>` / MCP `read_okf` stem. */
  okfStem?: string;
  /** Name for `read --parsed <name>` / MCP `read_parsed` name. */
  parsedName?: string;
  /** Archive entry path of the original when present. */
  originalPath?: string;
  /** Remote / file: locator from Extra Field 0x014F when original is omitted. */
  originUri?: string;
  /** Short CLI-style hints (relative to `read`). */
  next: string[];
};

export function okfStemFromPath(okfPath: string): string {
  return posixBasename(okfPath).replace(/\.md$/i, "");
}

export function parsedNameFromPath(parsedPath: string): string {
  return posixBasename(parsedPath).replace(/\.md$/i, "");
}

export function buildReadHints(args: {
  hasOkf: boolean;
  okfPath: string | null;
  hasParsed: boolean;
  parsedPath: string | null;
  hasOriginal: boolean;
  primary: string;
  originUri?: string | null;
}): CatalogReadHints {
  const next: string[] = [];
  let okfStem: string | undefined;
  let parsedName: string | undefined;
  if (args.hasOkf && args.okfPath) {
    okfStem = okfStemFromPath(args.okfPath);
    next.push(`read --okf ${okfStem}`);
  }
  if (args.hasParsed && args.parsedPath) {
    parsedName = parsedNameFromPath(args.parsedPath);
    next.push(`read --parsed ${parsedName}`);
  }
  if (args.hasOriginal) {
    next.push(`read --entry ${args.primary}`);
  } else if (args.originUri) {
    next.push(`origin --fetch --parsed ${parsedName ?? args.primary}`);
  }
  if (next.length === 0) {
    next.push("(no OKF or parse yet — re-pack with LibreOffice / parser)");
  }
  return {
    ...(okfStem ? { okfStem } : {}),
    ...(parsedName ? { parsedName } : {}),
    ...(args.hasOriginal ? { originalPath: args.primary } : {}),
    ...(args.originUri ? { originUri: args.originUri } : {}),
    next,
  };
}

/** Attach CLI/MCP read hints to a search hit. */
export function readHintsForSearchHit(hit: {
  kind: "okf" | "parsed" | "text";
  path: string;
  sources?: string[];
}): CatalogReadHints {
  const next: string[] = [];
  let okfStem: string | undefined;
  let parsedName: string | undefined;
  let originalPath: string | undefined;
  if (hit.kind === "okf") {
    okfStem = okfStemFromPath(hit.path);
    next.push(`read --okf ${okfStem}`);
    const sources = hit.sources ?? [];
    const parsedSource = sources.find((s) => /(^|\/)parsed\//.test(s));
    const primary = parsedSource
      ? null
      : sources
          .map((s) => resolveOkfResource(BUNDLE_PATHS.okfRoot, s))
          .find((p): p is string => p !== null && !p.startsWith("wiki/"));
    if (parsedSource) {
      parsedName = posixBasename(parsedSource).replace(/\.md$/i, "");
      next.push(`read --parsed ${parsedName}`);
    } else if (primary) {
      originalPath = primary;
      next.push(`read --entry ${primary}`);
    } else if (sources.length > 0) {
      parsedName = posixBasename(sources[0]!);
      next.push(`read --parsed ${parsedName}`);
    }
  } else if (hit.kind === "text") {
    originalPath = hit.path;
    next.push(`read --entry ${hit.path}`);
  } else {
    parsedName = parsedNameFromPath(hit.path);
    next.push(`read --parsed ${parsedName}`);
  }
  return {
    ...(okfStem ? { okfStem } : {}),
    ...(parsedName ? { parsedName } : {}),
    ...(originalPath ? { originalPath } : {}),
    next,
  };
}
