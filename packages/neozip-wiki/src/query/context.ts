/**
 * Context for answering a question from one package: ranked hits, the top
 * bodies, cited passages, gaps, and deep windows around rare query terms.
 * Portals send this to a model; the CLI can print it.
 */
import type { WikiEntry } from "../core/entry.js";
import type { PackageLayout } from "../core/layout.js";
import type { QuerySkipped, ReadStep } from "./drive.js";
import { evidenceSteps } from "./evidence.js";
import type { CatalogReadHints } from "./hints.js";
import { layoutSteps } from "./layout.js";
import { TEXT_PRIMARY_SCAN_BYTES, queryReadKind } from "./read-kind.js";
import {
  documentTextEntries,
  searchSteps,
  type EvidenceGap,
  type EvidencePassage,
  type SearchHit,
  type SearchHitKind,
} from "./search.js";
import {
  DEEP_PASSAGE_CHARS,
  PASSAGE_CHARS,
  SECTION_HINT,
  bestPassageOffset,
  passageAround,
  sliceAroundOffset,
  tokenMatchIndex,
  tokenMatchLastIndex,
  tokenizeSearchQuery,
} from "./text.js";

/** Same cap as hosted OKF samples. Larger bodies are marked truncated. */
export const QUERY_BODY_CHARS = 12_000;
const HIT_LIMIT = 10;
const READ_TOP_K = 3;

export type QueryHit = {
  score: number;
  kind: SearchHitKind;
  path: string;
  title?: string;
  snippet: string;
  /** Document text used because no concept card matched. */
  evidence?: boolean;
  /** Full extracted-text files this concept cites. */
  documents?: string[];
  /** CLI / MCP next-step hints. */
  readHints?: CatalogReadHints;
};

export type QueryExcerpt = {
  path: string;
  title?: string;
  kind: SearchHitKind | "gap";
  text: string;
  truncated: boolean;
  /** Full extracted-text files this concept cites. */
  documents?: string[];
};

export type QueryPassage = EvidencePassage;
export type QueryGap = EvidenceGap;

export type PackageQuery = {
  query: string;
  hits: QueryHit[];
  excerpts: QueryExcerpt[];
  passages: QueryPassage[];
  gaps: QueryGap[];
  skipped: QuerySkipped[];
};

/**
 * Rank cards with the shared search, read the top bodies, attach cited
 * passages and gaps, then add deep windows for section terms (e.g. termination).
 * `skipped` is filled by the reader the caller passes to the driver.
 */
