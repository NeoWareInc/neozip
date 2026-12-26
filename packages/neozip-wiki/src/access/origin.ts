/**
 * Extra Field 0x014F original locators: look up URI/CRC, fetch bytes, verify.
 */

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  listZipEntries,
  loadPackageInventory,
  originCrc32FromApi,
  originCrc32Hex,
  originCrc32Of,
  originMtimeIso,
  pickOriginApiFields,
  useZipHandle,
  type ManifestOrigin,
  type OriginApiFields,
  type PackageInventory,
} from "../archive/index.js";
import { extractEntries, defaultExtractRoot } from "./extract.js";
import {
  AccessError,
  normalizeEntryName,
  resolvePackagePath,
} from "./resolve.js";
import {
  originFromEntries,
  primaryPathFromParsed,
  type OriginSummary,
} from "../query/origin.js";

/** Cap on downloaded original bytes (not the parse markdown). */
export const DEFAULT_MAX_ORIGIN_BYTES = 64 * 1024 * 1024;

export {
  originFromEntries,
  originLink,
  primaryPathFromParsed,
  type OriginSummary,
} from "../query/origin.js";
export { entryHasOrigin } from "../core/entry.js";

export type OriginCheck = {
  expected?: string | number;
  actual: string | number;
  matched?: boolean;
};

export type OriginFetchResult = OriginSummary & {
  package: string;
  originUri: string;
  bytes: number;
  crc32: OriginCheck;
  sha256?: OriginCheck;
  size?: OriginCheck;
  /** Set when the original was written to disk. */
  path?: string;
  /** True when every tag that was present (CRC / size / SHA-256) matched. */
  verified: boolean;
};

/** Manifest URI, size, and date win. Extra Field 0x014F fills CRC and SHA-256. */
export function mergeOriginApiFields(
  extra: OriginApiFields,
  manifest?: ManifestOrigin | null,
): OriginApiFields {
  if (!manifest) return extra;
  return {
    ...extra,
    ...(manifest.uri ? { originUri: manifest.uri } : {}),
    ...(manifest.size !== undefined ? { originSize: manifest.size } : {}),
    ...(manifest.mtime !== undefined
      ? {
          originMtime: manifest.mtime,
          originMtimeUtc: originMtimeIso(manifest.mtime),
        }
      : {}),
  };
}

function primaryForSelector(
  inventory: PackageInventory,
  selector: string,
): string | null {
  const n = normalizeEntryName(selector);
  if (inventory.primaries.has(n)) return n;
  const fromParsed = primaryPathFromParsed(n, inventory.aiRoot, inventory.parsedDir);
  if (fromParsed && inventory.primaries.has(fromParsed)) return fromParsed;
  const stem = n.replace(/\.md$/i, "").split("/").pop() ?? n;
  for (const key of inventory.primaries.keys()) {
    if (key === stem || key.endsWith(`/${stem}`)) return key;
  }
  return null;
}

function manifestOriginPresent(origin?: ManifestOrigin): boolean {
  if (!origin) return false;
  return (
    Boolean(origin.uri) ||
    origin.size !== undefined ||
    origin.mtime !== undefined
  );
}

/** Manifest origin first, then Extra Field 0x014F for older packages. */
export function originSummaryInPackage(
  zipPath: string,
  selector: string,
): OriginSummary | null {
  const inventory = loadPackageInventory(zipPath);
  const extra = originFromEntries(
    listZipEntries(zipPath),
    selector,
    inventory.aiRoot,
    inventory.parsedDir,
  );
  const primaryPath =
    extra?.primaryPath ?? primaryForSelector(inventory, selector);
  if (!primaryPath) return extra;
  const slot = inventory.primaries.get(primaryPath);
  const manifestOrigin = slot?.manifest?.origin;
  if (!extra && !manifestOriginPresent(manifestOrigin)) return null;
  const parsedPath = extra?.parsedPath ?? slot?.parsedPath ?? undefined;
  return {
    ...(parsedPath ? { parsedPath } : {}),
    primaryPath,
    ...mergeOriginApiFields(
      extra ? pickOriginApiFields(extra) : {},
      manifestOrigin,
    ),
  };
}

export function lookupOrigin(args: {
  package?: string;
  path?: string;
  name?: string;
}): OriginSummary {
  const zipPath = resolvePackagePath(args.package);
  const selector = (args.path ?? args.name ?? "").trim();
  if (!selector) {
    throw new AccessError(
      "Provide `path` (parsed entry or primary) or `name`.",
    );
  }
  return useZipHandle(zipPath, () => {
    const found = originSummaryInPackage(zipPath, selector);
    if (!found) {
      throw new AccessError(
        `No origin on the manifest or Extra Field 0x014F for: ${selector}`,
        "not_found",
      );
    }
    return found;
  });
}

