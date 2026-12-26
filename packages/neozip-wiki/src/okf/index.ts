/**
 * OKF (Open Knowledge Format) concept cards: rules, rendering, bundle
 * finalisation, and the rules-only adapter. AI enrichment is a plug-in
 * ({@link OkfAdapter}); this module never calls a model.
 */
export type {
  BuildOkfBundleInput,
  BuildOkfDocumentInput,
  OkfBuildResult,
  OkfEnrichment,
  OkfFile,
  OkfPrimaryRef,
  OkfSourceRef,
} from "./types.js";
export {
  OKF_DOCUMENT_NAME,
  OKF_INDEX_NAME,
  OKF_LOG_NAME,
  OKF_TOPICS_DIR,
  OKF_VERSION,
  TOPIC_PAGE_CAP,
  conceptFileNameFor,
  defaultConceptType,
  extractFrontmatterType,
  fallbackEnrichment,
  fallbackTags,
  indexEntryFromConceptMarkdown,
  materializeBody,
  normalizeOkfTags,
  renderConceptBody,
  renderOkfFiles,
  renderOkfIndex,
  stripLeadingFrontmatter,
  type OkfIndexEntry,
} from "./render.js";
export {
  buildTopicFiles,
  conceptFiles,
  danglingSourcePaths,
  finalizeOkfDirectory,
  isReservedOkfHref,
  isTopicHref,
  renderBundleIndex,
  resolveOkfResource,
  syncOkfArchive,
  type OkfArchiveChange,
  type OkfMarkdownFile,
} from "./bundle.js";
export {
  PACKAGE_DIGEST_MAX_CHARS,
  loadOkfConceptEntriesFromDir,
  packageDigestEntriesFromOkfDir,
  packageDigestEntriesFromOkfFiles,
  parseOkfIndexFileEntries,
  synthesizePackageDigestFromEntries,
  synthesizePackageDigestFromOkfDir,
  synthesizePackageDigestFromOkfFiles,
} from "./package-digest.js";
export {
  PACKAGE_DIGEST_INDEX_CHARS,
  balancedPackageDigest,
  clampPackageDigest,
  packageDigestGroupName,
  packageDigestGroups,
  packageDigestIndexText,
  packageDigestOmitsGroups,
  packageDigestPrompt,
  resolvePackageDigest,
  type PackageDigestGenerator,
  type PackageDigestGroup,
  type PackageDigestRetry,
} from "./package-digest-resolve.js";
export {
  FALLBACK_GENERATED_BY,
  buildOkfBundle,
  buildOkfDocument,
  type OkfAdapter,
} from "./build.js";
export {
  buildOkfConcept,
  stubMarkdownForFailedParse,
  type OkfConceptInput,
  type OkfConceptResult,
} from "./concept.js";
export {
  buildDocumentFrontmatter,
  buildZipWikiOkfSources,
  relativeFromOkfRoot,
  relativeParseFromOkf,
  yamlEscape,
} from "./yaml.js";
export {
  isOkfProfile,
  okfProfileInstruction,
  okfProfileType,
  parseOkfProfileFlag,
  resolveOkfProfile,
  sampleFor,
  OKF_PROFILES,
  type OkfProfile,
  type OkfProfileFlag,
} from "./profiles.js";
export {
  parseFrontmatterFields,
  repairOkfFrontmatter,
  renderConceptMarkdown,
  splitFrontmatter,
  validateOkfFrontmatter,
  type OkfFrontmatterFields,
  type OkfGeneratedEvent,
  type OkfSourceEntry,
  type OkfValidationIssue,
  type SplitFrontmatter,
} from "../core/frontmatter.js";
export {
  WIKI_SEARCH_INDEX_VERSION,
  parseWikiSearchIndex,
  scoreWikiSearchDoc,
  tokenizeSearchQuery,
  wikiSearchDocBlob,
  type WikiSearchDoc,
  type WikiSearchIndex,
} from "../query/legacy-index.js";
export {
  applyCodeOwnedProvenance,
  dateHeadingFromIso,
  hashOkfBody,
} from "./provenance.js";
export { OKF_PARSE_SAMPLE_CHARS, okfParseSample } from "./parse-sample.js";
export {
  loadOkfRules,
  loadOkfRulesFromDir,
  okfProfileFlagIds,
  okfRulesDir,
  okfTypeById,
  setOkfRules,
  topicPageCap,
  typeMatchesFile,
  type OkfCatalogRules,
  type OkfFallbackTagRule,
  type OkfRules,
  type OkfTypeRule,
} from "./rules/load.js";
export { composeOkfPrompt } from "./rules/prompt.js";
