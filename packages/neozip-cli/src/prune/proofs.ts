/**
 * Blockchain proofs for pruned archives (methods 0xD0 / 0xD1).
 *
 * The Merkle root, the in-place sidecar writes and the Token Service flows live in
 * `neozip-prune/blockchain`. This module only supplies the CLI's
 * connection store, network and guidance, then calls them. Used by `neozip prune create
 * --timestamp|--tokenize`, `neozip upgrade`, `neozip mint` and `neounzip` verification.
 */

import * as fs from 'fs';
import { ZipkitMinter, getChainIdByName, getContractConfig, getSupportedNetworkNames, type TokenMetadata } from 'neozip-blockchain';
import { readSidecarsFromPath } from 'neozip-blockchain/archive';
import { buildTokenSidecar } from 'neozip-blockchain/sidecars';
import { MembershipRequiredError } from 'neozip-blockchain/token-service';
import {
  isPrunedArchive,
  mintPrunedArchive,
  mintPrunedTimestampProof,
  pruneMerkleRoot,
  stampPrunedArchive,
  upgradePrunedTimestamp,
  verifyPrunedProofs,
  writeProofSidecars,
} from 'neozip-prune/blockchain';
import {
  formatDeprecatedZipstampMessage,
  getTokenServiceRuntimeOptions,
  isDeprecatedZipstampServerUrl,
  readCliConnectionCredentials,
  resolveVerifyServerUrl,
} from '../connection/bootstrap';
import { requireConnectionReady } from '../connection/cli-guidance';
import { resolveNetwork } from '../connection/core';
import { formatMembershipRequiredGuidance } from '../connection/core';
import { ensureFreshTokenServiceToken } from '../connection/core';
import { getConnectionWalletKey, isSupportedNetwork } from '../neozip/blockchain';
import { getUserTokenChoice } from '../neozip/user-interaction';
import { isJsonOutput } from '../cli/output';

export { isPrunedArchive, verifyPrunedProofs };

/** A failure with a message that is ready to show the user. */
export class PrunedProofError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PrunedProofError';
  }
}

export interface PrunedProofOptions {
  network?: string;
  walletKey?: string;
  debug?: boolean;
  /** Precomputed v1 Merkle root, to avoid rebuilding the archive again. */
  merkleRoot?: string;
  /**
   * What to do when a token already exists for the Merkle root (same meaning as `neozip -b`):
   * `prompt` asks (default; falls back to `default` without a TTY or with `nonInteractive`),
   * `default` reuses a token you own or mints a new one (`-bd`), `mint` always mints (`-bm`).
   */
  tokenMode?: 'prompt' | 'default' | 'mint';
  nonInteractive?: boolean;
}

export interface PrunedProofResult {
  kind: 'timestamp' | 'token';
  merkleRoot: string;
  network: string;
  sidecar: string;
  tokenId?: string;
  /** `true` when an existing token was attached instead of minting a new one. */
  reusedToken?: boolean;
}

/**
 * Check what `kind` needs (a supported network, Token Service or wallet credentials) before an
 * archive is written, so a bad network or a missing `neozip connect` fails fast. Returns the
 * message to show, or `null` when ready.
 */
export function preflightPrunedProof(
  kind: 'timestamp' | 'token',
  options: Pick<PrunedProofOptions, 'network' | 'walletKey'> = {}
): string | null {
  if (options.network !== undefined && !isSupportedNetwork(options.network)) {
    return `Unsupported network: "${options.network}". Supported networks: ${getSupportedNetworkNames().join(', ')}`;
  }
  if (kind === 'timestamp') return requireConnectionReady('Blockchain timestamp (-ts)');
  const connectError = requireConnectionReady('Blockchain tokenization (-b)', 'wallet');
  if (connectError) return connectError;
  return getConnectionWalletKey(options.walletKey, false)
    ? null
    : 'Wallet private key is required for tokenization. Run: neozip connect';
}

function membershipError(err: MembershipRequiredError, origin?: string): PrunedProofError {
  return new PrunedProofError(
    `${err.message}\n${formatMembershipRequiredGuidance({ amountUsd: err.amountUsd, hint: err.hint, origin })}`
  );
}

/** Submit the archive's Merkle root to the Token Service (`META-INF/TS-SUBMIT.NZIP`). */
export async function timestampPrunedArchive(
  archivePath: string,
  options: PrunedProofOptions = {}
): Promise<PrunedProofResult> {
  await ensureFreshTokenServiceToken();
  const setupError = requireConnectionReady('Blockchain timestamp (-ts)');
  if (setupError) throw new PrunedProofError(setupError);
  const runtime = getTokenServiceRuntimeOptions(options.debug);
  if (!runtime) {
    throw new PrunedProofError(
      requireConnectionReady('Blockchain timestamp (-ts)') ?? 'Token Service credentials missing. Run: neozip connect'
    );
  }

  const network = resolveNetwork(options.network);
  const chainId = getChainIdByName(network) ?? undefined;
  try {
    const res = await stampPrunedArchive(archivePath, {
      email: runtime.recipientEmail,
      serverUrl: runtime.serverUrl,
      network,
      chainId,
      merkleRoot: options.merkleRoot,
      debug: options.debug,
    });
    return { kind: 'timestamp', merkleRoot: res.merkleRoot, network, sidecar: res.sidecar.name };
  } catch (err) {
    if (err instanceof MembershipRequiredError) throw membershipError(err, runtime.serverUrl);
    throw err;
  }
}

