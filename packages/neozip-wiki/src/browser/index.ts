/**
 * neozip-wiki/browser — open, search, read, and test `.zipwiki` packages in
 * a web page. Same ranking and passages as the Node CLI and MCP (shared
 * `query/` steps). No `node:*` imports.
 */
export {
  applyManifestOrigin,
  openPackage,
  type OpenedPackage,
  type PackageInput,
  type PackageOrigin,
  type PackagePrimary,
} from "./open.js";
export {
  browserZipSource,
  listEntries,
  readEntryBytes,
  readEntryText,
  toBrowserEntry,
  type BrowserEntry,
  type BrowserZipSource,
  type PackageLike,
} from "./source.js";
export { queryPackage, readPackageFollow, searchPackage, searchPackagePhrase } from "./query.js";
export {
  integritySummary,
  payloadCrcMatches,
  testArchiveIntegrity,
  type IntegrityLine,
} from "./integrity.js";
export {
  BUNDLE_PATHS,
  FORBIDDEN_PACKAGE_PATHS,
  LEGACY_NZIP_EXTENSION,
  NZIP_EXTENSION,
  ZIPWIKI_EXTENSION,
  isForbiddenPackagePath,
  isNzipPath,
  isZipWikiPath,
  stripPackageExtension,
  zipMethodDisplayName,
  zipMethodDisplayName as zipMethodLabel,
} from "../core/constants.js";
export { layoutFromManifest, type PackageLayout } from "../core/layout.js";
export {
  dosDateTimeToUnixSeconds,
  type OriginApiFields,
  type WikiEntry,
  type ZipSource,
} from "../core/entry.js";
export {
  parseFrontmatterFields,
  splitFrontmatter,
  type OkfFrontmatterFields,
} from "../core/frontmatter.js";
export {
  NO_EXTRACT_REASON,
  QUERY_BODY_CHARS,
  followWindow,
  formatFollowWindow,
  formatPhraseHits,
  originFromEntries,
  originLink,
  queryReadKind,
  type EvidenceGap,
  type EvidencePassage,
  type FollowWindow,
  type PackageQuery,
  type PhraseHit,
  type QueryExcerpt,
  type QueryGap,
  type QueryHit,
  type QueryPassage,
  type QueryReadKind,
  type QuerySkipped,
  type SearchHit,
  type SearchOptions,
  type SearchScope,
} from "../query/index.js";
