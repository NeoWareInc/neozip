/**
 * Knowledge-coherent add / update / delete for an existing `.zipwiki`.
 * Full ZIP rewrite; unchanged members keep compressed bytes.
 *
 * Text inputs (a known text name and UTF-8 bytes) are stored as-is and never
 * parsed.
 * Other inputs go to `UpdateIngestHooks.parse`; without it, or when it fails,
 * they are stored without an extract. OKF, parser recording, and the package
 * digest also come from the hooks, with local rules as the default.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { extname, dirname, join, resolve, basename } from "node:path";
import {
  BUNDLE_PATHS,
  classifyEntry,
  findOrphanParses,
  isOmittableDocumentSource,
  parsedAssetPath,
  parsedPathFor,
  serializeNeoZipManifest,
  writeZipBuffer,
  type CompressOptions,
  type NeoZipAiPrimary,
  type NeoZipManifest,
  type NeoZipParserUse,
  type OriginRecordMode,
  type ZipArchiveEntry,
} from "../archive/index.js";
import {
  loadCopyableArchive,
  nextAvailablePrimaryPath,
  resolveExistingPrimaryPath,
  sortPackOrder,
  writeArchiveAtomic,
} from "../archive/rewrite.js";
import {
  loadPackageInventory,
  okfStemOwners,
  type PackageInventory,
} from "../archive/inventory.js";
import {
  buildNeoZipManifest,
  originLocatorFromOriginal,
  originLocatorPresent,
  splitOriginRecord,
  cliOriginOverlay,
  indexWithNotice,
  isOriginPackInputName,
  loadOriginListFile,
  resolveOriginUri,
} from "../archive/index.js";
import { conceptFileNameFor, type OkfIndexEntry } from "../okf/render.js";
import {
  parseFrontmatterFields,
  renderConceptMarkdown,
  splitFrontmatter,
} from "../okf/frontmatter.js";
import { syncOkfArchive } from "../okf/bundle.js";
import { packageDigestEntriesFromOkfFiles } from "../okf/package-digest.js";
import { resolvePackageDigest } from "../okf/package-digest-resolve.js";
import {
  buildOkfConcept,
  type OkfConceptInput,
  type OkfConceptResult,
} from "../okf/concept.js";
import type { DocumentType } from "../archive/index.js";
import {
  parseOkfProfileFlag,
  resolveOkfProfile,
  type OkfProfile,
  type OkfProfileFlag,
} from "../okf/profiles.js";
import { reportActivity } from "../plugins/index.js";
import { classifyDocument } from "../core/classify.js";
import { isConceptPath, isManifestPath, layoutFromManifest } from "../core/layout.js";
import { isTextMimeType, isTextPrimary } from "../core/text-source.js";
import { AccessError } from "./resolve.js";

export type UpdateSpec = {
  entry: string;
  file: string;
};

/** Per-file options passed to ingest hooks. */
export type UpdateStageOptions = {
  noAiOkf?: boolean;
  noOkf?: boolean;
  noOcr?: boolean;
  parser?: string;
  parserMode?: string;
  llamaTier?: string;
  quiet: boolean;
  imageMode?: string;
  extractImages?: boolean;
  originPattern?: string;
  originUrlTemplate?: string;
  originFile?: boolean;
  origins?: string;
  originRecord?: OriginRecordMode;
  sha256Extra?: boolean;
  originSha256?: boolean;
  okfProfile?: OkfProfileFlag;
};

export type UpdateParsed = {
  markdown: string;
  documentType?: string;
  /** Engine recorded in the manifest parser field. */
  parseEngine?: string;
  /** Figure bytes written under `{parsed}.assets/`. */
  assets?: Array<{ name: string; data: Buffer }>;
};

export type UpdateIngestHooks = {
  /**
   * Parse one non-text input file to markdown. Resolve `null` when no parser
   * handles this file type: it is then stored as a plain primary (no extract,
   * no OKF card, not searchable). Default: none.
   */
  parse?: (abs: string, opts: UpdateStageOptions) => Promise<UpdateParsed | null>;
  /** Build one OKF concept card. Default: local rules. */
  okf?: (input: OkfConceptInput) => Promise<OkfConceptResult>;
  /** Parser use recorded in the manifest. Default: `{ engine }`. */
  parserUse?: (engine: string | undefined, opts: UpdateStageOptions) => NeoZipParserUse;
  /** Package `ai.digest`. Default: local rules digest. */
  digest?: (input: {
    entries: OkfIndexEntry[];
    indexMarkdown?: string;
    useAi: boolean;
  }) => Promise<string | undefined>;
  /** Resolve a user-supplied path (origins list). Default: relative to cwd. */
  resolvePath?: (path: string) => string;
};

