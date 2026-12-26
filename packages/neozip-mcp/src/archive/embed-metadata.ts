import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { ZipCopyNode, crc32 } from "neozipkit/node";
import {
  createTimestampMetadataEntry,
  submitDigest,
  extractTimestampData,
  findMetadataEntry,
  pollForConfirmation,
  shouldUpgrade,
  verifyDigest,
  type CreateTimestampOptions,
  type TimestampMetadata,
  type TokenServiceHelperOptions,
} from "neozip-blockchain/token-service";
import * as neoBlockchainNs from "neozip-blockchain";
const neoBlockchain = neoBlockchainNs as any;
const { getChainIdByName, getContractConfig } = neoBlockchain as any;
import { TOKENIZED_METADATA } from "neozip-blockchain";
import { ZipkitNode } from "../neozipkit-node.js";
import { computeMerkleRoot } from "./merkle.js";
import { mintArchiveToken } from "./mint-archive.js";
import { enrichTimestampMetadata } from "./timestamp-network.js";
import type { AuthGuard } from "../security/auth.js";
import type { NeoZipMcpConfig } from "../types/index.js";

export interface ArchiveBlockchainOptions {
  recipientEmail?: string;
  serverUrl?: string;
  network?: string;
}

function createTokenMetadataZipEntry(
  zipkit: InstanceType<typeof ZipkitNode>,
  tokenMetadata: Record<string, unknown>
): any | null {
  try {
    const buffer = Buffer.from(JSON.stringify(tokenMetadata, null, 2), "utf-8");
    const entry = zipkit.createZipEntry?.(TOKENIZED_METADATA);
    if (!entry) return null;

    entry.crc = crc32(buffer);
    entry.uncompressedSize = buffer.length;
    entry.compressedSize = buffer.length;
    entry.cmpMethod = 0;
    entry.realCmpMethod = 0;
    entry.fileBuffer = buffer;
    entry.isMetaData = true;
    return entry;
  } catch {
    return null;
  }
}

function normalizeStoredMetadataEntry(entry: any): void {
  entry.cmpMethod = entry.cmpMethod ?? 0;
  entry.realCmpMethod = 0;
  if (entry.fileBuffer && Buffer.isBuffer(entry.fileBuffer)) {
    entry.compressedSize = entry.fileBuffer.length;
    entry.uncompressedSize = entry.fileBuffer.length;
  }
}

export async function appendStoredEntries(
  sourcePath: string,
  outputPath: string,
  storedEntries: any[]
): Promise<void> {
  if (storedEntries.length === 0) {
    throw new Error("No metadata entries to append");
  }

  const replaceNames = new Set(
    storedEntries.map((entry) => entry.filename || entry.fileName)
  );

  const copyNode = new ZipCopyNode();
  // Beside the output, so the final rename never crosses filesystems (EXDEV)
  const tempPath = path.join(
    path.dirname(outputPath),
    `.neozip-mcp-meta-${process.pid}-${Date.now()}-${path.basename(outputPath)}`
  );

  try {
    const { copiedEntries } = await copyNode.copyZipEntriesOnly(
      sourcePath,
      tempPath,
      {
        entryFilter: (entry: { filename?: string; fileName?: string }) => {
          const name = entry.filename || entry.fileName || "";
          return !replaceNames.has(name);
        },
      }
    );

    const destFd = fs.openSync(tempPath, "r+");
    let offset = fs.fstatSync(destFd).size;
    const allEntries = [...copiedEntries];

    for (const entry of storedEntries) {
      normalizeStoredMetadataEntry(entry);
      entry.localHdrOffset = offset;
      const localHeader = entry.createLocalHdr();
      fs.writeSync(destFd, localHeader, 0, localHeader.length, offset);
      offset += localHeader.length;
      fs.writeSync(destFd, entry.fileBuffer, 0, entry.fileBuffer.length, offset);
      offset += entry.fileBuffer.length;
      entry.compressedSize = entry.fileBuffer.length;
      allEntries.push(entry);
    }

    fs.closeSync(destFd);
    copyNode.writeCentralDirectoryAndEOCD(tempPath, allEntries, {});

    fs.renameSync(tempPath, outputPath);
  } catch (err) {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    throw err;
  }
}

async function loadArchiveMerkleRoot(archivePath: string): Promise<string> {
  const zip = new ZipkitNode();
  try {
    await zip.loadZipFile(archivePath);
    const merkleRoot = await computeMerkleRoot(zip);
    if (!merkleRoot) {
      throw new Error(
        "Could not compute archive Merkle root (APPNOTE v1). Timestamped and tokenized archives require readable content entries."
      );
    }
    return merkleRoot;
  } finally {
    try {
      await (zip as any).closeFile?.();
    } catch {
      // ignore
    }
  }
}