function assertAllowedOriginUrl(url: URL): void {
  if (
    url.protocol !== "https:" &&
    url.protocol !== "http:" &&
    url.protocol !== "file:"
  ) {
    throw new AccessError(
      `Unsupported origin URI scheme: ${url.protocol.replace(":", "")}`,
      "invalid_args",
    );
  }
}

async function readHttpOrigin(url: URL, maxBytes: number): Promise<Buffer> {
  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    throw new AccessError(
      `Origin HTTP ${res.status} for ${url.href}`,
      "io_error",
    );
  }
  const final = new URL(res.url);
  if (final.protocol !== "http:" && final.protocol !== "https:") {
    throw new AccessError(
      `Origin redirect to unsupported scheme ${final.protocol.replace(":", "")}`,
      "invalid_args",
    );
  }
  const declared = res.headers.get("content-length");
  if (declared && Number(declared) > maxBytes) {
    throw new AccessError(
      `Origin exceeds maxBytes (${declared} > ${maxBytes})`,
      "invalid_args",
    );
  }
  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) {
      throw new AccessError(
        `Origin exceeds maxBytes (${buf.length} > ${maxBytes})`,
        "invalid_args",
      );
    }
    return buf;
  }
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const chunk of res.body) {
    const buf = Buffer.from(chunk);
    n += buf.length;
    if (n > maxBytes) {
      throw new AccessError(
        `Origin exceeds maxBytes (${n} > ${maxBytes})`,
        "invalid_args",
      );
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function readFileOrigin(url: URL, maxBytes: number): Buffer {
  let filePath: string;
  try {
    filePath = fileURLToPath(url);
  } catch {
    throw new AccessError(`Invalid file: origin URI: ${url.href}`, "invalid_args");
  }
  if (!existsSync(filePath)) {
    throw new AccessError(`Origin file not found: ${filePath}`, "not_found");
  }
  const st = statSync(filePath);
  if (!st.isFile()) {
    throw new AccessError(`Origin is not a file: ${filePath}`, "invalid_args");
  }
  if (st.size > maxBytes) {
    throw new AccessError(
      `Origin exceeds maxBytes (${st.size} > ${maxBytes})`,
      "invalid_args",
    );
  }
  return readFileSync(filePath);
}

function writeOriginFile(
  destFile: string,
  destRoot: string,
  data: Buffer,
  overwrite: boolean,
): string {
  const abs = isAbsolute(destFile) ? destFile : resolve(process.cwd(), destFile);
  const root = isAbsolute(destRoot) ? destRoot : resolve(process.cwd(), destRoot);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const rel = relative(root, abs);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new AccessError(
      `Refusing to write origin outside dest: ${abs}`,
      "invalid_args",
    );
  }
  mkdirSync(dirname(abs), { recursive: true });
  if (existsSync(abs) && overwrite !== true) {
    throw new AccessError(
      `Refusing to overwrite ${abs} (pass --overwrite)`,
      "invalid_args",
    );
  }
  writeFileSync(abs, data);
  return abs;
}

/**
 * Fetch the original at Extra Field 0x014F `originUri` and check CRC-32
 * (and size / SHA-256 when those tags were written).
 *
 * Does not return payload bytes. Writes to disk only when `dest` is set
 * (or `write` is true). Refuses to write on a failed check. When the package
 * recorded no CRC-32, SHA-256 or size there is nothing to check: the bytes are
 * written as asked and the result says `verified: false` (APPNOTE §7.1.1.2).
 */
export async function fetchOrigin(args: {
  package?: string;
  path?: string;
  name?: string;
  /** Destination file or directory. Directory → originals/<primary>. */
  dest?: string;
  write?: boolean;
  overwrite?: boolean;
  maxBytes?: number;
}): Promise<OriginFetchResult> {
  const zipPath = resolvePackagePath(args.package);
  const loc = lookupOrigin({ package: zipPath, path: args.path, name: args.name });
  if (!loc.originUri) {
    throw new AccessError(
      `${loc.primaryPath} has no originUri (cannot fetch)`,
      "not_found",
    );
  }
  let url: URL;
  try {
    url = new URL(loc.originUri);
  } catch {
    throw new AccessError(`Invalid originUri: ${loc.originUri}`, "invalid_args");
  }
  assertAllowedOriginUrl(url);

  const maxBytes = args.maxBytes ?? DEFAULT_MAX_ORIGIN_BYTES;
  if (loc.originSize !== undefined && loc.originSize > maxBytes) {
    throw new AccessError(
      `Origin size tag ${loc.originSize} exceeds maxBytes ${maxBytes}`,
      "invalid_args",
    );
  }

  const data =
    url.protocol === "file:"
      ? readFileOrigin(url, maxBytes)
      : await readHttpOrigin(url, maxBytes);

  const actualCrc = originCrc32Of(data);
  const expectedCrc =
    loc.originCrc32 !== undefined
      ? (() => {
          try {
            return originCrc32FromApi(loc.originCrc32);
          } catch {
            throw new AccessError(
              `Invalid originCrc32: ${loc.originCrc32}`,
              "invalid_args",
            );
          }
        })()
      : undefined;
  const crc32: OriginCheck = {
    actual: originCrc32Hex(actualCrc),
    ...(expectedCrc !== undefined
      ? {
          expected: originCrc32Hex(expectedCrc),
          matched: expectedCrc === actualCrc,
        }
      : {}),
  };

  const actualSha = createHash("sha256").update(data).digest("hex");
  const sha256: OriginCheck | undefined =
    loc.originSha256 !== undefined
      ? {
          expected: loc.originSha256,
          actual: actualSha,
          matched: loc.originSha256.toLowerCase() === actualSha,
        }
      : undefined;

  const size: OriginCheck | undefined =
    loc.originSize !== undefined
      ? {
          expected: loc.originSize,
          actual: data.length,
          matched: loc.originSize === data.length,
        }
      : undefined;

  const checks = [crc32.matched, sha256?.matched, size?.matched].filter(
    (v): v is boolean => v !== undefined,
  );
  const verified = checks.length === 0 ? false : checks.every(Boolean);

  if (checks.length > 0 && !verified) {
    const bits: string[] = [];
    if (crc32.matched === false) {
      bits.push(`crc32 expected ${crc32.expected} got ${crc32.actual}`);
    }
    if (sha256?.matched === false) {
      bits.push(`sha256 mismatch`);
    }
    if (size?.matched === false) {
      bits.push(`size expected ${size.expected} got ${size.actual}`);
    }
    throw new AccessError(
      `Origin integrity failed for ${loc.primaryPath}: ${bits.join("; ")}`,
      "integrity_failed",
    );
  }

  const wantWrite = args.write === true || Boolean(args.dest?.trim());
  let outPath: string | undefined;
  if (wantWrite) {
    const extractRoot = defaultExtractRoot(zipPath);
    const destArg = args.dest?.trim();
    let destFile: string;
    let destRoot: string;
    if (!destArg) {
      destRoot = join(extractRoot, "originals");
      destFile = join(destRoot, loc.primaryPath);
    } else {
      const abs = isAbsolute(destArg) ? destArg : resolve(process.cwd(), destArg);
      const looksDir =
        destArg.endsWith("/") ||
        destArg.endsWith("\\") ||
        (existsSync(abs) && statSync(abs).isDirectory());
      if (looksDir) {
        destRoot = abs;
        destFile = join(abs, loc.primaryPath);
      } else {
        destRoot = dirname(abs);
        destFile = abs;
      }
    }
    outPath = writeOriginFile(
      destFile,
      destRoot,
      data,
      args.overwrite === true,
    );
  }

  return {
    package: zipPath,
    ...loc,
    originUri: loc.originUri,
    bytes: data.length,
    crc32,
    ...(sha256 ? { sha256 } : {}),
    ...(size ? { size } : {}),
    ...(outPath ? { path: outPath } : {}),
    verified,
  };
}

export async function extractWithOrigin(args: {
  package?: string;
  paths?: string[];
  dest?: string;
  overwrite?: boolean;
  fetchOrigin?: boolean;
  maxBytes?: number;
}): Promise<{
  package: string;
  dest: string;
  extracted: ReturnType<typeof extractEntries>["extracted"];
  origins: OriginFetchResult[];
}> {
  const zipPath = resolvePackagePath(args.package);
  const extracted = extractEntries({
    package: zipPath,
    paths: args.paths,
    dest: args.dest,
    overwrite: args.overwrite,
  });
  const origins: OriginFetchResult[] = [];
  if (args.fetchOrigin === true) {
    const originRoot = join(extracted.dest, "originals");
    for (const f of extracted.extracted) {
      const loc = originSummaryInPackage(zipPath, f.entry);
      if (!loc?.originUri) continue;
      origins.push(
        await fetchOrigin({
          package: zipPath,
          path: f.entry,
          dest: join(originRoot, loc.primaryPath),
          overwrite: args.overwrite,
          maxBytes: args.maxBytes,
        }),
      );
    }
  }
  return {
    package: extracted.package,
    dest: extracted.dest,
    extracted: extracted.extracted,
    origins,
  };
}