/**
 * Tokenize the archive's Merkle root (`META-INF/TOKEN.NZIP`). Like `neozip -b`, an existing token
 * for the same root is offered (or auto-selected with `tokenMode: 'default'`) before a new one is
 * minted from the wallet. Returns `null` when the user chose to skip tokenization.
 */
export async function tokenizePrunedArchive(
  archivePath: string,
  options: PrunedProofOptions = {}
): Promise<PrunedProofResult | null> {
  const connectError = requireConnectionReady('Blockchain tokenization (-b)', 'wallet');
  if (connectError) throw new PrunedProofError(connectError);
  const walletKey = getConnectionWalletKey(options.walletKey, false);
  if (!walletKey) {
    throw new PrunedProofError('Wallet private key is required for tokenization. Run: neozip connect');
  }
  const network = resolveNetwork(options.network);
  if (!isSupportedNetwork(network)) throw new PrunedProofError(`Unsupported network: ${network}`);

  const merkleRoot = options.merkleRoot ?? (await pruneMerkleRoot(archivePath)).root;
  if (!merkleRoot) throw new PrunedProofError('The archive has no content entries to bind a token to');

  if (options.tokenMode !== 'mint') {
    const existing = await findExistingToken(merkleRoot, network, walletKey, options);
    if (existing === 'cancel') throw new PrunedProofError('Tokenization cancelled');
    if (existing === 'skip') return null;
    if (existing) {
      const chainId = getChainIdByName(network);
      const config = chainId === null ? null : getContractConfig(chainId);
      if (!config) throw new PrunedProofError(`No contract configuration for network ${network}`);
      const metadata = {
        contractVersion: (config as { version?: string }).version ?? 'unknown',
        tokenId: existing.tokenId,
        contractAddress: config.address,
        network: config.network,
        networkChainId: config.chainId,
        transactionHash: existing.tokenData?.transactionHash || '',
        merkleRoot,
        // Fixed so the sidecar is the same each time the same existing token is attached (as in `neozip -b`).
        mintedAt: '2025-01-01T00:00:00.000Z',
      } as TokenMetadata;
      const sidecar = buildTokenSidecar(metadata);
      writeProofSidecars(archivePath, { add: [sidecar] });
      return {
        kind: 'token',
        merkleRoot,
        network,
        sidecar: sidecar.name,
        tokenId: String(existing.tokenId),
        reusedToken: true,
      };
    }
  }

  const res = await mintPrunedArchive(archivePath, {
    walletPrivateKey: walletKey,
    network,
    merkleRoot,
    debug: options.debug,
  });
  const tokenId = (res.metadata as { tokenId?: string | number } | undefined)?.tokenId;
  return {
    kind: 'token',
    merkleRoot: res.merkleRoot,
    network,
    sidecar: res.sidecar.name,
    tokenId: tokenId === undefined ? undefined : String(tokenId),
  };
}

interface ExistingToken {
  tokenId: string | number;
  tokenData?: { transactionHash?: string };
}

/**
 * Look for tokens already minted for `merkleRoot` and decide what to do with them, following
 * `neozip -b`: `mint-new` / no tokens -> `undefined`; `use-existing` -> that token.
 */
async function findExistingToken(
  merkleRoot: string,
  network: string,
  walletKey: string,
  options: PrunedProofOptions
): Promise<ExistingToken | 'skip' | 'cancel' | undefined> {
  const minter = new ZipkitMinter(merkleRoot, { network, walletPrivateKey: walletKey, debug: options.debug });
  try {
    const duplicates = await minter.checkForDuplicates();
    if (!duplicates.hasExistingTokens) return undefined;

    const unattended = options.tokenMode === 'default' || options.nonInteractive || !process.stdin.isTTY;
    if (unattended) {
      const owned = duplicates.userOwnedTokens[0] as ExistingToken | undefined;
      if (owned) {
        const note = `Using existing token #${owned.tokenId} for this Merkle root`;
        if (isJsonOutput()) console.error(note);
        else console.log(note);
      }
      return owned;
    }

    const chainId = getChainIdByName(network);
    const config = chainId === null ? null : getContractConfig(chainId);
    const choice = await getUserTokenChoice(
      duplicates,
      config ? { contractAddress: config.address, version: (config as { version?: string }).version ?? 'unknown' } : undefined
    );
    if (choice.action === 'use-existing') return choice.selectedToken as ExistingToken | undefined;
    if (choice.action === 'skip-tokenization') return 'skip';
    if (choice.action === 'cancel') return 'cancel';
    return undefined;
  } finally {
    minter.destroy();
  }
}

function defaultOutputPath(inputPath: string, suffix: string): string {
  return inputPath.replace(/(\.nzip|\.zip)$/i, `${suffix}$1`);
}

