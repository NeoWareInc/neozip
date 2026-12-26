/**
 * Mint TimestampProofNFT from a confirmed timestamped ZIP (TIMESTAMP.NZIP)
 *
 * Creates TOKEN.NZIP metadata and outputs a new ZIP with NFT proof.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { ethers } from 'ethers';
import ZipkitNode from 'neozipkit/node';
import { ZipCopyNode } from 'neozipkit/node';
import {
  findMetadataEntry,
  extractTimestampData,
  prepareMint,
  checkNFTStatus,
  verifyDigest,
  getMetadataFileNames,
  MembershipRequiredError,
  type TimestampMetadata,
  type ExtendedTokenMetadata,
} from 'neozip-blockchain/token-service';
import { getContractConfig, getChainIdByName, NZIP_CONTRACT_ABI_V250 } from 'neozip-blockchain';
import { requireConnectionReady } from '../connection/cli-guidance';
import { isPrunedArchive, mintPrunedZip } from '../prune/proofs';
import { formatLowBalanceFundingHint } from '../connection/core';
import { readCliConnectionCredentials, resolveVerifyServerUrl } from '../connection/bootstrap';
import { formatMembershipRequiredGuidance } from '../connection/core';
import { resolveNetwork } from '../connection/core';

const RPC_BY_CHAIN: Record<number, string> = {
  84532: 'https://sepolia.base.org',
  421614: 'https://sepolia-rollup.arbitrum.io/rpc',
  11155111: 'https://ethereum-sepolia-rpc.publicnode.com',
  8453: 'https://mainnet.base.org',
  42161: 'https://arb1.arbitrum.io/rpc',
  1: 'https://eth.llamarpc.com',
};

export interface MintTimestampProofOptions {
  inputPath: string;
  outputPath?: string;
  walletKey?: string;
  network?: string;
  debug?: boolean;
}

/** Get a single string from an error so we can reliably detect "already minted" (ethers v6 puts reason in error.reason). */
function getErrorMessage(error: unknown): string {
  if (error == null) return '';
  const e = error as { message?: string; reason?: string };
  const parts: string[] = [];
  if (typeof e.reason === 'string') parts.push(e.reason);
  if (typeof e.message === 'string') parts.push(e.message);
  if (parts.length === 0) parts.push(String(error));
  return parts.join(' ');
}

/**
 * Run the mint flow: load ZIP, extract TIMESTAMP.NZIP, prepare mint, mint NFT, create output ZIP with TOKEN.NZIP
 */
