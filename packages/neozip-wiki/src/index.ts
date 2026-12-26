/**
 * neozip-wiki — create, open, search, read, extract, and verify `.zipwiki`
 * knowledge packages (ZIP + `META-INF/manifest.json` + `wiki/parsed/` +
 * optional `wiki/okf/`). Node entry point; portals use `neozip-wiki/browser`.
 */
export { VERSION } from "./version.js";
export * from "./access/index.js";
export {
  BUNDLE_PATHS,
  FORBIDDEN_PACKAGE_PATHS,
  LEGACY_NZIP_EXTENSION,
  NZIP_EXTENSION,
  ZIPWIKI_EXTENSION,
  isForbiddenPackagePath,
  isNzipPath,
  isOmittableDocumentSource,
  isTextDocumentSource,
  isTextPrimary,
  isZipWikiPath,
  stripPackageExtension,
  type WikiEntry,
  type ZipSource,
  type ZipSourceSync,
} from "./core/index.js";
export {
  ingestHooksFromPlugins,
  reportActivity,
  setActivityReporter,
  type ActivityReporter,
  type DigestAdapter,
  type OkfAdapter,
  type ParserAdapter,
  type WikiActivityEvent,
  type WikiPlugins,
} from "./plugins/index.js";
export {
  LITEPARSE_ENGINE,
  LITEPARSE_PACKAGE,
  liteParseAdapter,
  liteParseAvailable,
} from "./plugins/liteparse.js";
export * as core from "./core/index.js";
export * as query from "./query/index.js";
export * as archive from "./archive/index.js";
export * as okf from "./okf/index.js";