const TEXT_INPUT = /\.(md|markdown|txt|text)$/i;

/**
 * @deprecated Text inputs are no longer parsed: create and update store them
 * as text primaries (see {@link readTextPrimary}).
 */
export async function readTextInput(abs: string): Promise<UpdateParsed> {
  if (!TEXT_INPUT.test(abs)) {
    throw new AccessError(
      `No parser configured for ${basename(abs)} (only .md and .txt are read without one)`,
      "invalid_args",
    );
  }
  return { markdown: readFileSync(abs, "utf8"), parseEngine: "text" };
}

export type UpdatePackageInput = {
  package: string;
  output?: string;
  add?: string[];
  del?: string[];
  update?: UpdateSpec[];
  noAiOkf?: boolean;
  /** `auto`, `book`, `legislation`, `invoice`, or `earnings`. Omitted keeps a stored profile. */
  okfProfile?: string;
  noOkf?: boolean;
  omitOriginalDocuments?: boolean;
  parser?: string;
  parserMode?: string;
  llamaTier?: string;
  compression?: CompressOptions["compression"];
  level?: number;
  deflate?: boolean;
  legacy?: boolean;
  storeSuffixes?: string[];
  originPattern?: string;
  originUrlTemplate?: string;
  originFile?: boolean;
  /** Origins list path; excluded from ingest and applied as Extra Field 0x014F overlay. */
  origins?: string;
  originRecord?: OriginRecordMode;
  /** Write Extra Field 0x014E on newly compressed members. */
  sha256Extra?: boolean;
  /** Include SHA-256 of original bytes in Extra Field 0x014F (instead of CRC-32). */
  originSha256?: boolean;
  quiet?: boolean;
  /** Progress line sink. Default: `[zipwiki] update …` on stderr. */
  log?: (line: string) => void;
  /** zipwiki config path (read by the zipwiki wrapper). */
  config?: string;
  noOcr?: boolean;
  imageMode?: string;
  extractImages?: boolean;
  /** Persist wiki/ + META-INF/manifest.json here after rewrite. */
  stageDir?: string;
  hooks?: UpdateIngestHooks;
};

export type UpdatePackageResult = {
  package: string;
  added: string[];
  updated: string[];
  removed: string[];
  warnings: string[];
  stageDir?: string;
  /** Set when TOKEN / TIMESTAMP / TS-SUBMIT sidecars were dropped (re-stamp required). */
  notice?: string;
  /** Proof sidecar entry names removed by this rewrite. */
  droppedSidecars?: string[];
};

function logUpdate(
  quiet: boolean,
  log: ((line: string) => void) | undefined,
  message: string,
): void {
  if (quiet) return;
  if (log) log(`update ${message}`);
  else console.error(`[zipwiki] update ${message}`);
}

function writeStageDir(
  stageDir: string,
  entries: ZipArchiveEntry[],
  aiRoot: string,
): void {
  mkdirSync(stageDir, { recursive: true });
  const prefix = `${aiRoot.replace(/\/+$/, "")}/`;
  for (const e of entries) {
    const name = e.name.replace(/\\/g, "/");
    if (!isManifestPath(name) && !name.startsWith(prefix)) continue;
    const dest = join(stageDir, name);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, e.data);
  }
}

export function guessMime(path: string): string {
  const ext = extname(path).toLowerCase();
  const map: Record<string, string> = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".markdown": "text/markdown",
    ".csv": "text/csv",
    ".tsv": "text/tab-separated-values",
    ".html": "text/html",
    ".htm": "text/html",
    ".json": "application/json",
    ".xml": "application/xml",
    ".yaml": "application/yaml",
    ".yml": "application/yaml",
    ".svg": "image/svg+xml",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".bmp": "image/bmp",
    ".tif": "image/tiff",
    ".tiff": "image/tiff",
    ".heic": "image/heic",
    ".doc": "application/msword",
    ".xls": "application/vnd.ms-excel",
    ".ppt": "application/vnd.ms-powerpoint",
    ".docx":
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pptx":
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".odt": "application/vnd.oasis.opendocument.text",
    ".ods": "application/vnd.oasis.opendocument.spreadsheet",
    ".odp": "application/vnd.oasis.opendocument.presentation",
    ".rtf": "application/rtf",
    ".epub": "application/epub+zip",
    ".zip": "application/zip",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
  };
  return map[ext] ?? "application/octet-stream";
}