export function* contextSteps(
  entries: readonly WikiEntry[],
  query: string,
  skipped: QuerySkipped[] = [],
): ReadStep<PackageQuery> {
  const files = entries.filter((entry) => !entry.name.endsWith("/"));
  const trimmed = query.trim();
  if (!trimmed) {
    return { query: "", hits: [], excerpts: [], passages: [], gaps: [], skipped };
  }
  const tokens = tokenizeSearchQuery(trimmed);
  const layout = yield* layoutSteps(files);

  let ranked: SearchHit[];
  try {
    ranked = yield* searchSteps(files, trimmed, { limit: HIT_LIMIT, withDocuments: true, layout });
  } catch {
    ranked = [];
  }

  const excerpts: QueryExcerpt[] = [];
  for (const hit of ranked.slice(0, READ_TOP_K)) {
    const body = yield { path: hit.path };
    if (body == null) continue;
    // For long document text, send the window around distinctive query terms
    // so deep sections (e.g. Termination) reach the model on the first turn.
    const around = hit.kind !== "okf" ? passageAround(body, tokens, QUERY_BODY_CHARS) : null;
    excerpts.push({
      path: hit.path,
      title: hit.title,
      kind: hit.kind,
      text: around?.text ?? body.slice(0, QUERY_BODY_CHARS),
      truncated: around ? around.truncated : body.length > QUERY_BODY_CHARS,
      ...(hit.documents && hit.documents.length > 0 ? { documents: hit.documents } : {}),
    });
  }

  const evidence = yield* evidenceSteps(files, ranked, trimmed, layout);
  const passages: QueryPassage[] = evidence.hits.flatMap((hit) => hit.passages ?? []);
  const gaps: QueryGap[] = evidence.hits.flatMap((hit) => hit.gaps ?? []);
  let passageBudget = 3 - passages.length;

  // When OKF cards match branding terms at the top of a long act, also pull a
  // deep window around rare query terms (e.g. termination).
  const focusTokens = tokens.filter((token) => token.length >= 6 || SECTION_HINT.test(token));
  if (focusTokens.length > 0 && passageBudget > 0) {
    const targets =
      evidence.citedParsePaths.length > 0
        ? evidence.citedParsePaths
        : documentTextEntries(files, layout)
            .slice(0, 8)
            .map((entry) => entry.name);
    for (const path of targets) {
      if (passageBudget <= 0) break;
      const markdown = yield { path };
      if (!markdown) continue;
      const idx = bestPassageOffset(markdown, focusTokens);
      if (idx < 0) continue;
      const existing = passages.find((passage) => passage.path === path);
      if (existing) {
        const existingStart = markdown.indexOf(existing.text.replace(/^…/, "").slice(0, 40));
        if (existingStart >= 0 && Math.abs(existingStart - idx) < PASSAGE_CHARS) continue;
      }
      const window = passageAround(markdown, focusTokens, DEEP_PASSAGE_CHARS);
      if (!window) continue;
      passages.push({ path, ...window });
      passageBudget -= 1;
    }
  }

  const seeded = yield* seedDeepPassages(files, tokens, passages, layout);
  if (seeded.length > 0) passages.unshift(...seeded);

  return {
    query: trimmed,
    hits: ranked.map((hit) => ({
      score: hit.score,
      kind: hit.kind,
      path: hit.path,
      title: hit.title,
      snippet: hit.snippet,
      ...(hit.evidence ? { evidence: true } : {}),
      ...(hit.documents && hit.documents.length > 0 ? { documents: hit.documents } : {}),
      ...(hit.readHints ? { readHints: hit.readHints } : {}),
    })),
    excerpts,
    passages,
    gaps,
    skipped,
  };
}

/**
 * Deterministic deep hits: scan stored text for section/focus query terms and
 * return windows the model must see on the first turn.
 */
function* seedDeepPassages(
  entries: readonly WikiEntry[],
  tokens: string[],
  already: QueryPassage[],
  layout: PackageLayout,
): ReadStep<QueryPassage[]> {
  const focus = [
    ...tokens.filter((token) => SECTION_HINT.test(token)),
    ...tokens.filter((token) => token.length >= 7 && !SECTION_HINT.test(token)),
  ];
  const uniqueFocus = [...new Set(focus)];
  if (uniqueFocus.length === 0) return [];

  const seeded: QueryPassage[] = [];
  const covered = new Set(already.map((passage) => `${passage.path}:${passage.text.slice(0, 48)}`));
  const rank = (name: string) =>
    name.startsWith(layout.parsed) ? 0 : name.startsWith(layout.okfRoot) ? 2 : 1;
  const ordered = [...entries].sort((a, b) => rank(a.name) - rank(b.name));

  for (const token of uniqueFocus) {
    if (seeded.length >= 3) break;
    for (const entry of ordered) {
      if (seeded.length >= 3) break;
      const name = entry.name.replace(/\\/g, "/");
      if (queryReadKind(name, layout) !== "text") continue;
      if (entry.uncompressedSize > TEXT_PRIMARY_SCAN_BYTES) continue;
      const markdown = yield { path: entry.name };
      if (!markdown) continue;
      const at = SECTION_HINT.test(token)
        ? tokenMatchLastIndex(markdown, token)
        : tokenMatchIndex(markdown, token);
      if (at < 0) continue;
      const window = sliceAroundOffset(markdown, at, DEEP_PASSAGE_CHARS);
      const key = `${name}:${window.text.slice(0, 48)}`;
      if (covered.has(key)) continue;
      const prior = [...already, ...seeded].find((passage) => passage.path === name);
      if (prior) {
        const priorAt = tokenMatchIndex(prior.text.replace(/^…/, "").slice(0, 80), token);
        if (priorAt >= 0) continue;
        const priorStart = markdown.indexOf(prior.text.replace(/^…/, "").slice(0, 32));
        if (priorStart >= 0 && Math.abs(priorStart - at) < PASSAGE_CHARS) continue;
      }
      covered.add(key);
      seeded.push({ path: name, ...window });
      // One strong hit per focus token is enough for the first turn.
      break;
    }
  }
  return seeded;
}
