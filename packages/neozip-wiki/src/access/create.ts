/**
 * Create a `.zipwiki` from input files of any type: text is stored as-is and
 * searched directly, files a `ParserAdapter` accepts are parsed to markdown,
 * and everything else is stored as a plain primary (not indexed). One OKF
 * concept card per indexed document (local rules, or an `OkfAdapter`), topic
 * pages and `index.md`, the package digest, then the NeoZipKit write. Never
 * writes `wiki/search.json`, `wiki/okf/log.md`, or `wiki/okf/topics/pdf.md`.
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { BUNDLE_PATHS, isOmittableDocumentSource } from "../core/constants.js";
import {
  assignContentPaths,
  relativeContentPath,
  writeNzipCollectionBundle,
  type CollectionMemberInput,
  type NeoZipParserUse,
} from "../archive/nzip.js";
import type { ZipCompressionAlg } from "../archive/compress.js";
import type { OriginRecordMode } from "../archive/origin-extra.js";
import {
  cliOriginOverlay,
  isOriginPackInputName,
  loadOriginListFile,
  resolveOriginUri,
} from "../archive/origin-resolve.js";
import { PACK_NOTICE_FILENAME, indexWithNotice, readPackNotice } from "../archive/pack-notice.js";
import { syncOkfArchive } from "../okf/bundle.js";
import { buildOkfConcept } from "../okf/concept.js";
import { packageDigestEntriesFromOkfFiles } from "../okf/package-digest.js";
import { resolvePackageDigest } from "../okf/package-digest-resolve.js";
import { parseOkfProfileFlag, resolveOkfProfile, type OkfProfile } from "../okf/profiles.js";
import { conceptFileNameFor } from "../okf/render.js";
import { classifyDocument } from "../core/classify.js";
import { reportActivity, type WikiPlugins } from "../plugins/index.js";
import { AccessError } from "./resolve.js";
import {
  binaryMime,
  guessMime,
  readTextPrimary,
  type UpdateParsed,
  type UpdateStageOptions,
} from "./update.js";

export type CreatePackageInput = {
  /** Destination `.zipwiki` path. */
  output: string;
  /** Files and directories (walked recursively; dot files are skipped). */
  inputs: string[];
  /**
   * Markdown the caller already has, keyed by absolute input path. These
   * files are not parsed again. Ignored for text files, which never have a
   * parse.
   */
  parsed?: Record<string, string | UpdateParsed>;
  plugins?: WikiPlugins;
  title?: string;
  /** Skip OKF entirely (parsed markdown and the manifest only). */
  noOkf?: boolean;
  /** Use local rules even when an `OkfAdapter` is configured. */
  noAiOkf?: boolean;
  /** `auto`, `book`, `legislation`, `invoice`, or `earnings`. */
  okfProfile?: string;
  /** Store only the extract for PDF, Office and image inputs that parsed. Default true. */
  omitOriginalDocuments?: boolean;
  /** Store every file under its basename instead of its path below the input folder. */
  junkPaths?: boolean;
  compression?: ZipCompressionAlg;
  level?: number;
  deflate?: boolean;
  legacy?: boolean;
  storeSuffixes?: string[];
  /** Write Extra Field 0x014E (SHA-256) on each member. */
  sha256Extra?: boolean;
  /** Record SHA-256 of originals in Extra Field 0x014F (instead of CRC-32). */
  originSha256?: boolean;
  originRecord?: OriginRecordMode;
  originPattern?: string;
  originUrlTemplate?: string;
  originFile?: boolean;
  /** Origins list file (`.json` rule or `.tsv`). */
  origins?: string;
  parsedMtimeFromOriginal?: boolean;
  /** Keep the staged `META-INF/` + `wiki/` tree here. */
  wikiDir?: string;
  /** Progress lines on stderr. Default: quiet. */
  log?: (line: string) => void;
};

export type CreatePackageResult = {
  package: string;
  size: number;
  /** Primary paths in the package (stored or omitted). */
  documents: string[];
  /** Primaries whose bytes are stored in the archive. */
  stored: string[];
  okf: { ai: number; rules: number; skipped: number };
  digest?: string;
  notice?: string;
  warnings: string[];
  wikiDir?: string;
};

function walkInputs(paths: string[]): { files: string[]; roots: string[] } {
  const files: string[] = [];
  const roots: string[] = [];
  const visit = (abs: string) => {
    const st = statSync(abs);
    if (st.isDirectory()) {
      for (const name of readdirSync(abs).sort()) {
        if (name.startsWith(".")) continue;
        visit(join(abs, name));
      }
      return;
    }
    if (!st.isFile()) return;
    const name = basename(abs);
    if (name === PACK_NOTICE_FILENAME || isOriginPackInputName(name)) return;
    files.push(abs);
  };
  for (const raw of paths) {
    const abs = resolve(raw);
    if (!existsSync(abs)) throw new AccessError(`Input not found: ${abs}`, "not_found");
    const isDir = statSync(abs).isDirectory();
    roots.push(isDir ? abs : dirname(abs));
    visit(abs);
  }
  return { files: [...new Set(files)], roots: [...new Set(roots)] };
}

