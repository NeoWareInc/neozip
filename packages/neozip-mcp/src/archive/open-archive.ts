import { ZipkitNode } from "../neozipkit-node.js";
import { applyArchivePassword } from "./encryption.js";
import { applyRecipientDecryptIfNeeded } from "./recipient-decrypt.js";
import {
  archiveHasZstdEntries,
  assertNativeZstdAvailable,
} from "./native-zstd.js";
import { registerPruneContext } from "../prune/detect.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";

export interface OpenArchiveOptions {
  password?: string;
  /** Load recipient-encrypted archives without decrypt (metadata-only tools). */
  allowRecipientMetadataOnly?: boolean;
}

export interface OpenArchiveResult {
  archivePath: string;
  zip: any;
  entries: any[];
  recipientDecrypted: boolean;
}

/** Close the ZipkitNode read handle (avoids Node DEP0137 FileHandle GC warnings). */
export async function closeArchive(zip: any): Promise<void> {
  try {
    if (zip && typeof zip.closeFile === "function") {
      await zip.closeFile();
    }
  } catch {
    // ignore close errors
  }
}

export async function openArchive(
  input: string,
  sandbox: PathSandbox,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig,
  options?: OpenArchiveOptions
): Promise<OpenArchiveResult> {
  const archivePath = await sandbox.validatePath(input);
  await resourceLimiter.checkFileSize(archivePath);

  // Always file-based load (chunked streaming; no in-memory archive mode).
  const zip = new ZipkitNode();
  await zip.loadZipFile(archivePath);
  let entries = zip.getDirectory() || [];
  resourceLimiter.checkEntryCount(entries.length);

  if (archiveHasZstdEntries(entries)) {
    assertNativeZstdAvailable("Reading zstd-compressed archives");
  }

  const recipientResult = await applyRecipientDecryptIfNeeded(
    zip,
    archivePath,
    entries,
    config,
    options
  );

  if (!recipientResult.decrypted) {
    applyArchivePassword(zip, options?.password);
  }

  entries = zip.getDirectory() || [];
  try {
    registerPruneContext(zip, archivePath, entries);
  } catch (err) {
    await closeArchive(zip);
    throw err;
  }

  return {
    archivePath,
    zip,
    entries,
    recipientDecrypted: recipientResult.decrypted,
  };
}

/** Open an archive, run work, then always close the file handle. */
export async function withOpenArchive<T>(
  input: string,
  sandbox: PathSandbox,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig,
  options: OpenArchiveOptions | undefined,
  fn: (result: OpenArchiveResult) => Promise<T>
): Promise<T> {
  const result = await openArchive(
    input,
    sandbox,
    resourceLimiter,
    config,
    options
  );
  try {
    return await fn(result);
  } finally {
    await closeArchive(result.zip);
  }
}