export async function runMintTimestampProof(options: MintTimestampProofOptions): Promise<boolean> {
  const { inputPath, outputPath, walletKey: cliWalletKey, debug = false } = options;

  const walletGuidance = requireConnectionReady('On-chain mint', 'wallet');
  if (walletGuidance) {
    console.error(walletGuidance);
    return false;
  }

  if (!fs.existsSync(inputPath)) {
    console.error(`Error: ZIP file not found: ${inputPath}`);
    return false;
  }

  if (isPrunedArchive(inputPath)) {
    return mintPrunedZip(inputPath, outputPath, { walletKey: cliWalletKey, network: options.network, debug });
  }

  const creds = readCliConnectionCredentials();
  const walletKey = cliWalletKey || creds.walletKey;
  if (!walletKey) {
    console.error('Error: No wallet key in connection store. Run: neozip connect');
    return false;
  }

  const zip = new ZipkitNode();
  await zip.loadZipFile(inputPath);
  const entries = zip.getDirectory() || [];

  const metadataResult = findMetadataEntry(entries);
  if (!metadataResult) {
    console.error('No Token Service timestamp found in ZIP file');
    return false;
  }

  if (metadataResult.type !== 'confirmed') {
    console.error('Archive must have confirmed timestamp (TIMESTAMP.NZIP). Run "neozip upgrade <archive>" first.');
    return false;
  }

  let timestampMetadata = await extractTimestampData(zip, metadataResult.entry);
  if (!timestampMetadata || !timestampMetadata.digest) {
    // Fallback for file-based ZIPs where zip.extract() may not work
    try {
      const tmpPath = path.join(os.tmpdir(), `neozip-mint-meta-${Date.now()}.json`);
      await zip.extractToFile(metadataResult.entry as any, tmpPath, { skipHashCheck: true });
      try {
        const buf = fs.readFileSync(tmpPath);
        timestampMetadata = JSON.parse(buf.toString('utf-8')) as TimestampMetadata;
      } finally {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      }
    } catch {
      /* ignore */
    }
  }
  if (!timestampMetadata || !timestampMetadata.digest) {
    console.error('Failed to extract timestamp metadata');
    return false;
  }

  const chainId =
    timestampMetadata.chainId ??
    getChainIdByName(resolveNetwork(options.network)) ??
    84532;
  const batchId = timestampMetadata.batchId ?? undefined;
  const serverUrl = resolveVerifyServerUrl(timestampMetadata.serverUrl);
  const accessToken = creds.tokenServiceAccessToken || undefined;
  const tsOpts = { debug, serverUrl, accessToken };

  console.log('Checking NFT status...');
  const nftStatus = await checkNFTStatus(timestampMetadata.digest, chainId, tsOpts);
  if (nftStatus.isMinted && nftStatus.tokenId) {
    console.log(`Digest already minted as token #${nftStatus.tokenId}`);
    console.log('Proceeding to create TOKEN.NZIP with existing token data...');
  }

  console.log('Preparing mint data...');
  let prepareResult;
  try {
    prepareResult = await prepareMint(timestampMetadata.digest, chainId, batchId, tsOpts);
  } catch (error) {
    if (error instanceof MembershipRequiredError) {
      console.error(error.message);
      console.error(formatMembershipRequiredGuidance({
        amountUsd: error.amountUsd,
        hint: error.hint,
        origin: serverUrl,
      }));
      return false;
    }
    throw error;
  }
  if (!prepareResult.success || !prepareResult.mintData) {
    console.error(`Error: ${prepareResult.error || 'Failed to prepare mint data'}`);
    return false;
  }
  const mintData = prepareResult.mintData;

  let tokenId: string;
  let mintTransactionHash: string;
  let mintBlockNumber: number;
  let ownerAddress: string;

  if (nftStatus.isMinted && nftStatus.tokenId) {
    tokenId = nftStatus.tokenId;
    ownerAddress = nftStatus.owner || 'unknown';
    mintTransactionHash = 'already-minted';
    mintBlockNumber = 0;
  } else {
    const rpcUrl = RPC_BY_CHAIN[chainId] ?? getContractConfig(chainId)?.rpcUrls?.[0];
    if (!rpcUrl) {
      console.error(`Error: No RPC URL for chain ID ${chainId}`);
      return false;
    }

    const provider = new ethers.JsonRpcProvider(rpcUrl, chainId);
    const wallet = new ethers.Wallet(walletKey.startsWith('0x') ? walletKey : `0x${walletKey}`, provider);
    ownerAddress = wallet.address;

    const balance = await provider.getBalance(wallet.address);
    const mintFeeWei = BigInt(mintData.mintFeeWei);
    if (balance < mintFeeWei) {
      console.error(`Error: Insufficient balance. Required: ${mintData.mintFee} ETH`);
      console.error(`   ${formatLowBalanceFundingHint()}`);
      return false;
    }

    const nftContract = new ethers.Contract(
      mintData.nftContractAddress,
      NZIP_CONTRACT_ABI_V250,
      wallet
    );

    console.log('Minting NFT...');
    try {
      const tx = await nftContract.mintWithTimestampProof(
        mintData.digest,
        mintData.merkleProof,
        mintData.batchMerkleRoot,
        { value: mintFeeWei }
      );

      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) {
        throw new Error('Transaction failed');
      }

      mintTransactionHash = receipt.hash;
      mintBlockNumber = receipt.blockNumber;

      tokenId = '0';
      for (const eventLog of receipt.logs) {
        try {
          const parsed = nftContract.interface.parseLog({
            topics: eventLog.topics as string[],
            data: eventLog.data,
          });
          if (parsed?.name === 'TimestampProofMinted') {
            tokenId = parsed.args.tokenId.toString();
            break;
          }
        } catch {
          /* skip */
        }
      }

      console.log(`Token minted: #${tokenId}`);
    } catch (error) {
      const msg = getErrorMessage(error);
      const isAlreadyMinted = /already minted/i.test(msg);
      if (isAlreadyMinted) {
        console.log('Contract reports digest already minted; resolving existing token...');
        let existingTokenId: string | undefined;
        let existingOwner: string | undefined;
        let existingBlockNumber: number | undefined;

        const existingStatus = await checkNFTStatus(timestampMetadata.digest, chainId, tsOpts);
        if (existingStatus.isMinted && existingStatus.tokenId) {
          existingTokenId = existingStatus.tokenId;
          existingOwner = existingStatus.owner;
          existingBlockNumber = existingStatus.proofData?.batchBlockNumber;
        }
        if (!existingTokenId) {
          const verifyRes = await verifyDigest(
            timestampMetadata.digest,
            chainId,
            batchId ?? undefined,
            undefined,
            tsOpts
          );
          if (verifyRes.verified && verifyRes.tokenId) {
            existingTokenId = verifyRes.tokenId;
            existingOwner = (verifyRes as { owner?: string }).owner;
            existingBlockNumber = verifyRes.blockNumber;
          }
        }
        if (existingTokenId) {
          tokenId = existingTokenId;
          ownerAddress = existingOwner ?? 'unknown';
          mintTransactionHash = 'already-minted';
          mintBlockNumber = existingBlockNumber ?? 0;
          console.log(`Using existing token #${tokenId}. Creating TOKEN.NZIP...`);
        } else {
          console.error(
            'Mint failed: digest is already minted on-chain but token details could not be retrieved. Try the Token Service or block explorer for this digest.'
          );
          console.error(`Details: ${msg}`);
          return false;
        }
      } else {
        console.error(`Mint failed: ${msg}`);
        return false;
      }
    }
  }

  const nftMetadata: ExtendedTokenMetadata = {
    tokenId,
    contractAddress: mintData.nftContractAddress,
    network: mintData.network,
    merkleRoot: mintData.digest,
    networkChainId: chainId,
    contractVersion: mintData.contractVersion,
    transactionHash: mintTransactionHash,
    blockNumber: mintBlockNumber,
    owner: ownerAddress,
    mintedAt: new Date().toISOString(),
    timestampProof: {
      digest: mintData.digest,
      merkleProof: mintData.merkleProof,
      batchMerkleRoot: mintData.batchMerkleRoot,
      batchNumber: mintData.batchNumber,
      batchTransactionHash: mintData.batchTransactionHash,
      batchBlockNumber: mintData.batchBlockNumber,
      batchTimestamp: mintData.batchTimestamp,
      registryAddress: mintData.registryAddress,
      nftContractAddress: mintData.nftContractAddress,
      serverUrl: serverUrl ?? '',
    },
  };

  const metadataFiles = getMetadataFileNames();
  const outPath = outputPath ?? inputPath.replace(/(\.nzip|\.zip)$/i, '-nft$1');
  const tempDir = path.dirname(outPath) || '.';
  const tempPath = path.join(tempDir, `.neozip-mint-${Date.now()}.tmp`);

  try {
    const zipCopy = new ZipCopyNode(new ZipkitNode());
    const { destPath, dataEndOffset, copiedEntries } = await zipCopy.copyZipEntriesOnly(inputPath, tempPath, {
      entryFilter: (entry) => !metadataFiles.includes(entry.filename || ''),
    });

    const tokenContent = JSON.stringify(nftMetadata, null, 2);
    const tokenBuffer = Buffer.from(tokenContent, 'utf-8');
    const { crc32 } = await import('neozipkit');

    const tokenEntry = zip.createZipEntry('META-INF/TOKEN.NZIP');
    tokenEntry.crc = crc32(tokenBuffer) >>> 0;
    tokenEntry.compressedSize = tokenBuffer.length;
    tokenEntry.uncompressedSize = tokenBuffer.length;
    tokenEntry.cmpMethod = 0;
    tokenEntry.localHdrOffset = dataEndOffset;
    tokenEntry.fileBuffer = tokenBuffer;

    const localHdr = tokenEntry.createLocalHdr();
    const fd = fs.openSync(destPath, 'r+');
    try {
      fs.writeSync(fd, localHdr, 0, localHdr.length, dataEndOffset);
      fs.writeSync(fd, tokenBuffer, 0, tokenBuffer.length, dataEndOffset + localHdr.length);
    } finally {
      fs.closeSync(fd);
    }

    const allEntries = [...copiedEntries, tokenEntry];
    zipCopy.writeCentralDirectoryAndEOCD(destPath, allEntries, { zipComment: '' });

    fs.renameSync(destPath, outPath);
    console.log(`Output: ${outPath}`);
    // Summary matching Token Service verification style
    console.log('\n🔗 Mint complete:');
    console.log(' - Status: ✅ MINTED');
    console.log(' - Stamp type: NZIP-NFT (tokenized archive)');
    console.log(` - Token ID: #${tokenId}`);
    console.log(` - Network: ${mintData.network}`);
    console.log(` - Contract: ${mintData.nftContractAddress}`);
    if (mintTransactionHash && mintTransactionHash !== 'already-minted') {
      console.log(` - Transaction: ${mintTransactionHash}`);
    }
    if (mintBlockNumber > 0) {
      console.log(` - Block: ${mintBlockNumber}`);
    }
    const batchTs = mintData.batchTimestamp;
    if (batchTs != null && mintBlockNumber > 0) {
      const ts = typeof batchTs === 'number' ? (batchTs < 1e12 ? batchTs * 1000 : batchTs) : Date.parse(String(batchTs));
      if (!isNaN(ts)) {
        const blockDate = new Date(ts);
        const mintedStr = blockDate.toLocaleString(undefined, {
          month: '2-digit',
          day: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        });
        console.log(` - Block timestamp (minted): ${mintedStr}`);
      }
    }
    return true;
  } catch (error) {
    if (fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch {
        /* ignore */
      }
    }
    const msg = error instanceof Error ? error.message : String(error);
    console.error(`Error creating output: ${msg}`);
    return false;
  }
}