type Ingested = {
  abs: string;
  path: string;
  mimeType: string;
  /** Extract written to `wiki/parsed/{P}.md`. */
  parsed?: UpdateParsed;
  /** Text primary: the stored file is its own searchable text. */
  text?: string;
  /** The parser accepted this file but produced nothing. */
  failure?: string;
};

type IngestResult = Omit<Ingested, "abs" | "path">;

/**
 * Text inputs are stored as-is and never parsed. Other inputs go to the
 * parser plug-in when it accepts them; the rest are plain primaries.
 */
async function ingestOne(
  abs: string,
  supplied: string | UpdateParsed | undefined,
  plugins: WikiPlugins,
  opts: UpdateStageOptions,
): Promise<IngestResult> {
  const textPrimary = readTextPrimary(abs);
  if (textPrimary) return { mimeType: textPrimary.mimeType, text: textPrimary.text };
  if (supplied !== undefined) {
    return {
      mimeType: guessMime(abs),
      parsed: typeof supplied === "string" ? { markdown: supplied, parseEngine: "supplied" } : supplied,
    };
  }
  const mimeType = binaryMime(abs);
  const parser = plugins.parser;
  if (!parser || (parser.accepts && !parser.accepts(abs))) return { mimeType };
  try {
    const parsed = await parser.parse(abs, opts);
    if (!parsed.markdown) return { mimeType, failure: `${parser.name} returned no text` };
    return { mimeType, parsed: { ...parsed, parseEngine: parsed.parseEngine ?? parser.name } };
  } catch (err) {
    return { mimeType, failure: err instanceof Error ? err.message : String(err) };
  }
}