/** A text primary: stored as-is, searched directly, never parsed. */
export type TextPrimary = { text: string; mimeType: string };

/**
 * Read `abs` as a text primary, or return null when its bytes are binary.
 * The recorded MIME type is always textual so readers can find text files
 * whose names do not say so.
 */
export function readTextPrimary(abs: string, data: Buffer = readFileSync(abs)): TextPrimary | null {
  if (!isTextPrimary(abs, data)) return null;
  const guessed = guessMime(abs);
  return { text: data.toString("utf8"), mimeType: isTextMimeType(guessed) ? guessed : "text/plain" };
}

/** MIME type for a primary that is not text. */
export function binaryMime(abs: string): string {
  const guessed = guessMime(abs);
  return isTextMimeType(guessed) ? "application/octet-stream" : guessed;
}

function parseUpdateSpec(spec: string): UpdateSpec {
  const trimmed = spec.trim();
  const eq = trimmed.indexOf("=");
  if (eq === -1) {
    if (!trimmed) {
      throw new AccessError(
        `Invalid --update spec "${spec}" (expected FILE or ZIPPATH=FILE)`,
        "invalid_args",
      );
    }
    return {
      entry: basename(trimmed.replace(/\\/g, "/")),
      file: trimmed,
    };
  }
  if (eq === 0 || eq === trimmed.length - 1) {
    throw new AccessError(
      `Invalid --update spec "${spec}" (expected FILE or ZIPPATH=FILE)`,
      "invalid_args",
    );
  }
  return { entry: trimmed.slice(0, eq), file: trimmed.slice(eq + 1) };
}

export function parseUpdateSpecs(specs: string[] | undefined): UpdateSpec[] {
  return (specs ?? []).map(parseUpdateSpec);
}

function citesPrimary(
  resource: string,
  primaryPath: string,
  parsedPath: string,
): boolean {
  const r = resource.replace(/\\/g, "/");
  const p = primaryPath.replace(/\\/g, "/");
  const parsed = parsedPath.replace(/\\/g, "/");
  if (r === p || r === parsed) return true;
  if (r.endsWith(`/${p}`) || r.endsWith(`/${parsed}`)) return true;
  if (r.includes("parsed/") && r.endsWith(`/${p}.md`)) return true;
  return false;
}

function dropSourcesForPrimary(
  markdown: string,
  primaryPath: string,
  parsedPath: string,
): string {
  const split = splitFrontmatter(markdown);
  if (!split.frontmatter) return markdown;
  const fields = parseFrontmatterFields(split.frontmatter);
  if (!fields.sources?.length) return markdown;
  const next = fields.sources.filter(
    (s) => !citesPrimary(s.resource ?? "", primaryPath, parsedPath),
  );
  if (next.length === fields.sources.length) return markdown;
  return renderConceptMarkdown({ ...fields, sources: next }, split.body);
}

function removeMemberGraph(
  map: Map<string, ZipArchiveEntry>,
  slotPath: string,
  inventory: PackageInventory,
  warnings: string[],
): void {
  const slot = inventory.primaries.get(slotPath);
  const parsedPath = parsedPathFor(
    slotPath,
    inventory.aiRoot,
    inventory.parsedDir,
  );
  map.delete(slotPath);
  map.delete(parsedPath);
  const assetPrefix = `${inventory.aiRoot}/${inventory.parsedDir}/${slotPath}.assets/`;
  for (const name of [...map.keys()]) {
    if (name.startsWith(assetPrefix)) map.delete(name);
  }
  const okfPath =
    slot?.okfPath ?? `${inventory.okfRoot}${conceptFileNameFor(slotPath)}`;
  const owners = (slot ? okfStemOwners(inventory, okfPath) : [slotPath]).filter(
    (p) => p !== slotPath,
  );
  if (owners.length === 0) {
    map.delete(okfPath);
  } else {
    warnings.push(`Kept ${okfPath} (also used by ${owners.join(", ")})`);
  }
  for (const [name, entry] of map) {
    if (!name.startsWith(inventory.okfRoot) || !name.endsWith(".md")) continue;
    if (name.endsWith("index.md")) continue;
    const prev = entry.data.toString("utf8");
    const next = dropSourcesForPrimary(prev, slotPath, parsedPath);
    if (next !== prev) {
      map.set(name, { name, data: Buffer.from(next, "utf8") });
    }
  }
  inventory.primaries.delete(slotPath);
}