/** Copy `inputPath` to `outPath` (unless it is the same file) and report whether a copy was made. */
function prepareOutput(inputPath: string, outPath: string): boolean {
  if (fs.existsSync(outPath) && fs.realpathSync(outPath) === fs.realpathSync(inputPath)) return false;
  fs.copyFileSync(inputPath, outPath);
  return true;
}

/**
 * `neozip upgrade` for a pruned archive: replace `TS-SUBMIT.NZIP` with `TIMESTAMP.NZIP` once the
 * batch is confirmed. Writes `outputPath` (default `<name>-upgrade.nzip`) and leaves the input alone.
 */
export async function upgradePrunedZip(
  inputPath: string,
  outputPath: string | undefined,
  options: { wait?: boolean; verbose?: boolean; debug?: boolean } = {}
): Promise<void> {
  const sidecars = readSidecarsFromPath(inputPath);
  if (!sidecars.submit) {
    console.log(
      sidecars.timestamp || sidecars.token
        ? '✓ Timestamp already confirmed - no upgrade needed'
        : 'No Token Service timestamp found in ZIP file'
    );
    return;
  }
  if (sidecars.timestamp) {
    console.log('✓ Timestamp already confirmed - no upgrade needed');
    return;
  }
  if (isDeprecatedZipstampServerUrl(sidecars.submit.serverUrl)) {
    console.error('❌ Token Service host is deprecated');
    console.error(formatDeprecatedZipstampMessage(String(sidecars.submit.serverUrl)));
    return;
  }

  const outPath = outputPath ?? defaultOutputPath(inputPath, '-upgrade');
  const copied = prepareOutput(inputPath, outPath);
  try {
    const res = await upgradePrunedTimestamp(outPath, {
      wait: options.wait,
      debug: options.debug,
      serverUrl: resolveVerifyServerUrl(sidecars.submit.serverUrl),
    });
    if (res.status !== 'confirmed') {
      if (copied) fs.rmSync(outPath, { force: true });
      console.log('⏳ Timestamp not yet confirmed on blockchain');
      console.log('   Run with --wait to poll until confirmed, or try again later');
      return;
    }
    console.log('✓ Timestamp confirmed on blockchain');
    const tx = (res.sidecar?.metadata as { transactionHash?: string } | undefined)?.transactionHash;
    if (tx && (options.verbose || options.debug)) console.log(`   Transaction: ${tx}`);
    console.log(`✓ Upgraded ZIP written to: ${outPath}`);
  } catch (err) {
    if (copied) fs.rmSync(outPath, { force: true });
    throw err;
  }
}

/**
 * `neozip mint` for a pruned archive: mint a TimestampProofNFT from the confirmed timestamp and add
 * `TOKEN.NZIP`. Writes `outputPath` (default `<name>-nft.nzip`) and leaves the input alone.
 */
export async function mintPrunedZip(
  inputPath: string,
  outputPath: string | undefined,
  options: { walletKey?: string; network?: string; debug?: boolean } = {}
): Promise<boolean> {
  const walletGuidance = requireConnectionReady('On-chain mint', 'wallet');
  if (walletGuidance) {
    console.error(walletGuidance);
    return false;
  }
  const creds = readCliConnectionCredentials();
  const walletKey = options.walletKey || creds.walletKey;
  if (!walletKey) {
    console.error('Error: No wallet key in connection store. Run: neozip connect');
    return false;
  }

  const sidecars = readSidecarsFromPath(inputPath);
  if (!sidecars.timestamp && !sidecars.submit) {
    console.error('No Token Service timestamp found in ZIP file');
    return false;
  }
  if (!sidecars.timestamp) {
    console.error('Archive must have confirmed timestamp (TIMESTAMP.NZIP). Run "neozip upgrade <archive>" first.');
    return false;
  }

  const serverUrl = resolveVerifyServerUrl(sidecars.timestamp.serverUrl);
  const outPath = outputPath ?? defaultOutputPath(inputPath, '-nft');
  const copied = prepareOutput(inputPath, outPath);
  try {
    console.log('Preparing mint data...');
    const res = await mintPrunedTimestampProof(outPath, {
      walletPrivateKey: walletKey,
      accessToken: creds.tokenServiceAccessToken || undefined,
      network: resolveNetwork(options.network),
      serverUrl,
      debug: options.debug,
    });
    console.log(`Output: ${outPath}`);
    console.log('\n🔗 Mint complete:');
    console.log(' - Status: ✅ MINTED');
    console.log(' - Stamp type: NZIP-NFT (tokenized archive)');
    console.log(` - Token ID: #${res.tokenId}`);
    console.log(` - Network: ${res.metadata.network}`);
    console.log(` - Contract: ${res.metadata.contractAddress}`);
    if (res.transactionHash && !res.alreadyMinted) console.log(` - Transaction: ${res.transactionHash}`);
    if (res.blockNumber > 0) console.log(` - Block: ${res.blockNumber}`);
    return true;
  } catch (err) {
    if (copied) fs.rmSync(outPath, { force: true });
    if (err instanceof MembershipRequiredError) {
      console.error(membershipError(err, serverUrl).message);
    } else {
      console.error(`Mint failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    return false;
  }
}