/** Assemble and write a `.zipwiki` package. */
export async function createPackage(input: CreatePackageInput): Promise<CreatePackageResult> {
  const plugins = input.plugins ?? {};
  const log = input.log ?? (() => undefined);
  const output = resolve(input.output);
  const { files, roots } = walkInputs(input.inputs);
  if (files.length === 0) {
    throw new AccessError("No input documents (pass files or a folder)", "invalid_args");
  }
  const omitOriginalDocuments = input.omitOriginalDocuments ?? true;
  const profileFlag = parseOkfProfileFlag(input.okfProfile);
  const opts: UpdateStageOptions = {
    noAiOkf: input.noAiOkf,
    noOkf: input.noOkf,
    quiet: true,
    okfProfile: profileFlag,
    originRecord: input.originRecord,
    sha256Extra: input.sha256Extra,
    originSha256: input.originSha256,
  };
  const warnings: string[] = [];

  const names = files.map((abs) => (input.junkPaths ? basename(abs) : relativeContentPath(abs, roots)));
  const paths = assignContentPaths(names);
  const supplied = new Map<string, string | UpdateParsed>();
  for (const [key, value] of Object.entries(input.parsed ?? {})) supplied.set(resolve(key), value);

  const ingested: Ingested[] = [];
  for (const [i, abs] of files.entries()) {
    const path = paths[i]!;
    log(`read ${path}`);
    const result = await ingestOne(abs, supplied.get(abs), plugins, opts);
    if (result.failure) warnings.push(`${path}: stored without extract (${result.failure})`);
    ingested.push({ abs, path, ...result });
  }

  let originEntries: Record<string, string> | undefined;
  let originPattern = input.originPattern;
  let originUrlTemplate = input.originUrlTemplate;
  let originFile = input.originFile;
  if (input.origins?.trim()) {
    const fromList = loadOriginListFile(resolve(input.origins.trim()));
    originEntries = fromList.entries;
    if (!originPattern && fromList.pattern) originPattern = fromList.pattern;
    if (!originUrlTemplate && fromList.urlTemplate) originUrlTemplate = fromList.urlTemplate;
    if (originFile !== true && fromList.file === true) originFile = true;
  }
  const overlay = cliOriginOverlay({ originPattern, originUrlTemplate, originFile, originEntries });

  const originUris = new Map<string, string>();
  for (const item of ingested) {
    const uri = resolveOriginUri(item.abs, { inputRoots: roots, cliOverlay: overlay });
    if (uri) originUris.set(item.path, uri);
  }

  const okfRoot = BUNDLE_PATHS.okfRoot;
  const okfCount = { ai: 0, rules: 0, skipped: 0 };
  const concepts: Array<{ name: string; data: string }> = [];
  const profiles = new Map<string, OkfProfile>();
  const useAi = Boolean(plugins.okf) && input.noAiOkf !== true;
  if (input.noOkf !== true) {
    const stems = new Map<string, string>();
    for (const item of ingested) {
      if (!item.parsed && item.text === undefined) continue;
      const name = conceptFileNameFor(item.path);
      const owner = stems.get(name);
      if (owner) {
        warnings.push(`Skipped OKF ${okfRoot}${name} (stem already used by ${owner})`);
        okfCount.skipped += 1;
        continue;
      }
      stems.set(name, item.path);
      const profile = resolveOkfProfile({ explicit: profileFlag, fileName: item.path });
      profiles.set(item.path, profile);
      log(`okf ${item.path}`);
      try {
        const okf = await buildOkfConcept(
          {
            abs: item.abs,
            originalName: item.path,
            parsedMarkdown: item.parsed?.markdown ?? item.text ?? "",
            parseAvailable: true,
            parseStored: Boolean(item.parsed),
            useAi,
            omitOriginalDocuments,
            originUri: originUris.get(item.path),
            includeSha256: input.originSha256 === true || input.sha256Extra === true,
            okfProfile: profile,
          },
          plugins.okf,
        );
        if (okf.mode === "ai") okfCount.ai += 1;
        else okfCount.rules += 1;
        if (okf.aiError) warnings.push(`${item.path}: AI OKF failed, used rules (${okf.aiError})`);
        concepts.push({ name: `${okfRoot}${okf.name}`, data: okf.markdown });
      } catch (err) {
        okfCount.skipped += 1;
        warnings.push(`OKF skipped for ${item.path}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  const omitted = ingested.filter(
    (item) => omitOriginalDocuments && item.parsed && isOmittableDocumentSource(item.path),
  );
  const entryNames = new Set<string>([
    ...ingested.filter((item) => !omitted.includes(item)).map((item) => item.path),
    ...ingested.filter((item) => item.parsed).map((item) => `${BUNDLE_PATHS.parsed}${item.path}.md`),
    ...concepts.map((c) => c.name),
  ]);
  const okfFiles: Array<{ name: string; data: string }> = [];
  if (concepts.length > 0) {
    const synced = syncOkfArchive({
      okfRoot,
      files: concepts,
      entryNames,
      allowedMissing: omitted.map((item) => item.path),
    });
    if (synced.dangling.length > 0) {
      throw new AccessError(`OKF cites a missing member: ${synced.dangling.join("; ")}`, "invalid_package");
    }
    for (const file of [...concepts, ...synced.put]) {
      okfFiles.push({ name: file.name.slice(okfRoot.length), data: file.data });
    }
  }

  const notice = readPackNotice(roots);
  const indexFile = okfFiles.find((file) => file.name === "index.md");
  if (notice && indexFile) indexFile.data = indexWithNotice(indexFile.data, notice);

  const digest =
    okfFiles.length > 0
      ? await (plugins.digest ?? resolvePackageDigest)({
          entries: packageDigestEntriesFromOkfFiles(okfFiles),
          ...(indexFile ? { indexMarkdown: indexFile.data } : {}),
          useAi,
        })
      : undefined;

  const parserUse = (engine: string | undefined): NeoZipParserUse =>
    plugins.parser?.parserUse ? plugins.parser.parserUse(engine, opts) : { engine: engine ?? "text" };

  const members: CollectionMemberInput[] = ingested.map((item) => {
    const originUri = originUris.get(item.path);
    const profile = profiles.get(item.path);
    const documentType =
      item.parsed?.documentType ??
      classifyDocument({ fileName: item.path, text: item.parsed?.markdown ?? item.text ?? "" })
        .documentType;
    return {
      originalPath: item.abs,
      originalName: item.path,
      mimeType: item.mimeType,
      documentType,
      ...(profile ? { okfProfile: profile } : {}),
      ...(item.parsed ? { structuredMarkdown: item.parsed.markdown } : {}),
      ...(item.parsed?.assets?.length ? { assets: item.parsed.assets } : {}),
      ...(originUri ? { originUri } : {}),
      ...(item.parsed ? { parser: parserUse(item.parsed.parseEngine) } : {}),
    };
  });

  log(`write ${output}`);
  const written = writeNzipCollectionBundle({
    outputPath: output,
    ...(input.title ? { title: input.title } : {}),
    ...(notice ? { notice } : {}),
    ...(digest ? { digest } : {}),
    members,
    omitOriginalDocuments,
    ...(okfFiles.length > 0 ? { okf: { files: okfFiles } } : {}),
    compression: input.legacy || input.deflate ? "deflate" : input.compression,
    level: input.level,
    deflate: input.deflate,
    legacy: input.legacy,
    storeSuffixes: input.storeSuffixes,
    originRecord: input.originRecord,
    parsedMtimeFromOriginal: input.parsedMtimeFromOriginal === true,
    sha256Extra: input.sha256Extra === true,
    originSha256: input.originSha256 === true,
    ...(input.wikiDir ? { wikiDir: resolve(input.wikiDir), keepWikiDir: true } : {}),
  });

  const result: CreatePackageResult = {
    package: written.bundlePath,
    size: written.size,
    documents: ingested.map((item) => item.path).sort(),
    stored: written.memberPaths,
    okf: okfCount,
    ...(digest ? { digest } : {}),
    ...(notice ? { notice } : {}),
    warnings,
    ...(written.wikiDir ? { wikiDir: written.wikiDir } : {}),
  };
  reportActivity({
    action: "create",
    package: result.package,
    documents: result.documents.length,
    okf: okfCount,
    warnings: warnings.length,
  });
  return result;
}
