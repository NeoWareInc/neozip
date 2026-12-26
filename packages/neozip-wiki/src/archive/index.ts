/**
 * ZipWiki archive and NeoZip bundle layout (Node).
 *
 * Each `.zipwiki` (legacy `.nzip`) is a ZIP per NEOZIP_APPNOTE 0.2:
 * primaries + an AI root (`wiki/`) with `parsed/` and optional `okf/`.
 * Browser-safe constants live in `core/` and are re-exported here.
 */

export {
  BUNDLE_PATHS,
  DOCUMENT_TYPES,
  FORBIDDEN_PACKAGE_PATHS,
  LEGACY_NZIP_EXTENSION,
  NZIP_EXTENSION,
  ZIPWIKI_EXTENSION,
  isDocumentType,
  isForbiddenPackagePath,
  isNzipPath,
  isZipWikiPath,
  parseCategoryOverride,
  stripPackageExtension,
  type BundlePath,
  type DocumentType,
  type ParserEngine,
} from "../core/constants.js";

export { invocationDir, resolveRepoPath, fail } from "./paths.js";

export type {
  AiRootName,
  BundleWriteInput,
  BundleWriteResult,
  CollectionMemberInput,
  CollectionWriteInput,
  CollectionWriteResult,
  EntryClass,
  NeoZipAi,
  NeoZipAiOkf,
  NeoZipAiParser,
  NeoZipParserUse,
  NeoZipAiPrimary,
  NeoZipManifest,
  NeoZipOcrConfidence,
  NeoZipParseComplexity,
  NeoZipParseComplexityPage,
  OkfWriteFile,
  OkfWriteInput,
} from "./nzip.js";
export {
  DEFAULT_AI_ROOT,
  DEFAULT_OKF_DIR,
  DEFAULT_OKF_VERSION,
  DEFAULT_PARSED_DIR,
  PACKAGE_SPEC_VERSION,
  assignContentPaths,
  relativeContentPath,
  buildNeoZipManifest,
  normalizeParserRecords,
  classifyEntry,
  findOrphanParses,
  isOmittableDocumentSource,
  okfPathFor,
  parsedPathFor,
  parsedAssetPath,
  parsedMarkdownFileName,
  serializeNeoZipManifest,
  writeNzipBundle,
  writeNzipCollectionBundle,
  writeZipBuffer,
} from "./nzip.js";
export type {
  BuildNeoZipManifestInput,
  ZipArchiveEntry,
  ZipPrecompressed,
  WriteZipOptions,
} from "./nzip.js";
export {
  ZIP_METHOD_DEFLATE,
  ZIP_METHOD_STORE,
  ZIP_METHOD_ZSTD,
  compressZipPayload,
  resolveCompressionAlg,
  shouldStoreBySuffix,
  type CompressOptions,
  type CompressedPayload,
  type ZipCompressionAlg,
} from "./compress.js";
export { isMetaInfPath } from "neozipkit/node";
/** @deprecated APPNOTE 0.2 uses per-primary `codex/parsed/{P}.md`, not structured.pack. */
export type {
  StructuredPackBuildResult,
  StructuredPackMemberInput,
  StructuredPackSlice,
} from "./structured-pack.js";
/** @deprecated See structured-pack note above. */
export {
  buildStructuredPack,
  readStructuredPackMember,
} from "./structured-pack.js";
/** @deprecated llms.txt is not part of APPNOTE 0.2. */
export type { BuildLlmsTxtInput, LlmsTxtMember } from "./llms-txt.js";
/** @deprecated llms.txt is not part of APPNOTE 0.2. */
export { buildCollectionLlmsTxt } from "./llms-txt.js";
export type { ZipHandle, ZipListEntry } from "./zip-list.js";
export {
  closeZipHandle,
  findZipEntry,
  listZipEntries,
  listZipEntriesFromBuffer,
  formatZipListing,
  formatOriginalsSummary,
  formatCompressionPercent,
  fromDosDateTime,
  openZipHandle,
  zipMethodLabel,
  zipExtractLine,
  readCompressedPayload,
  readCompressedPayloadFromHandle,
  inflateZipPayload,
  readInflatedWithExtraFromHandle,
  readLocalExtraFieldFromBuffer,
  readLocalExtraFieldFromHandle,
  readZipEntry,
  readZipEntryFromHandle,
  readZipEntryPayload,
  readZipEntryPayloadFromHandle,
  resetZipPreadBytes,
  runWithZipHandle,
  useZipHandle,
  zipPreadBytes,
} from "./zip-list.js";
export type { VerifyPayloadResult } from "./integrity.js";
export {
  EF_NZIP_SHA256,
  ZipIntegrityError,
  wrapKitIntegrityError,
  assertPayloadIntegrity,
  manifestSha256ForPath,
  parseSha256FromExtra,
  readLocalExtraField,
  readZipEntryVerified,
  readZipEntryVerifiedFromBuffer,
  readZipEntryVerifiedFromHandle,
  sha256Hex,
  verifyUncompressedPayload,
} from "./integrity.js";
export type {
  ManifestOrigin,
  OriginApiFields,
  OriginLocator,
  OriginRecordMode,
} from "./origin-extra.js";
export {
  EF_NZIP_ORIGIN,
  ORIGIN_EXTRA_VERSION,
  ORIGIN_TAG,
  ORIGIN_URI_MAX_BYTES,
  concatExtraFields,
  makeOriginExtra,
  originCrc32FromApi,
  originCrc32Hex,
  originCrc32Of,
  originLocatorFromOriginal,
  parseOriginRecord,
  splitOriginRecord,
  originLocatorPresent,
  originMtimeIso,
  originSha256Of,
  originToApiFields,
  pickOriginApiFields,
  parseOriginFromExtra,
  unixTimeSeconds,
} from "./origin-extra.js";
export type { OriginRule, ResolveOriginOptions } from "./origin-resolve.js";
export {
  ORIGINS_RULE_FILENAME,
  ORIGINS_TSV_FILENAME,
  cliOriginOverlay,
  isOriginPackInputName,
  loadOriginListFile,
  normalizeOriginUri,
  parseOriginEntriesTsv,
  parseOriginRuleJson,
  readDirOriginRule,
  readOriginSidecar,
  resolveOriginUri,
  tryApplyOriginRule,
} from "./origin-resolve.js";
export { toDosDateTime } from "./nzip.js";
export {
  buildZipWithKit,
  toKitMember,
} from "./neozipkit-writer.js";
export type { LoadedArchiveMembers } from "./rewrite.js";
export {
  PROOF_SIDECAR_NAMES,
  copyZipMember,
  hasProofSidecars,
  isContentPath,
  loadCopyableArchive,
  nextAvailablePrimaryPath,
  logicalPrimaryFromUserKey,
  resolveExistingPrimaryPath,
  sortPackOrder,
  writeArchiveAtomic,
} from "./rewrite.js";
export type { PackageInventory, PrimarySlot } from "./inventory.js";
export {
  basenameOfPrimary,
  loadPackageInventory,
  okfStemOwners,
  primaryPathsOf,
  usedPrimaryPaths,
} from "./inventory.js";
export {
  PACK_NOTICE_FILENAME,
  PACK_NOTICE_MAX_CHARS,
  indexWithNotice,
  normalizeNotice,
  readPackNotice,
} from "./pack-notice.js";