function buildTimestampOptions(
  config: NeoZipMcpConfig,
  options: ArchiveBlockchainOptions
): CreateTimestampOptions {
  const timestampOptions: CreateTimestampOptions = {};
  const serverUrl = options.serverUrl || config.tokenServiceUrl || undefined;
  const recipientEmail =
    options.recipientEmail || config.recipientEmail || undefined;
  if (serverUrl) timestampOptions.serverUrl = serverUrl;
  if (recipientEmail) timestampOptions.recipientEmail = recipientEmail;
  if (config.debug) timestampOptions.debug = true;
  return timestampOptions;
}

async function submitArchiveTimestamp(
  merkleRoot: string,
  config: NeoZipMcpConfig,
  options: ArchiveBlockchainOptions,
  timestampOptions: CreateTimestampOptions
) {
  const network = options.network || config.network;
  const chainId = getChainIdByName(network) || undefined;
  const serverUrl =
    timestampOptions.serverUrl || config.tokenServiceUrl || "";

  const response = await submitDigest(
    merkleRoot,
    timestampOptions.recipientEmail,
    chainId,
    {
      serverUrl,
      debug: timestampOptions.debug,
    }
  );

  if (!response.success) {
    throw new Error(response.error || "Failed to create timestamp");
  }

  const resolvedChainId =
    response.chainId ||
    (response.network ? getChainIdByName(response.network) : chainId) ||
    0;
  const contractConfig = resolvedChainId
    ? getContractConfig(resolvedChainId)
    : null;

  const timestampMetadata = enrichTimestampMetadata(
    {
      digest: response.digest,
      status:
        response.status === "confirmed"
          ? ("confirmed" as const)
          : ("pending" as const),
      contractAddress: contractConfig?.address || "",
      network: response.network || network,
      chainId: resolvedChainId,
      batchId: response.batchId ?? undefined,
      batchNumber: response.batchNumber,
      serverUrl,
      submittedAt: new Date().toISOString(),
    },
    config.network,
    network
  );

  return timestampMetadata;
}

export async function embedTimestampMetadata(
  archivePath: string,
  config: NeoZipMcpConfig,
  options: ArchiveBlockchainOptions = {}
): Promise<{ merkleRoot: string; status?: string; batchId?: string }> {
  const merkleRoot = await loadArchiveMerkleRoot(archivePath);
  const timestampOptions = buildTimestampOptions(config, options);

  if (!timestampOptions.recipientEmail) {
    throw new Error(
      "Recipient email required for timestamped archives. Run neozip-connect to verify your email, or pass options.recipientEmail."
    );
  }

  const timestampMetadata = await submitArchiveTimestamp(
    merkleRoot,
    config,
    options,
    timestampOptions
  );
  if (!timestampMetadata) {
    throw new Error("Token Service failed to create timestamp metadata.");
  }

  const zip = new ZipkitNode();
  const metadataEntry = createTimestampMetadataEntry(
    zip,
    timestampMetadata as Parameters<typeof createTimestampMetadataEntry>[1]
  );
  if (!metadataEntry) {
    throw new Error("Failed to build timestamp metadata entry.");
  }
  normalizeStoredMetadataEntry(metadataEntry);

  await appendStoredEntries(archivePath, archivePath, [metadataEntry]);

  return {
    merkleRoot,
    status: timestampMetadata.status ?? undefined,
    batchId: timestampMetadata.batchId ?? undefined,
  };
}

export async function embedTokenMetadata(
  archivePath: string,
  auth: AuthGuard,
  config: NeoZipMcpConfig,
  options: ArchiveBlockchainOptions = {}
): Promise<{
  merkleRoot: string;
  tokenId?: string;
  transactionHash?: string;
}> {
  const walletKey = auth.requireWalletKey();
  const network = options.network || config.network;
  const merkleRoot = await loadArchiveMerkleRoot(archivePath);

  const result = await mintArchiveToken(merkleRoot, {
    walletPrivateKey: walletKey,
    network,
    debug: config.debug,
  });
  const mintResult = result.mintingResult;
  if (!mintResult?.success) {
    throw new Error(mintResult?.message || "NFT minting failed.");
  }
  if (!result.tokenMetadata) {
    throw new Error("Mint succeeded but token metadata was not produced.");
  }

  const zip = new ZipkitNode();
  const metadataEntry = createTokenMetadataZipEntry(
    zip,
    result.tokenMetadata as unknown as Record<string, unknown>
  );
  if (!metadataEntry) {
    throw new Error("Failed to build TOKEN.NZIP metadata entry.");
  }

  await appendStoredEntries(archivePath, archivePath, [metadataEntry]);

  return {
    merkleRoot,
    tokenId: mintResult.tokenId,
    transactionHash: mintResult.transactionHash,
  };
}

async function readTimestampMetadata(
  zip: InstanceType<typeof ZipkitNode>,
  entry: any
): Promise<TimestampMetadata | null> {
  const metadata = await extractTimestampData(zip as any, entry);
  if (metadata) return metadata;

  try {
    const tmpPath = path.join(
      os.tmpdir(),
      `neozip-mcp-upgrade-${Date.now()}.json`
    );
    await zip.extractToFile(entry, tmpPath, { skipHashCheck: true });
    try {
      const buf = fs.readFileSync(tmpPath);
      return JSON.parse(buf.toString("utf-8")) as TimestampMetadata;
    } finally {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    }
  } catch {
    return null;
  }
}

