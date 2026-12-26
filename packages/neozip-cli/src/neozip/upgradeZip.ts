/**
 * Upgrade Token Service timestamp from pending (TS-SUBMIT.NZIP) to confirmed (TIMESTAMP.NZIP)
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import ZipkitNode from 'neozipkit/node';
import { ZipCopyNode } from 'neozipkit/node';
import {
  findMetadataEntry,
  extractTimestampData,
  createTimestampMetadataEntry,
  verifyDigest,
  pollForConfirmation,
  getMetadataFileNames,
  shouldUpgrade,
  type TimestampMetadata
} from 'neozip-blockchain/token-service';

import { ZIP_EXIT_CODES, exitZip } from '../exit-codes';
import { isPrunedArchive, upgradePrunedZip } from '../prune/proofs';
import { resolveVerifyServerUrl, isDeprecatedZipstampServerUrl, formatDeprecatedZipstampMessage } from '../connection/bootstrap';

export interface UpgradeZipOptions {
  wait?: boolean;
  verbose?: boolean;
  debug?: boolean;
}

/**
 * Extract timestamp metadata from a ZIP entry.
 * Tries the library's extractTimestampData first; if it fails (e.g. file-based ZIP),
 * fall back to extracting to a temp file and parsing JSON.
 */
async function extractTimestampMetadata(
  zip: ZipkitNode,
  entry: Parameters<typeof extractTimestampData>[1]
): Promise<TimestampMetadata | null> {
  let metadata = await extractTimestampData(zip, entry);
  if (metadata) return metadata;

  // Fallback for file-based ZIPs where zip.extract() may not work
  try {
    const tmpPath = path.join(os.tmpdir(), `neozip-upgrade-meta-${Date.now()}.json`);
    await zip.extractToFile(entry as any, tmpPath, { skipHashCheck: true });
    try {
      const buf = fs.readFileSync(tmpPath);
      return JSON.parse(buf.toString('utf-8')) as TimestampMetadata;
    } finally {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    }
  } catch {
    return null;
  }
}

/**
 * Upgrade a ZIP file with pending Token Service timestamp to confirmed status.
 * Replaces TS-SUBMIT.NZIP with TIMESTAMP.NZIP when the batch is confirmed on the blockchain.
 */
export async function upgradeZipForTimestamp(
  inputPath: string,
  outputPath?: string,
  options: UpgradeZipOptions = {}
): Promise<void> {
  const { wait = false, verbose = false, debug = false } = options;

  if (!fs.existsSync(inputPath)) {
    exitZip(ZIP_EXIT_CODES.CANT_FIND_ARCHIVE, `Error: ZIP file not found: ${inputPath}`);
  }

  if (isPrunedArchive(inputPath)) {
    await upgradePrunedZip(inputPath, outputPath, { wait, verbose, debug });
    return;
  }

  const zip = new ZipkitNode();
  await zip.loadZipFile(inputPath);
  const entries = zip.getDirectory() || [];

  const metadataResult = findMetadataEntry(entries);
  if (!metadataResult) {
    console.log('No Token Service timestamp found in ZIP file');
    return;
  }

  if (metadataResult.type === 'confirmed') {
    console.log('✓ Timestamp already confirmed - no upgrade needed');
    return;
  }

  const metadata = await extractTimestampMetadata(zip, metadataResult.entry);
  if (!metadata || !metadata.digest) {
    exitZip(ZIP_EXIT_CODES.BAD_ARCHIVE_FORMAT, 'Error: Failed to extract timestamp metadata');
  }

  if (!shouldUpgrade(metadata, metadataResult.type)) {
    console.log('✓ Timestamp does not need upgrade');
    return;
  }

  const digest = metadata.digest;
  const chainId = metadata.chainId && metadata.chainId > 0 ? metadata.chainId : undefined;
  const batchId = metadata.batchId ?? undefined;
  if (isDeprecatedZipstampServerUrl(metadata.serverUrl)) {
    console.error('❌ Token Service host is deprecated');
    console.error(formatDeprecatedZipstampMessage(String(metadata.serverUrl)));
    return;
  }
  const serverUrl = resolveVerifyServerUrl(metadata.serverUrl);
  const verifyOpts = { debug, serverUrl };

  let verified: { verified: boolean; merkleProof?: string[]; merkleRoot?: string; transactionHash?: string; blockNumber?: number; timestamp?: number } | null = null;

  if (wait) {
    if (verbose || debug) console.log('Polling for confirmation (--wait)...');
    verified = await pollForConfirmation(digest, chainId, batchId, 300000, 5000, verifyOpts);
  } else {
    const verifyRes = await verifyDigest(digest, chainId, batchId, undefined, verifyOpts);
    if (verifyRes.verified) {
      verified = verifyRes;
    }
  }

  if (!verified || !verified.verified) {
    console.log('⏳ Timestamp not yet confirmed on blockchain');
    console.log('   Run with --wait to poll until confirmed, or try again later');
    return;
  }

  console.log('✓ Timestamp confirmed on blockchain');
  if (verified.transactionHash && (verbose || debug)) {
    console.log(`   Transaction: ${verified.transactionHash}`);
  }

  const confirmedMetadata = {
    ...metadata,
    status: 'confirmed' as const,
    merkleProof: verified.merkleProof ?? metadata.merkleProof,
    merkleRoot: verified.merkleRoot ?? metadata.merkleRoot,
    transactionHash: verified.transactionHash ?? metadata.transactionHash,
    blockNumber: verified.blockNumber ?? metadata.blockNumber,
    timestamp: verified.timestamp ?? metadata.timestamp,
    confirmedAt: new Date().toISOString()
  };

  const metadataFiles = getMetadataFileNames();
  const outPath = outputPath ?? inputPath.replace(/(\.nzip|\.zip)$/i, '-upgrade$1');

  const tempDir = path.dirname(outPath) || '.';
  const tempPath = path.join(tempDir, `.neozip-upgrade-${Date.now()}.tmp`);

  try {
    const zipCopy = new ZipCopyNode(new ZipkitNode());
    const { destPath, dataEndOffset, copiedEntries } = await zipCopy.copyZipEntriesOnly(inputPath, tempPath, {
      entryFilter: (entry) => !metadataFiles.includes(entry.filename || '')
    });

    const newEntry = createTimestampMetadataEntry(zip, confirmedMetadata);
    if (!newEntry) {
      throw new Error('Failed to create timestamp metadata entry');
    }

    newEntry.localHdrOffset = dataEndOffset;
    newEntry.cmpMethod = 0;
    newEntry.compressedSize = newEntry.fileBuffer?.length ?? newEntry.uncompressedSize ?? 0;

    const localHdr = newEntry.createLocalHdr();
    const data = newEntry.fileBuffer ?? Buffer.alloc(0);

    const fd = fs.openSync(destPath, 'r+');
    try {
      fs.writeSync(fd, localHdr, 0, localHdr.length, dataEndOffset);
      fs.writeSync(fd, data, 0, data.length, dataEndOffset + localHdr.length);
    } finally {
      fs.closeSync(fd);
    }

    const allEntries = [...copiedEntries, newEntry];
    zipCopy.writeCentralDirectoryAndEOCD(destPath, allEntries, { zipComment: '' });

    fs.renameSync(destPath, outPath);
    console.log(`✓ Upgraded ZIP written to: ${outPath}`);
  } catch (error) {
    if (fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // Ignore cleanup errors
      }
    }
    const msg = error instanceof Error ? error.message : String(error);
    exitZip(ZIP_EXIT_CODES.CANT_WRITE_ARCHIVE, `Error upgrading ZIP: ${msg}`);
  }
}
