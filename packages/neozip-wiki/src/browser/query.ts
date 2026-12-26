/** Search, question context, phrase and follow reads in the browser (shared `query/` steps). */
import { asyncTextReader, runAsync, type QuerySkipped } from "../query/drive.js";
import { contextSteps, type PackageQuery } from "../query/context.js";
import { followSteps, phraseSteps, type PhraseHit } from "../query/phrase.js";
import { searchSteps, type SearchHit, type SearchOptions } from "../query/search.js";
import type { FollowWindow } from "../query/text.js";
import { browserZipSource, type PackageLike } from "./source.js";

function files(pkg: PackageLike) {
  const source = browserZipSource(pkg);
  return { source, entries: source.entries().filter((e) => !e.name.endsWith("/")) };
}

/**
 * Ranked OKF cards (parsed text when nothing matches). Reads are strict:
 * a corrupt entry rejects the promise.
 */
export async function searchPackage(
  pkg: PackageLike,
  query: string,
  opts: SearchOptions = {},
): Promise<SearchHit[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const { source, entries } = files(pkg);
  return runAsync(searchSteps(entries, trimmed, opts), async (req) => {
    if (!entries.some((e) => e.name === req.path)) return null;
    return source.readText(req.path);
  });
}

/**
 * Context for answering one question: hits with cited documents, top bodies,
 * passages, gaps, and deep windows. Corrupt entries land in `skipped`.
 */
export async function queryPackage(pkg: PackageLike, query: string): Promise<PackageQuery> {
  const { source, entries } = files(pkg);
  const skipped: QuerySkipped[] = [];
  return runAsync(contextSteps(entries, query, skipped), asyncTextReader(source, skipped));
}

/** Exact phrase scan of stored text. PDF, Office, and image bytes stay closed. */
export async function searchPackagePhrase(pkg: PackageLike, phrase: string): Promise<PhraseHit[]> {
  const { source, entries } = files(pkg);
  return runAsync(phraseSteps(entries, phrase), asyncTextReader(source));
}

/** Load one model-requested path in windows, or refuse when pack stored no extract. */
export async function readPackageFollow(
  pkg: PackageLike,
  requestPath: string,
  offset = 0,
): Promise<FollowWindow | { error: string }> {
  const { source, entries } = files(pkg);
  const skipped: QuerySkipped[] = [];
  const result = await runAsync(
    followSteps(entries, requestPath, offset),
    asyncTextReader(source, skipped),
  );
  const failed = skipped[0];
  if ("error" in result && failed?.reason.endsWith(" mismatch")) {
    return { error: `${failed.reason}: ${failed.path}` };
  }
  return result;
}
