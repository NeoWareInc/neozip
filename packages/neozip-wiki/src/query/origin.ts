/** Extra Field 0x014F lookups over a listed package (no reads, no downloads). */
import { BUNDLE_PATHS } from "../core/constants.js";
import { entryHasOrigin, type OriginApiFields, type WikiEntry } from "../core/entry.js";
import { isMetaPath } from "../core/layout.js";

export type OriginSummary = {
  /** Parse member of the document. Absent when the package stores no parse for it. */
  parsedPath?: string;
  primaryPath: string;
} & OriginApiFields;

export function normalizeEntryName(name: string): string {
  return name.replace(/^\/+/, "").replace(/\\/g, "/");
}

/** Copy already-formatted origin API fields (do not re-parse locators). */
export function pickOriginApiFields(src: OriginApiFields | null | undefined): OriginApiFields {
  if (!src) return {};
  return {
    ...(src.originUri ? { originUri: src.originUri } : {}),
    ...(src.originCrc32 !== undefined ? { originCrc32: src.originCrc32 } : {}),
    ...(src.originSize !== undefined ? { originSize: src.originSize } : {}),
    ...(src.originMtime !== undefined ? { originMtime: src.originMtime } : {}),
    ...(src.originMtimeUtc ? { originMtimeUtc: src.originMtimeUtc } : {}),
    ...(src.originSha256 ? { originSha256: src.originSha256 } : {}),
  };
}

function parsedPrefix(aiRoot: string, parsedDir: string): string {
  return `${aiRoot.replace(/\/+$/, "")}/${parsedDir.replace(/^\/+|\/+$/g, "")}/`;
}

export function primaryPathFromParsed(
  parsedEntry: string,
  aiRoot: string = BUNDLE_PATHS.aiRoot,
  parsedDir: string = BUNDLE_PATHS.parsedDir,
): string | null {
  const prefix = parsedPrefix(aiRoot, parsedDir);
  if (!parsedEntry.startsWith(prefix) || !parsedEntry.endsWith(".md")) {
    return null;
  }
  return parsedEntry.slice(prefix.length, -".md".length);
}

function summaryFromEntry(
  e: WikiEntry,
  aiRoot: string,
  parsedDir: string,
): OriginSummary | null {
  const root = aiRoot.replace(/\/+$/, "");
  const primaryPath = primaryPathFromParsed(e.name, aiRoot, parsedDir);
  if (primaryPath) {
    return { parsedPath: e.name, primaryPath, ...pickOriginApiFields(e) };
  }
  if (e.name.startsWith(`${root}/`) || isMetaPath(e.name)) return null;
  // A primary with no parse (e.g. a text primary) carries 0x014F itself.
  return { primaryPath: e.name, ...pickOriginApiFields(e) };
}

function parsedCandidates(selector: string, prefix: string): string[] {
  const n = normalizeEntryName(selector);
  const out: string[] = [];
  const add = (p: string) => {
    if (!out.includes(p)) out.push(p);
  };
  add(n);
  if (n.startsWith(prefix)) {
    add(n.endsWith(".md") ? n : `${n}.md`);
  } else {
    const asName = n.endsWith(".md") ? n : `${n}.md`;
    add(`${prefix}${asName}`);
    add(`${prefix}${n}.md`);
  }
  return out;
}

/** Origin for a parsed path, a primary name, or a basename. */
export function originFromEntries(
  entries: readonly WikiEntry[],
  selector: string,
  aiRoot: string = BUNDLE_PATHS.aiRoot,
  parsedDir: string = BUNDLE_PATHS.parsedDir,
): OriginSummary | null {
  const n = normalizeEntryName(selector);
  const prefix = parsedPrefix(aiRoot, parsedDir);
  for (const cand of parsedCandidates(n, prefix)) {
    const hit = entries.find((e) => e.name === cand);
    if (hit && entryHasOrigin(hit)) {
      return summaryFromEntry(hit, aiRoot, parsedDir);
    }
  }
  const byPrimary = entries.find((e) => {
    if (!e.name.startsWith(prefix) || !e.name.endsWith(".md")) return false;
    const primary = primaryPathFromParsed(e.name, aiRoot, parsedDir);
    return primary === n && entryHasOrigin(e);
  });
  if (byPrimary) return summaryFromEntry(byPrimary, aiRoot, parsedDir);
  const base = n.split("/").pop() ?? n;
  const byBasename = entries.find((e) => {
    const primary = primaryPathFromParsed(e.name, aiRoot, parsedDir);
    return (
      entryHasOrigin(e) &&
      (primary === base || e.name.endsWith(`/${base}.md`) || e.name.endsWith(`/${base}`))
    );
  });
  return byBasename ? summaryFromEntry(byBasename, aiRoot, parsedDir) : null;
}

/** Extra Field 0x014F URI for a parsed path or primary name. Does not download. */
export function originLink(
  entries: readonly WikiEntry[],
  selector: string,
  aiRoot?: string,
  parsedDir?: string,
): string | null {
  return originFromEntries(entries, selector, aiRoot, parsedDir)?.originUri ?? null;
}
