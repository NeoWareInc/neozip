/**
 * Node access: create, open, search, read, extract, origin, and update
 * `.zipwiki` packages on disk.
 */
export { DEFAULT_MAX_BYTES, clipUtf8, clipBytes, bufferLooksUtf8 } from "./clip.js";
export {
  AccessError,
  DEFAULT_PACKAGE_NAME,
  normalizeEntryName,
  resolvePackagePath,
  rethrowAccess,
} from "./resolve.js";
export { nodeZipSource, runOnPackage, type NodeZipSource } from "./source.js";
export {
  OPEN_SEQUENCE,
  openPackage,
  listPackage,
  readOkfIndex,
  readOkf,
  readParsed,
  readEntry,
  readEntries,
  readManifest,
  formatReadStdout,
  zipwikiReadBegin,
  zipwikiReadEnd,
  type OpenResult,
  type ListResult,
  type ReadResult,
} from "./open.js";
export {
  CATALOG_RESULT_FIELDS,
  CATALOG_ROW_FIELDS,
  buildCatalog,
  buildReadHints,
  formatCatalogText,
  formatSearchText,
  readHintsForSearchHit,
  type CatalogResult,
  type CatalogRow,
  type CatalogReadHints,
  type SearchHitWithHints,
} from "./catalog.js";
export {
  searchPackage,
  type EvidenceGap,
  type EvidencePassage,
  type SearchHit,
  type SearchResult,
  type SearchScope,
} from "./search.js";
export {
  DEEP_PASSAGE_CHARS,
  NO_EXTRACT_REASON,
  PASSAGE_CHARS,
  attachEvidence,
  formatFollowWindow,
  formatPhraseHits,
  followWindow,
  queryArchive,
  queryContext,
  queryReadKind,
  readFollow,
  searchPhrase,
  type FollowWindow,
  type PackageQuery,
  type PhraseHit,
  type QueryArchiveResult,
  type QueryExcerpt,
  type QueryGap,
  type QueryHit,
  type QueryPassage,
  type QueryReadKind,
} from "./evidence.js";
export { setHomeDirProvider, wikiHomeDir, type HomeDirProvider } from "./home.js";
export {
  binaryMime,
  guessMime,
  parseUpdateSpecs,
  readTextInput,
  readTextPrimary,
  updatePackage,
  type TextPrimary,
  type UpdateSpec,
  type UpdateIngestHooks,
  type UpdateParsed,
  type UpdateStageOptions,
  type UpdatePackageInput,
  type UpdatePackageResult,
} from "./update.js";
export {
  createPackage,
  type CreatePackageInput,
  type CreatePackageResult,
} from "./create.js";
export {
  formatVerifyText,
  verifyPackage,
  type VerifyEntryResult,
  type VerifyResult,
} from "./verify.js";
export {
  defaultExtractRoot,
  extractEntries,
  readExtractedFile,
  type ExtractedFile,
  type ExtractResult,
} from "./extract.js";
export {
  DEFAULT_MAX_ORIGIN_BYTES,
  entryHasOrigin,
  extractWithOrigin,
  fetchOrigin,
  lookupOrigin,
  mergeOriginApiFields,
  originFromEntries,
  originLink,
  originSummaryInPackage,
  primaryPathFromParsed,
  type OriginCheck,
  type OriginFetchResult,
  type OriginSummary,
} from "./origin.js";
