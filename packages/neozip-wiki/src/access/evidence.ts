/**
 * Local follow-up after an OKF hit: cited parsed passages, stored text
 * primaries, and an explicit gap when pack never stored an extract.
 * The algorithms live in `query/`; this module binds them to a package file.
 */
import type { QuerySkipped } from "../query/drive.js";
import { contextSteps, type PackageQuery } from "../query/context.js";
import { evidenceSteps } from "../query/evidence.js";
import { followSteps, phraseSteps, type PhraseHit } from "../query/phrase.js";
import type { FollowWindow } from "../query/text.js";
import { readEntries } from "./open.js";
import { resolvePackagePath } from "./resolve.js";
import { searchPackage, type SearchHit, type SearchResult, type SearchScope } from "./search.js";
import { runOnPackage } from "./source.js";

export {
  DEEP_PASSAGE_CHARS,
  PASSAGE_CHARS,
  bestPassageOffset,
  findPhraseOffset,
  followWindow,
  formatFollowWindow,
  passageAround,
  sliceAroundOffset,
  tokenMatchIndex,
  tokenMatchLastIndex,
  type FollowWindow,
} from "../query/text.js";
export { NO_EXTRACT_REASON, queryReadKind, type QueryReadKind } from "../query/read-kind.js";
export { formatPhraseHits, type PhraseHit } from "../query/phrase.js";
export type { PackageQuery, QueryExcerpt, QueryGap, QueryHit, QueryPassage } from "../query/context.js";

/**
 * For the top OKF cards, follow at most two citations each and at most three
 * passages in total. A citation with no token hit stays a citation. A file
 * that was never extracted becomes a gap.
 */
export function attachEvidence(packagePath: string, hits: SearchHit[], query: string): SearchHit[] {
  return runOnPackage(packagePath, (entries) => evidenceSteps(entries, hits, query)).hits;
}

/**
 * Exact phrase scan of concept cards, parsed markdown, and stored text
 * primaries. Unparsed PDF, Office, and image bytes are not opened.
 */
export function searchPhrase(packagePath: string, phrase: string): PhraseHit[] {
  return runOnPackage(packagePath, (entries) => phraseSteps(entries, phrase));
}

/** Load one model-requested path, or refuse when pack stored no extract. */
export function readFollow(
  packagePath: string,
  requestPath: string,
  offset = 0,
): FollowWindow | { error: string } {
  return runOnPackage(packagePath, (entries) => followSteps(entries, requestPath, offset));
}

/**
 * Model-ready context for one question: ranked hits with cited documents, top
 * bodies, passages, gaps, and deep windows. Same result as the browser entry.
 */
export function queryContext(args: { package?: string; query: string }): PackageQuery & {
  package: string;
} {
  const path = resolvePackagePath(args.package);
  const skipped: QuerySkipped[] = [];
  const result = runOnPackage(path, (entries) => contextSteps(entries, args.query, skipped), skipped);
  return { package: path, ...result };
}

export type QueryArchiveResult = SearchResult & {
  hits: SearchHit[];
  topK: Array<{
    path: string;
    encoding?: string;
    truncated?: boolean;
    text?: string;
    data?: string;
  }>;
};

/** Search, then attach local passages and gaps and read the top hit bodies. */
export function queryArchive(args: {
  package?: string;
  query: string;
  in?: SearchScope;
  limit?: number;
  snippetChars?: number;
  readTopK?: number;
  maxBytes?: number;
}): QueryArchiveResult {
  const search = searchPackage({
    package: args.package,
    query: args.query,
    in: args.in,
    limit: args.limit,
    snippetChars: args.snippetChars,
  });
  const hits = attachEvidence(search.package, search.hits, search.query);
  const k = Math.min(Math.max(args.readTopK ?? 3, 0), hits.length);
  const paths = hits.slice(0, k).map((hit) => hit.path);
  const topK =
    paths.length > 0
      ? readEntries({
          package: args.package ?? search.package,
          paths,
          maxBytes: args.maxBytes,
        }).map((row) => ({
          path: row.path ?? "",
          encoding: row.encoding ?? "utf8",
          truncated: row.truncated,
          text: row.text,
          data: row.data,
        }))
      : [];
  return { ...search, hits, topK };
}
