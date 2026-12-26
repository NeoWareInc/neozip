/**
 * Ranked discovery over OKF concept cards (preferred) and document text:
 * parsed markdown and text primaries. Returns snippets, never full bodies.
 */
import type { WikiEntry } from "../core/entry.js";
import {
  parseFrontmatterFields,
  resolveOkfResource,
  splitFrontmatter,
} from "../core/frontmatter.js";
import { DEFAULT_LAYOUT, isConceptPath, type PackageLayout } from "../core/layout.js";
import type { ReadStep } from "./drive.js";
import { readHintsForSearchHit, type CatalogReadHints } from "./hints.js";
import { layoutSteps } from "./layout.js";
import { parseWikiSearchIndex, scoreWikiSearchDoc, wikiSearchDocBlob } from "./legacy-index.js";
import { TEXT_PRIMARY_SCAN_BYTES, isTextPrimaryEntry } from "./read-kind.js";
import { scoreField, snippetAround, tokenizeSearchQuery } from "./text.js";

/** `parsed` covers all document text: parsed markdown and text primaries. */
export type SearchScope = "okf" | "parsed" | "okf,parsed";

/** `okf` concept card, `parsed` markdown extract, or a `text` primary searched as stored. */
export type SearchHitKind = "okf" | "parsed" | "text";

export type EvidencePassage = {
  path: string;
  text: string;
  truncated: boolean;
};

export type EvidenceGap = {
  path: string;
  reason: string;
  originUri?: string;
};

export type SearchHit = {
  score: number;
  kind: SearchHitKind;
  path: string;
  title?: string;
  snippet: string;
  sources?: string[];
  /**
   * True when this hit is a document-text fallback because no OKF card matched.
   * It is evidence, not a catalog card.
   */
  evidence?: boolean;
  /** Document text files (parsed markdown or text primaries) this hit cites (`withDocuments`). */
  documents?: string[];
  /** CLI / MCP next-step hints (`read --okf …` / `read --parsed …` / `read --entry …`). */
  readHints?: CatalogReadHints;
  /** Cited parsed or text-primary windows. Absent on `search`; filled by `query`. */
  passages?: EvidencePassage[];
  /** Citations whose text was never stored at pack time. */
  gaps?: EvidenceGap[];
};

export type SearchOptions = {
  in?: SearchScope;
  limit?: number;
  snippetChars?: number;
  /** Add `documents` (cited document text present in the package) to each hit. */
  withDocuments?: boolean;
  /** Layout already resolved by the caller. Default: read from the manifest. */
  layout?: PackageLayout;
};

export type SearchResult = {
  package: string;
  query: string;
  hits: SearchHit[];
};

function sourcesFromFrontmatter(md: string): string[] | undefined {
  const { frontmatter } = splitFrontmatter(md);
  if (!frontmatter) return undefined;
  const fields = parseFrontmatterFields(frontmatter);
  const sources = fields.sources;
  if (!Array.isArray(sources) || sources.length === 0) return undefined;
  return sources
    .map((s) => (typeof s === "object" && s && "resource" in s ? String(s.resource) : null))
    .filter((x): x is string => Boolean(x));
}

/**
 * Document text cited by `sources` that exists in the package: parsed
 * markdown, and text primaries (which have no parse).
 */
export function citedParsedDocuments(
  sources: readonly string[] | undefined,
  names: ReadonlySet<string>,
  layout: PackageLayout = DEFAULT_LAYOUT,
): string[] {
  const found: string[] = [];
  for (const resource of sources ?? []) {
    const resolved = resolveOkfResource(layout.okfRoot, resource);
    if (!resolved || !names.has(resolved) || found.includes(resolved)) continue;
    const parsed =
      resolved.startsWith(layout.parsed) && resolved.toLowerCase().endsWith(".md");
    if (!parsed && !isTextPrimaryEntry(resolved, layout)) continue;
    found.push(resolved);
  }
  return found;
}

/**
 * Parsed markdown first, then text primaries. Skips primaries too large to
 * scan, and primaries that also have a parse (packages written before text
 * primaries stopped being parsed).
 */