function profileForUpdate(
  flag: OkfProfileFlag | undefined,
  stored: string | undefined,
  fileName: string,
): OkfProfile {
  if (flag && flag !== "auto") {
    return resolveOkfProfile({ explicit: flag, fileName });
  }
  if (flag === "auto") return resolveOkfProfile({ fileName });
  if (stored) return resolveOkfProfile({ explicit: stored, fileName });
  return resolveOkfProfile({ fileName });
}

async function ingestFile(input: {
  abs: string;
  zipPath: string;
  inventory: PackageInventory;
  omitOriginal: boolean;
  noOkf: boolean;
  noAiOkf: boolean;
  opts: UpdateStageOptions;
  /** Profile already stored on this primary, captured before the graph is removed. */
  storedOkfProfile?: string;
  originOverlay: ReturnType<typeof cliOriginOverlay>;
  originSha256?: boolean;
  warnings: string[];
  hooks: UpdateIngestHooks;
}): Promise<{
  zipPath: string;
  entries: ZipArchiveEntry[];
  primary: NeoZipAiPrimary;
  okfMode: "ai" | "fallback" | "skipped";
}> {
  const { abs, zipPath, inventory, omitOriginal, noOkf, noAiOkf, opts, hooks } =
    input;
  const okfProfile = profileForUpdate(opts.okfProfile, input.storedOkfProfile, zipPath);
  const data = readFileSync(abs);
  const mtime = statSync(abs).mtime;
  const textPrimary = readTextPrimary(abs, data);
  let parsed: UpdateParsed | null = null;
  if (!textPrimary && hooks.parse) {
    let failure: string | undefined;
    try {
      parsed = await hooks.parse(abs, opts);
      if (parsed && !parsed.markdown) failure = "parser returned no text";
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
    }
    if (failure) input.warnings.push(`${zipPath}: stored without extract (${failure})`);
  }
  const markdown = parsed?.markdown ? parsed.markdown : undefined;
  const indexed = Boolean(markdown) || textPrimary !== null;
  const documentType =
    (parsed?.documentType as DocumentType | undefined) ??
    classifyDocument({ fileName: zipPath, text: markdown ?? textPrimary?.text ?? "" })
      .documentType;
  const parseEngine = parsed?.parseEngine;
  const assets = markdown ? (parsed?.assets ?? []) : [];
  const originUri = resolveOriginUri(abs, {
    inputRoots: [resolve(abs, "..")],
    cliOverlay: input.originOverlay,
  });
  const origin = originLocatorFromOriginal({
    data,
    mtime,
    uri: originUri ?? undefined,
    includeSha256: input.originSha256 === true,
  });
  const omit =
    omitOriginal &&
    isOmittableDocumentSource(zipPath) &&
    Boolean(markdown);
  const entries: ZipArchiveEntry[] = [];
  const primaryEntry: ZipArchiveEntry | undefined = omit
    ? undefined
    : { name: zipPath, data, mtime };
  if (primaryEntry) entries.push(primaryEntry);
  const parseEntry: ZipArchiveEntry | undefined = markdown
    ? {
        name: parsedPathFor(zipPath, inventory.aiRoot, inventory.parsedDir),
        data: Buffer.from(markdown, "utf8"),
      }
    : undefined;
  const split = splitOriginRecord({
    locator: origin,
    record: opts.originRecord,
    sourceIncluded: !omit,
    originSha256: input.originSha256 === true,
  });
  if (split.extra && originLocatorPresent(split.extra)) {
    const carrier = parseEntry ?? primaryEntry;
    if (carrier) carrier.origin = split.extra;
  }
  if (parseEntry) entries.push(parseEntry);
  for (const asset of assets) {
    entries.push({
      name: parsedAssetPath(
        zipPath,
        asset.name,
        inventory.aiRoot,
        inventory.parsedDir,
      ),
      data: asset.data,
    });
  }

  const okfPath = `${inventory.okfRoot}${conceptFileNameFor(zipPath)}`;
  let okfMode: "ai" | "fallback" | "skipped" = "skipped";
  const stemOwners = [...inventory.primaries.values()]
    .filter((s) => s.okfPath === okfPath)
    .map((s) => s.path);
  if (!noOkf && indexed && stemOwners.length > 0) {
    input.warnings.push(
      `Skipped OKF ${okfPath} (stem already used by ${stemOwners.join(", ")})`,
    );
  } else if (!noOkf && indexed) {
    try {
      const okf = await (hooks.okf ?? ((i: OkfConceptInput) => buildOkfConcept(i)))({
        abs,
        originalName: zipPath,
        parsedMarkdown: markdown ?? textPrimary?.text ?? "",
        parseAvailable: true,
        parseStored: Boolean(markdown),
        useAi: noAiOkf !== true,
        omitOriginalDocuments: omit,
        ...(originUri ? { originUri } : {}),
        parsedDir: inventory.parsedDir,
        includeSha256:
          input.originSha256 === true || opts.sha256Extra === true,
        okfProfile,
      });
      okfMode = okf.mode;
      entries.push({
        name: okfPath,
        data: Buffer.from(okf.markdown, "utf8"),
      });
    } catch (err) {
      input.warnings.push(
        `OKF skipped for ${zipPath}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  const recorded: NeoZipParserUse = hooks.parserUse
    ? hooks.parserUse(parseEngine, opts)
    : { engine: parseEngine ?? opts.parser ?? "text" };
  const packageParser = inventory.manifest?.ai?.parser;
  const sameParser =
    packageParser?.engine === recorded.engine &&
    packageParser?.tier === recorded.tier &&
    packageParser?.credential === recorded.credential;
  const notableProfile =
    okfProfile && okfProfile !== "generic" ? okfProfile : undefined;
  const primary: NeoZipAiPrimary = {
    path: zipPath,
    mimeType: textPrimary?.mimeType ?? binaryMime(abs),
    documentType,
    ...(notableProfile ? { okfProfile: notableProfile } : {}),
    ...(markdown && !sameParser ? { parser: recorded } : {}),
    ...(split.manifest ? { origin: split.manifest } : {}),
    hasParsed: Boolean(markdown),
    ...(omit ? { sourceIncluded: false } : {}),
  };
  return { zipPath, entries, primary, okfMode };
}

function measuredOriginalBytes(
  primaries: NeoZipAiPrimary[],
  map: Map<string, ZipArchiveEntry>,
  inventory: PackageInventory,
): number | undefined {
  let sum = 0;
  let measured = false;
  for (const primary of primaries) {
    if (primary.origin?.size !== undefined) {
      sum += primary.origin.size;
      measured = true;
      continue;
    }
    if (primary.sourceIncluded !== false) {
      const entry = map.get(primary.path);
      if (entry) {
        sum += entry.data.length;
        measured = true;
      }
      continue;
    }
    const parsed = map.get(
      parsedPathFor(primary.path, inventory.aiRoot, inventory.parsedDir),
    );
    if (parsed?.origin?.size !== undefined) {
      sum += parsed.origin.size;
      measured = true;
    }
  }
  return measured ? sum : undefined;
}

async function patchManifest(
  inventory: PackageInventory,
  map: Map<string, ZipArchiveEntry>,
  primaries: NeoZipAiPrimary[],
  noAiOkf: boolean,
  hooks: UpdateIngestHooks,
  dropProofProfiles = false,
): Promise<void> {
  // The rewrite uses the canonical spelling whatever the input used (§1.3).
  const existingName = [...map.keys()].find(isManifestPath);
  const existing = existingName ? map.get(existingName) : undefined;
  if (existingName) map.delete(existingName);
  let man: NeoZipManifest;
  if (existing) {
    man = JSON.parse(existing.data.toString("utf8")) as NeoZipManifest;
  } else if (inventory.manifest) {
    man = inventory.manifest;
  } else {
    throw new AccessError(
      "Archive has no META-INF/manifest.json",
      "invalid_package",
    );
  }
  if (dropProofProfiles && Array.isArray(man.profiles)) {
    const profiles = man.profiles.filter((p) => p !== "tokenized" && p !== "timestamped");
    if (profiles.length > 0) man.profiles = profiles;
    else delete man.profiles;
  }
  const assetEntryCount = [...map.keys()].filter((n) =>
    n.includes(".assets/"),
  ).length;
  const previous = man.ai ?? { root: inventory.aiRoot };
  const layout = layoutFromManifest(man);
  const okfNames = [...map.keys()].filter((n) => isConceptPath(n, layout));
  const hasIndex = map.has(`${inventory.okfRoot}index.md`);
  let okf = previous.okf;
  if (okfNames.length > 0 || hasIndex) {
    okf = {
      ...(typeof okf === "object" && okf ? okf : {}),
      present: true,
      root: inventory.okfRoot,
      index: `${inventory.okfRoot}index.md`,
    };
  } else if (okf && typeof okf === "object") {
    okf = { ...okf, present: false };
  }
  const originalBytes = measuredOriginalBytes(primaries, map, inventory);
  const okfRoot = inventory.okfRoot.replace(/\\/g, "/").replace(/\/?$/, "/");
  const okfMarkdown = [...map.values()]
    .filter(
      (e) =>
        e.name.replace(/\\/g, "/").startsWith(okfRoot) &&
        e.name.endsWith(".md"),
    )
    .map((e) => ({
      name: e.name.replace(/\\/g, "/").slice(okfRoot.length),
      data: e.data.toString("utf8"),
    }));
  const indexMarkdown = okfMarkdown.find(
    (file) => file.name === "index.md" || file.name.endsWith("/index.md"),
  )?.data;
  const packageDigest =
    okfNames.length > 0 || hasIndex
      ? await (hooks.digest ?? resolvePackageDigest)({
          entries: packageDigestEntriesFromOkfFiles(okfMarkdown),
          ...(indexMarkdown ? { indexMarkdown } : {}),
          useAi: !noAiOkf,
        })
      : undefined;
  const built = buildNeoZipManifest({
    createdAt: man.createdAt,
    profiles: man.profiles,
    aiRoot: inventory.aiRoot,
    parsedDir: inventory.parsedDir,
    ...(packageDigest ? { digest: packageDigest } : {}),
    primaries,
    ...(okf?.present ? { okf } : {}),
    parser: previous.parser,
    assetEntryCount,
    ...(originalBytes !== undefined ? { originalBytes } : {}),
  });
  man.ai = {
    ...previous,
    ...built.ai,
    ...(okf && !okf.present ? { okf } : {}),
  };
  if (!packageDigest && man.ai && "digest" in man.ai) {
    delete (man.ai as { digest?: string }).digest;
  }
  map.set(BUNDLE_PATHS.manifest, {
    name: BUNDLE_PATHS.manifest,
    data: Buffer.from(serializeNeoZipManifest(man), "utf8"),
  });
}

function usedPathsFrom(
  map: Map<string, ZipArchiveEntry>,
  inventory: PackageInventory,
): Set<string> {
  const used = new Set(inventory.primaries.keys());
  for (const name of map.keys()) {
    if (classifyEntry(name, inventory.aiRoot) === "primary") used.add(name);
  }
  return used;
}

function rememberPrimary(
  inventory: PackageInventory,
  p: string,
  primary: NeoZipAiPrimary,
): void {
  inventory.primaries.set(p, {
    path: p,
    hasPrimaryEntry: primary.sourceIncluded !== false,
    parsedPath: primary.hasParsed
      ? parsedPathFor(p, inventory.aiRoot, inventory.parsedDir)
      : null,
    assetPrefix: `${inventory.aiRoot}/${inventory.parsedDir}/${p}.assets/`,
    okfPath: `${inventory.okfRoot}${conceptFileNameFor(p)}`,
    sourceIncluded: primary.sourceIncluded !== false,
    hasParsed: primary.hasParsed,
    manifest: primary,
  });
}

export async function updatePackage(
  input: UpdatePackageInput,
): Promise<UpdatePackageResult> {
  const hooks = input.hooks ?? {};
  const resolvePath = hooks.resolvePath ?? ((p: string) => resolve(p));
  const originsAbs = input.origins?.trim()
    ? resolve(resolvePath(input.origins.trim()))
    : undefined;
  const isBlockedOriginDoc = (abs: string) =>
    isOriginPackInputName(basename(abs)) ||
    (originsAbs !== undefined && resolve(abs) === originsAbs);

  const add = (input.add ?? [])
    .map((f) => resolve(f))
    .filter((f) => !isBlockedOriginDoc(f));
  const delKeys = input.del ?? [];
  const updateSpecs = (input.update ?? [])
    .map((r) => ({
      entry: r.entry,
      file: resolve(r.file),
    }))
    .filter((r) => !isBlockedOriginDoc(r.file));
  if (add.length === 0 && delKeys.length === 0 && updateSpecs.length === 0) {
    throw new AccessError(
      "update requires --add, --del, and/or --update",
      "invalid_args",
    );
  }
  for (const f of [...add, ...updateSpecs.map((r) => r.file)]) {
    if (!existsSync(f)) {
      throw new AccessError(`File not found: ${f}`, "not_found");
    }
  }

  const zipPath = resolve(input.package);
  if (!existsSync(zipPath)) {
    throw new AccessError(`Package not found: ${zipPath}`, "not_found");
  }

  const inventory = loadPackageInventory(zipPath);
  const loaded = loadCopyableArchive(zipPath);
  const map = new Map<string, ZipArchiveEntry>();
  for (const e of loaded.entries) map.set(e.name, e);

  const omitOriginal = input.omitOriginalDocuments ?? true;
  const opts: UpdateStageOptions = {
    noAiOkf: input.noAiOkf,
    noOkf: input.noOkf,
    noOcr: input.noOcr,
    parser: input.parser,
    parserMode: input.parserMode,
    llamaTier: input.llamaTier,
    quiet: input.quiet === true,
    imageMode: input.imageMode,
    extractImages: input.extractImages === true,
    originPattern: input.originPattern,
    originUrlTemplate: input.originUrlTemplate,
    originFile: input.originFile,
    origins: input.origins,
    originRecord: input.originRecord,
    sha256Extra: input.sha256Extra,
    originSha256: input.originSha256,
    okfProfile: parseOkfProfileFlag(input.okfProfile),
  };
  let originEntries: Record<string, string> | undefined;
  let originPattern = input.originPattern;
  let originUrlTemplate = input.originUrlTemplate;
  let originFile = input.originFile;
  if (input.origins?.trim()) {
    const fromList = loadOriginListFile(resolve(resolvePath(input.origins.trim())));
    originEntries = fromList.entries;
    if (!originPattern && fromList.pattern) originPattern = fromList.pattern;
    if (!originUrlTemplate && fromList.urlTemplate) {
      originUrlTemplate = fromList.urlTemplate;
    }
    if (originFile !== true && fromList.file === true) originFile = true;
  }
  const originOverlay = cliOriginOverlay({
    originPattern,
    originUrlTemplate,
    originFile,
    originEntries,
  });

  const quiet = input.quiet === true;
  const warnings: string[] = [];
  const removed: string[] = [];
  const updated: string[] = [];
  const added: string[] = [];
  const pathsNow = () => [...inventory.primaries.keys()];

  logUpdate(quiet, input.log, `open ${zipPath}`);
  if (loaded.notice) warnings.push(loaded.notice);

  for (const key of delKeys) {
    const p = resolveExistingPrimaryPath(key, pathsNow());
    logUpdate(quiet, input.log, `del ${p}`);
    removeMemberGraph(map, p, inventory, warnings);
    removed.push(p);
  }

  for (const spec of updateSpecs) {
    const p = resolveExistingPrimaryPath(spec.entry, pathsNow());
    const storedOkfProfile = inventory.primaries.get(p)?.manifest?.okfProfile;
    logUpdate(quiet, input.log, `update ${p} ← ${spec.file}`);
    removeMemberGraph(map, p, inventory, warnings);
    const ingested = await ingestFile({
      storedOkfProfile,
      abs: spec.file,
      zipPath: p,
      inventory,
      omitOriginal,
      noOkf: input.noOkf === true,
      noAiOkf: input.noAiOkf === true,
      opts,
      originOverlay,
      originSha256: input.originSha256 === true,
      warnings,
      hooks,
    });
    for (const e of ingested.entries) map.set(e.name, e);
    rememberPrimary(inventory, p, ingested.primary);
    updated.push(p);
    logUpdate(quiet, input.log, `updated ${p}`);
  }

  for (const file of add) {
    const used = usedPathsFrom(map, inventory);
    const p = nextAvailablePrimaryPath(file, used);
    logUpdate(quiet, input.log, `add ${file} → ${p}`);
    const ingested = await ingestFile({
      abs: file,
      zipPath: p,
      inventory,
      omitOriginal,
      noOkf: input.noOkf === true,
      noAiOkf: input.noAiOkf === true,
      opts,
      originOverlay,
      originSha256: input.originSha256 === true,
      warnings,
      hooks,
    });
    for (const e of ingested.entries) map.set(e.name, e);
    rememberPrimary(inventory, p, ingested.primary);
    added.push(p);
    logUpdate(quiet, input.log, `added ${p}`);
  }

  logUpdate(quiet, input.log, "rebuild OKF index + manifest");

  const synced = syncOkfArchive({
    okfRoot: inventory.okfRoot,
    files: [...map.values()]
      .filter((e) => e.name.startsWith(inventory.okfRoot) && e.name.endsWith(".md"))
      .map((e) => ({ name: e.name, data: e.data.toString("utf8") })),
    entryNames: map.keys(),
    allowedMissing: [...inventory.primaries.values()]
      .filter((slot) => !slot.sourceIncluded)
      .map((slot) => slot.path),
  });
  if (synced.dangling.length > 0) {
    throw new AccessError(
      `OKF still cites a missing member: ${synced.dangling.join("; ")}`,
      "invalid_package",
    );
  }
  for (const name of synced.delete) map.delete(name);
  const notice = inventory.manifest?.ai?.notice;
  const indexName = `${inventory.okfRoot}index.md`;
  for (const file of synced.put) {
    // The rebuilt index keeps the package notice that `create` placed in it.
    const data = notice && file.name === indexName ? indexWithNotice(file.data, notice) : file.data;
    map.set(file.name, { name: file.name, data: Buffer.from(data, "utf8") });
  }

  const primaries: NeoZipAiPrimary[] = [...inventory.primaries.values()].map(
    (s) =>
      s.manifest ?? {
        path: s.path,
        hasParsed: s.hasParsed,
        ...(s.sourceIncluded ? {} : { sourceIncluded: false }),
      },
  );
  primaries.sort((a, b) => a.path.localeCompare(b.path));
  await patchManifest(
    inventory,
    map,
    primaries,
    input.noAiOkf === true,
    hooks,
    loaded.droppedSidecars.length > 0,
  );

  const entries = sortPackOrder([...map.values()], inventory.aiRoot);
  const allowedMissing = new Set(
    primaries.filter((p) => p.sourceIncluded === false).map((p) => p.path),
  );
  const orphans = findOrphanParses(
    entries.map((e) => e.name),
    inventory.aiRoot,
    inventory.parsedDir,
    allowedMissing,
  );
  if (orphans.length > 0) {
    throw new AccessError(
      `orphan parse entries: ${orphans.join(", ")}`,
      "invalid_package",
    );
  }

  const dest = input.output?.trim() || zipPath;
  logUpdate(quiet, input.log, `rewrite ${entries.length} members`);
  const zipBuf = writeZipBuffer(entries, {
    compression: input.compression,
    level: input.level,
    deflate: input.deflate,
    legacy: input.legacy,
    storeSuffixes: input.storeSuffixes,
    sha256Extra: input.sha256Extra === true,
  });
  writeArchiveAtomic(dest, zipBuf);

  let stageDir: string | undefined;
  if (input.stageDir?.trim()) {
    stageDir = resolve(input.stageDir.trim());
    writeStageDir(stageDir, entries, inventory.aiRoot);
    logUpdate(quiet, input.log, `stage ${stageDir}`);
  }
  logUpdate(quiet, input.log, `wrote ${dest}`);

  reportActivity({
    action: "update",
    package: dest,
    documents: inventory.primaries.size,
    warnings: warnings.length,
  });
  return {
    package: dest,
    added,
    updated,
    removed,
    warnings,
    ...(stageDir ? { stageDir } : {}),
    ...(loaded.notice
      ? { notice: loaded.notice, droppedSidecars: loaded.droppedSidecars }
      : {}),
  };
}
