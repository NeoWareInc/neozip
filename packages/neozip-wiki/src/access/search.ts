import { searchSteps, type SearchHit, type SearchResult, type SearchScope } from "../query/search.js";
import { resolvePackagePath } from "./resolve.js";
import { runOnPackage } from "./source.js";

export type {
  EvidenceGap,
  EvidencePassage,
  SearchHit,
  SearchResult,
  SearchScope,
} from "../query/search.js";

/**
 * Ranked discovery over OKF concept cards (preferred) and optional parsed markdown.
 * Never returns full file bodies — only snippets.
 */
export function searchPackage(args: {
  package?: string;
  query: string;
  in?: SearchScope;
  limit?: number;
  snippetChars?: number;
  /** Add `documents` (cited document text present in the package) to each hit. */
  withDocuments?: boolean;
}): SearchResult {
  const path = resolvePackagePath(args.package);
  const query = args.query?.trim();
  if (!query) {
    return { package: path, query: "", hits: [] };
  }
  const hits: SearchHit[] = runOnPackage(path, (entries) =>
    searchSteps(entries, query, {
      in: args.in,
      limit: args.limit,
      snippetChars: args.snippetChars,
      withDocuments: args.withDocuments,
    }),
  );
  return { package: path, query, hits };
}