export function documentTextEntries(
  entries: readonly WikiEntry[],
  layout: PackageLayout = DEFAULT_LAYOUT,
): WikiEntry[] {
  const files = entries.filter((e) => !e.name.endsWith("/"));
  const parsed = files.filter(
    (e) => e.name.startsWith(layout.parsed) && e.name.endsWith(".md"),
  );
  const parsedNames = new Set(parsed.map((e) => e.name));
  const text = files.filter(
    (e) =>
      isTextPrimaryEntry(e.name, layout) &&
      e.uncompressedSize <= TEXT_PRIMARY_SCAN_BYTES &&
      !parsedNames.has(`${layout.parsed}${e.name}.md`),
  );
  return [...parsed, ...text];
}

function parseIndexHrefs(
  indexMd: string,
  okfRoot: string,
): Array<{ path: string; title?: string; description?: string }> {
  const rows: Array<{ path: string; title?: string; description?: string }> = [];
  const re = /^\*\s+\[([^\]]+)\]\(([^)]+)\)(?:\s*-\s*(.+))?$/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(indexMd)) !== null) {
    const href = m[2]!.trim().replace(/^\.\//, "");
    const path = href.startsWith(okfRoot) ? href : `${okfRoot}${href.replace(/^\/+/, "")}`;
    rows.push({
      path,
      title: m[1]?.trim(),
      description: m[3]?.trim(),
    });
  }
  return rows;
}

function hitFromOkfMarkdown(
  path: string,
  md: string,
  tokens: string[],
  snippetChars: number,
): SearchHit | null {
  const { frontmatter, body } = splitFrontmatter(md);
  const fields = frontmatter
    ? parseFrontmatterFields(frontmatter)
    : ({} as ReturnType<typeof parseFrontmatterFields>);
  const title = fields.title ? String(fields.title) : undefined;
  const description = fields.description ? String(fields.description) : undefined;
  const type = fields.type ? String(fields.type) : undefined;
  const tags = Array.isArray(fields.tags) ? fields.tags.map(String).join(" ") : undefined;

  let score = 0;
  score += scoreField(title, tokens, 4);
  score += scoreField(tags, tokens, 3);
  score += scoreField(description, tokens, 2);
  score += scoreField(type, tokens, 1.5);
  score += scoreField(body, tokens, 0.5);
  if (score <= 0) return null;

  const blob = [title, description, tags, type, body].filter(Boolean).join("\n");
  return {
    score,
    kind: "okf",
    path,
    title,
    snippet: snippetAround(blob, tokens, snippetChars),
    sources: sourcesFromFrontmatter(md),
  };
}

/**
 * Rank OKF cards (and document text when asked, or when no card matches).
 * Reads are strict: a corrupt entry fails the search.
 */