function isTimestampConfirmed(
  confirmation: Awaited<ReturnType<typeof verifyDigest>> | null
): boolean {
  return Boolean(
    confirmation?.success &&
      (confirmation.status === "confirmed" ||
        (confirmation.verified && !!confirmation.transactionHash))
  );
}

export interface UpgradeTimestampOptions {
  serverUrl?: string;
  /** When true (default), poll Token Service until confirmed or timeout. */
  wait?: boolean;
}

export interface UpgradeTimestampResult {
  inputPath: string;
  outputPath: string;
  merkleRoot: string;
  transactionHash?: string;
  network?: string;
  blockNumber?: number;
  tokenId?: string;
}

/** Replace META-INF/TS-SUBMIT.NZIP with META-INF/TIMESTAMP.NZIP once the batch is on-chain. */
export async function upgradeTimestampArchive(
  inputPath: string,
  outputPath: string,
  config: NeoZipMcpConfig,
  options: UpgradeTimestampOptions = {}
): Promise<UpgradeTimestampResult> {
  const serviceOptions: TokenServiceHelperOptions = {};
  const serverUrl = options.serverUrl || config.tokenServiceUrl || undefined;
  if (serverUrl) serviceOptions.serverUrl = serverUrl;
  if (config.debug) serviceOptions.debug = true;

  const zip = new ZipkitNode();
  let metadata: TimestampMetadata;
  let metadataResult: ReturnType<typeof findMetadataEntry>;
  try {
    await zip.loadZipFile(inputPath);
    const entries = zip.getDirectory() || [];

    metadataResult = findMetadataEntry(entries as any);
    if (!metadataResult) {
      throw new Error("No Token Service timestamp found in ZIP file.");
    }

    const loaded = await readTimestampMetadata(zip, metadataResult.entry);
    if (!loaded) {
      throw new Error("Failed to extract timestamp metadata.");
    }
    metadata = loaded;
  } finally {
    try {
      await (zip as any).closeFile?.();
    } catch {
      // ignore
    }
  }

  if (!shouldUpgrade(metadata, metadataResult.type)) {
    throw new Error("Timestamp is already confirmed. No upgrade needed.");
  }

  const digest = metadata.digest;
  if (!digest) {
    throw new Error("Timestamp metadata is missing digest.");
  }

  const chainId = metadata.chainId;
  const batchId = metadata.batchId || undefined;
  const wait = options.wait !== false;

  let confirmation: Awaited<ReturnType<typeof verifyDigest>> | null;
  if (wait) {
    confirmation = await pollForConfirmation(
      digest,
      chainId,
      batchId,
      undefined,
      undefined,
      serviceOptions
    );
  } else {
    confirmation = await verifyDigest(
      digest,
      chainId,
      batchId,
      undefined,
      serviceOptions
    );
  }

  if (!isTimestampConfirmed(confirmation) || !confirmation) {
    throw new Error(
      confirmation?.error ||
        "Timestamp batch not yet confirmed. Try again later or set options.wait: true."
    );
  }

  const confirmedMetadata = enrichTimestampMetadata(
    {
      ...metadata,
      digest: confirmation.digest || metadata.digest,
      status: "confirmed" as const,
      transactionHash: confirmation.transactionHash,
      blockNumber: confirmation.blockNumber,
      network: confirmation.network || metadata.network,
      chainId: confirmation.chainId ?? metadata.chainId,
      tokenId: confirmation.tokenId,
      contractAddress: confirmation.contractAddress || metadata.contractAddress,
      timestamp: confirmation.timestamp,
      merkleRoot: confirmation.merkleRoot,
      merkleProof: confirmation.merkleProof,
      batchId: confirmation.batchId ?? metadata.batchId ?? undefined,
      batchNumber: confirmation.batchNumber ?? metadata.batchNumber,
      confirmedAt: new Date().toISOString(),
    },
    config.network
  );

  const zipkit = new ZipkitNode();
  const metadataEntry = createTimestampMetadataEntry(
    zipkit,
    confirmedMetadata as unknown as Parameters<typeof createTimestampMetadataEntry>[1]
  );
  if (!metadataEntry) {
    throw new Error("Failed to build confirmed timestamp metadata entry.");
  }
  normalizeStoredMetadataEntry(metadataEntry);

  await appendStoredEntries(inputPath, outputPath, [metadataEntry]);

  const merkleRoot = await loadArchiveMerkleRoot(outputPath);

  return {
    inputPath,
    outputPath,
    merkleRoot,
    transactionHash: confirmation.transactionHash,
    network: confirmation.network,
    blockNumber: confirmation.blockNumber,
    tokenId: confirmation.tokenId,
  };
}
