/**
 * Package query algorithms shared by Node and the browser. Every step reads
 * through a driver ({@link runSync} / {@link runAsync}), so ranking, passages,
 * and gaps match on both sides. No `node:*` imports.
 */
export {
  asyncTextReader,
  readTextVia,
  runAsync,
  runSync,
  syncTextReader,
  type AsyncTextReader,
  type QuerySkipped,
  type ReadRequest,
  type ReadStep,
  type SyncTextReader,
} from "./drive.js";
export {
  DEEP_PASSAGE_CHARS,
  FOLLOW_CHARS,
  PASSAGE_CHARS,
  PHRASE_HITS,
  SECTION_HINT,
  bestPassageOffset,
  findPhraseOffset,
  followWindow,
  formatFollowWindow,
  passageAround,
  phraseWindow,
  scoreField,
  sliceAroundOffset,
  snippetAround,
  tokenMatchIndex,
  tokenMatchLastIndex,
  tokenizeSearchQuery,
  type FollowWindow,
} from "./text.js";
export { layoutSteps } from "./layout.js";
export {
  NO_EXTRACT_REASON,
  TEXT_PRIMARY_SCAN_BYTES,
  isTextPrimaryEntry,
  queryReadKind,
  type QueryReadKind,
} from "./read-kind.js";
export {
  buildReadHints,
  okfStemFromPath,
  parsedNameFromPath,
  readHintsForSearchHit,
  type CatalogReadHints,
} from "./hints.js";
export {
  normalizeEntryName,
  originFromEntries,
  originLink,
  pickOriginApiFields,
  primaryPathFromParsed,
  type OriginSummary,
} from "./origin.js";
export {
  citedParsedDocuments,
  documentTextEntries,
  formatSearchText,
  searchSteps,
  type EvidenceGap,
  type EvidencePassage,
  type SearchHit,
  type SearchHitKind,
  type SearchOptions,
  type SearchResult,
  type SearchScope,
} from "./search.js";
export { evidenceSteps, gapFor, type EvidenceResult } from "./evidence.js";
export { followSteps, formatPhraseHits, phraseSteps, type PhraseHit } from "./phrase.js";
export {
  QUERY_BODY_CHARS,
  contextSteps,
  type PackageQuery,
  type QueryExcerpt,
  type QueryGap,
  type QueryHit,
  type QueryPassage,
} from "./context.js";
export {
  WIKI_SEARCH_INDEX_VERSION,
  parseWikiSearchIndex,
  scoreWikiSearchDoc,
  wikiSearchDocBlob,
  type WikiSearchDoc,
  type WikiSearchIndex,
} from "./legacy-index.js";