export function* searchSteps(
  entries: readonly WikiEntry[],
  query: string,
  opts: SearchOptions = {},
): ReadStep<SearchHit[]> {
  const tokens = tokenizeSearchQuery(query);
  // Default: OKF cards only. Document text is a fallback when nothing matches,
  // or an explicit scope (`parsed` / `okf,parsed`).
  const fallbackToParsed = opts.in === undefined;
  const scope = opts.in ?? "okf";
  const wantOkf = scope.includes("okf");
  const wantParsed = scope.includes("parsed");
  const limit = Math.min(Math.max(opts.limit ?? 10, 1), 25);
  const snippetChars = Math.min(Math.max(opts.snippetChars ?? 240, 40), 2000);

  const layout = opts.layout ?? (yield* layoutSteps(entries));
  const hits: SearchHit[] = [];
  const entryNames = new Set(entries.map((e) => e.name));
  const read = (path: string) => ({ path, strict: true });

  if (wantOkf) {
    let usedCatalog = false;
    if (entryNames.has(layout.searchIndex)) {
      const raw = yield read(layout.searchIndex);
      const catalog = raw ? parseWikiSearchIndex(raw) : null;
      if (catalog && catalog.documents.length > 0) {
        usedCatalog = true;
        const ranked = catalog.documents
          .map((doc) => ({ doc, score: scoreWikiSearchDoc(doc, tokens) }))
          .filter((r) => r.score > 0)
          .sort((a, b) => b.score - a.score);
        const take = ranked.slice(0, Math.max(limit * 3, limit));
        for (const { doc } of take) {
          if (entryNames.has(doc.path)) {
            const md = yield read(doc.path);
            const hit = md ? hitFromOkfMarkdown(doc.path, md, tokens, snippetChars) : null;
            if (hit) {
              hits.push(hit);
              continue;
            }
          }
          hits.push({
            score: scoreWikiSearchDoc(doc, tokens),
            kind: "okf",
            path: doc.path,
            title: doc.title,
            snippet: snippetAround(wikiSearchDocBlob(doc), tokens, snippetChars),
          });
        }
      }
    }

    if (!usedCatalog) {
      const indexPath = layout.okfIndex;
      let indexRows: Array<{ path: string; title?: string; description?: string }> = [];
      if (entryNames.has(indexPath)) {
        const indexMd = yield read(indexPath);
        indexRows = indexMd ? parseIndexHrefs(indexMd, layout.okfRoot) : [];
      }
      const indexHits = indexRows
        .map((row) => ({
          row,
          score:
            scoreField(row.title, tokens, 4) +
            scoreField(row.description, tokens, 2) +
            scoreField(row.path, tokens, 1),
        }))
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score);

      const strongIndex = indexHits.filter((h) => h.score >= 4);
      const preferIndex =
        strongIndex.length >= Math.min(limit, 3) ||
        (indexHits.length > 0 && indexHits.length <= limit);

      const candidates = preferIndex
        ? indexHits.slice(0, Math.max(limit * 3, limit)).map((h) => h.row.path)
        : entries.filter((e) => isConceptPath(e.name, layout)).map((e) => e.name);

      for (const name of candidates) {
        if (!entryNames.has(name)) continue;
        const md = yield read(name);
        const hit = md ? hitFromOkfMarkdown(name, md, tokens, snippetChars) : null;
        if (hit) hits.push(hit);
      }
    }
  }

  const strongOkf = hits.filter((h) => h.kind === "okf" && h.score >= 4).length;
  const skipParsed = wantParsed && strongOkf >= limit;
  const okfMiss = fallbackToParsed && !hits.some((h) => h.kind === "okf");
  if ((wantParsed && !skipParsed) || okfMiss) {
    const documentFiles = documentTextEntries(entries, layout).slice(0, 80);
    for (const e of documentFiles) {
      const full = yield read(e.name);
      if (!full) continue;
      const text = full.slice(0, 64_000);
      const score = scoreField(text, tokens, 1);
      if (score <= 0) continue;
      const parsed = e.name.startsWith(layout.parsed);
      const stem = parsed ? (e.name.split("/").pop()?.replace(/\.md$/i, "") ?? e.name) : e.name;
      hits.push({
        score: score * 0.6,
        kind: parsed ? "parsed" : "text",
        path: e.name,
        title: parsed ? stem : (e.name.split("/").pop() ?? e.name),
        snippet: snippetAround(text, tokens, snippetChars),
        sources: [stem],
        ...(okfMiss ? { evidence: true } : {}),
      });
    }
  }

  hits.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  const seen = new Set<string>();
  const unique: SearchHit[] = [];
  for (const h of hits) {
    if (seen.has(h.path)) continue;
    seen.add(h.path);
    const documents = opts.withDocuments
      ? h.kind === "okf"
        ? citedParsedDocuments(h.sources, entryNames, layout)
        : [h.path]
      : [];
    unique.push({
      ...h,
      ...(documents.length > 0 ? { documents } : {}),
      readHints: readHintsForSearchHit(h, layout),
    });
    if (unique.length >= limit) break;
  }
  return unique;
}

/** Pretty search results with read hints. */
export function formatSearchText(args: {
  package: string;
  query: string;
  hits: Array<SearchHit & { readHints?: CatalogReadHints }>;
}): string {
  const lines: string[] = [];
  lines.push(`Package: ${args.package}`);
  lines.push(`Query:   ${args.query}`);
  lines.push(`Hits:    ${args.hits.length}`);
  lines.push("");
  if (args.hits.length === 0) {
    lines.push("(no hits)");
    return lines.join("\n");
  }
  for (const [i, h] of args.hits.entries()) {
    const title = h.title ? ` — ${h.title}` : "";
    const role = h.evidence ? "evidence" : h.kind;
    lines.push(`${i + 1}. [${role}] ${h.path}${title}  (score ${h.score.toFixed(1)})`);
    lines.push(`   ${h.snippet.replace(/\s+/g, " ").trim()}`);
    lines.push(`   → ${(h.readHints?.next ?? []).join("  |  ")}`);
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}
