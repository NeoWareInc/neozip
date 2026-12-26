/** Extra Field 0x014F lookups over a listed package (no reads, no downloads). */
import { BUNDLE_PATHS } from "../core/constants.js";
import { entryHasOrigin, type OriginApiFields, type WikiEntry } from "../core/entry.js";

export type OriginSummary = {
  parsedPath: string;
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

export function primaryPathFromParsed(
  parsedEntry: string,
  aiRoot: string = BUNDLE_PATHS.aiRoot,
): string | null {
  const prefix = `${aiRoot.replace(/\/+$/, "")}/parsed/`;
  if (!parsedEntry.startsWith(prefix) || !parsedEntry.endsWith(".md")) {
    return null;
  }
  return parsedEntry.slice(prefix.length, -".md".length);
}

function summaryFromEntry(e: WikiEntry, aiRoot: string): OriginSummary | null {
  const root = aiRoot.replace(/\/+$/, "");
  const primaryPath = primaryPathFromParsed(e.name, aiRoot);
  if (primaryPath) {
    return { parsedPath: e.name, primaryPath, ...pickOriginApiFields(e) };
  }
  if (e.name.startsWith(`${root}/`) || e.name.startsWith(BUNDLE_PATHS.metaInf)) return null;
  // A primary with no parse (e.g. a text primary) carries 0x014F itself.
  return { parsedPath: `${root}/parsed/${e.name}.md`, primaryPath: e.name, ...pickOriginApiFields(e) };
}

function parsedCandidates(selector: string, aiRoot: string): string[] {
  const n = normalizeEntryName(selector);
  const prefix = `${aiRoot.replace(/\/+$/, "")}/parsed/`;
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
): OriginSummary | null {
  const n = normalizeEntryName(selector);
  const prefix = `${aiRoot.replace(/\/+$/, "")}/parsed/`;
  for (const cand of parsedCandidates(n, aiRoot)) {
    const hit = entries.find((e) => e.name === cand);
    if (hit && entryHasOrigin(hit)) {
      return summaryFromEntry(hit, aiRoot);
    }
  }
  const byPrimary = entries.find((e) => {
    if (!e.name.startsWith(prefix) || !e.name.endsWith(".md")) return false;
    const primary = primaryPathFromParsed(e.name, aiRoot);
    return primary === n && entryHasOrigin(e);
  });
  if (byPrimary) return summaryFromEntry(byPrimary, aiRoot);
  const base = n.split("/").pop() ?? n;
  const byBasename = entries.find((e) => {
    const primary = primaryPathFromParsed(e.name, aiRoot);
    return (
      entryHasOrigin(e) &&
      (primary === base || e.name.endsWith(`/${base}.md`) || e.name.endsWith(`/${base}`))
    );
  });
  return byBasename ? summaryFromEntry(byBasename, aiRoot) : null;
}

/** Extra Field 0x014F URI for a parsed path or primary name. Does not download. */
export function originLink(entries: readonly WikiEntry[], selector: string): string | null {
  return originFromEntries(entries, selector)?.originUri ?? null;
}
