/**
 * Blockchain proofs for pruned archives (methods 0xD0 / 0xD1).
 *
 * The Merkle root, the in-place proof sidecars and the Token Service flows live in
 * `neozip-prune/blockchain`. This module supplies the MCP connection settings (network,
 * Token Service URL, recipient email, wallet key) and calls them. The root is the standard
 * APPNOTE v1 root over each file's rebuilt bytes, so it equals the root of a regular ZIP
 * of the same files. Sidecars (TS-SUBMIT / TIMESTAMP / TOKEN) are appended in place.
 *
 * Mirrors neozip-cli `src/prune/proofs.ts`; the MCP never prompts, so an existing token is
 * reused or minted according to `tokenMode`.
 */

import * as fs from "fs";
import {
  ZipkitMinter,
  getChainIdByName,
  getContractConfig,
  type TokenMetadata,
} from "neozip-blockchain";
import { readSidecarsFromPath } from "neozip-blockchain/archive";
import { buildTokenSidecar } from "neozip-blockchain/sidecars";
import {
  isPrunedArchive,
  mintPrunedArchive,
  mintPrunedTimestampProof,
  pruneMerkleRoot,
  stampPrunedArchive,
  upgradePrunedTimestamp,
  verifyPrunedProofs,
  writeProofSidecars,
} from "neozip-prune/blockchain";
import { checkNetworkForOrigin } from "../connection/core.js";
import { checkCompressBlockchainPreflight } from "../connection/setup-guidance.js";
import { readActiveConnectionSecrets } from "../connection/core.js";
import { suppressMinterStdoutProgress } from "../archive/mint-archive.js";
import type { AuthGuard } from "../security/auth.js";
import type { NeoZipMcpConfig } from "../types/index.js";

export { isPrunedArchive, pruneMerkleRoot, verifyPrunedProofs };

export type PrunedProofKind = "timestamp" | "token";

/**
 * What to do when a token already exists for the archive's Merkle root:
 * `default` reuses one the wallet owns (else mints a new one); `mint` always mints.
 */
export type PrunedTokenMode = "default" | "mint";

export interface PrunedProofOptions {
  network?: string;
  recipientEmail?: string;
  serverUrl?: string;
  /** Precomputed v1 Merkle root; avoids rebuilding the archive again. */
  merkleRoot?: string;
  tokenMode?: PrunedTokenMode;
}

export interface PrunedProofResult {
  kind: PrunedProofKind;
  merkleRoot: string;
  network: string;
  /** Sidecar written into the archive, e.g. META-INF/TOKEN.NZIP. */
  sidecar: string;
  /** Timestamp only: `pending` until the Token Service batch is on-chain. */
  status?: string;
  batchId?: string;
  tokenId?: string;
  transactionHash?: string;
  /** True when an existing token was attached instead of minting a new one. */
  reusedToken?: boolean;
}

function resolveNetwork(config: NeoZipMcpConfig, network?: string): string {
  return network?.trim() || config.network;
}

/**
 * Check what `kind` needs (a network the Token Service supports, a verified email or wallet)
 * before an archive is written, so a bad network or a missing neozip-connect setup fails
 * fast. Returns the message to show, or `null` when ready.
 */
export function preflightPrunedProof(
  kind: PrunedProofKind,
  config: NeoZipMcpConfig,
  auth: AuthGuard,
  options: Pick<PrunedProofOptions, "network" | "recipientEmail"> = {},
  ability = "prune_create"
): string | null {
  const networkCheck = checkNetworkForOrigin(
    resolveNetwork(config, options.network),
    config.tokenServiceUrl ?? undefined
  );
  if (!networkCheck.ok) return networkCheck.message;

  const setup = checkCompressBlockchainPreflight(
    { timestamp: kind === "timestamp", tokenize: kind === "token", recipientEmails: false },
    config,
    auth,
    ability
  );
  if (setup) return setup;

  if (kind === "timestamp" && !options.recipientEmail?.trim() && !config.recipientEmail?.trim()) {
    return "Verified recipient email required for timestamps. Run neozip-connect verify, reload MCP, or pass options.recipientEmail.";
  }
  return null;
}

/** Rewrite library wording that refers to API options the MCP does not expose. */
function friendlyProofError(err: unknown): Error {
  const message = err instanceof Error ? err.message : String(err);
  if (/already has a TIMESTAMP\/TOKEN proof/i.test(message)) {
    return new Error(
      "Archive already has a timestamp or token bound to this Merkle root; stamping again would replace it."
    );
  }
  return err instanceof Error ? err : new Error(message);
}

/** Submit the archive's Merkle root to the Token Service (writes META-INF/TS-SUBMIT.NZIP). */
export async function timestampPrunedArchive(
  archivePath: string,
  config: NeoZipMcpConfig,
  options: PrunedProofOptions = {}
): Promise<PrunedProofResult> {
  const email = (options.recipientEmail || config.recipientEmail || "").trim();
  if (!email) {
    throw new Error(
      "Recipient email required for timestamped archives. Run neozip-connect to verify your email, or pass options.recipientEmail."
    );
  }
  const network = resolveNetwork(config, options.network);
  const serverUrl = options.serverUrl || config.tokenServiceUrl || undefined;
  try {
    const res = await stampPrunedArchive(archivePath, {
      email,
      serverUrl,
      network,
      chainId: getChainIdByName(network) ?? undefined,
      merkleRoot: options.merkleRoot,
      debug: config.debug,
    });
    const meta = res.sidecar.metadata as { status?: string; batchId?: string | null };
    return {
      kind: "timestamp",
      merkleRoot: res.merkleRoot,
      network,
      sidecar: res.sidecar.name,
      status: meta?.status ?? undefined,
      batchId: meta?.batchId ?? undefined,
    };
  } catch (err) {
    throw friendlyProofError(err);
  }
}

interface ExistingToken {
  tokenId: string | number;
  tokenData?: { transactionHash?: string };
}

/** A token the wallet already owns for `merkleRoot`, if any. */
async function findOwnedToken(
  merkleRoot: string,
  network: string,
  walletKey: string,
  debug: boolean
): Promise<ExistingToken | undefined> {
  const minter = new ZipkitMinter(merkleRoot, { network, walletPrivateKey: walletKey, debug });
  try {
    const duplicates = await minter.checkForDuplicates();
    if (!duplicates.hasExistingTokens) return undefined;
    return duplicates.userOwnedTokens[0] as ExistingToken | undefined;
  } finally {
    minter.destroy();
  }
}

/**
 * Tokenize the archive's Merkle root (writes META-INF/TOKEN.NZIP). Like `neozip -b`, a token
 * the wallet already owns for the same root is attached unless `tokenMode` is `mint`;
 * otherwise a new one is minted from the wallet.
 */
export async function tokenizePrunedArchive(
  archivePath: string,
  auth: AuthGuard,
  config: NeoZipMcpConfig,
  options: PrunedProofOptions = {}
): Promise<PrunedProofResult> {
  const walletKey = auth.requireWalletKey();
  const network = resolveNetwork(config, options.network);
  const merkleRoot = options.merkleRoot ?? (await pruneMerkleRoot(archivePath)).root;
  if (!merkleRoot) throw new Error("The archive has no content entries to bind a token to.");

  if (options.tokenMode !== "mint") {
    const existing = await findOwnedToken(merkleRoot, network, walletKey, config.debug);
    if (existing) {
      const chainId = getChainIdByName(network);
      const contract = chainId == null ? null : getContractConfig(chainId);
      if (!contract) throw new Error(`No contract configuration for network ${network}`);
      const sidecar = buildTokenSidecar({
        contractVersion: (contract as { version?: string }).version ?? "unknown",
        tokenId: existing.tokenId,
        contractAddress: contract.address,
        network: contract.network,
        networkChainId: contract.chainId,
        transactionHash: existing.tokenData?.transactionHash || "",
        merkleRoot,
        // Fixed so attaching the same existing token gives the same sidecar each time (as in `neozip -b`).
        mintedAt: "2025-01-01T00:00:00.000Z",
      } as TokenMetadata);
      writeProofSidecars(archivePath, { add: [sidecar] });
      return {
        kind: "token",
        merkleRoot,
        network,
        sidecar: sidecar.name,
        tokenId: String(existing.tokenId),
        transactionHash: existing.tokenData?.transactionHash || undefined,
        reusedToken: true,
      };
    }
  }

  const restoreStdout = suppressMinterStdoutProgress();
  try {
    const res = await mintPrunedArchive(archivePath, {
      walletPrivateKey: walletKey,
      network,
      merkleRoot,
      debug: config.debug,
    });
    const tokenId = (res.metadata as { tokenId?: string | number } | undefined)?.tokenId;
    return {
      kind: "token",
      merkleRoot: res.merkleRoot,
      network,
      sidecar: res.sidecar.name,
      tokenId: tokenId === undefined ? undefined : String(tokenId),
      transactionHash: res.mintingResult?.transactionHash,
    };
  } finally {
    restoreStdout();
  }
}

/** Which Token Service proofs an archive carries (offline, no Merkle work). */
export function readPrunedSidecars(archivePath: string) {
  return readSidecarsFromPath(archivePath);
}

/** Copy `inputPath` to `outputPath`; false when they are the same file (work happens in place). */
function prepareOutput(inputPath: string, outputPath: string): boolean {
  if (fs.existsSync(outputPath) && fs.realpathSync(outputPath) === fs.realpathSync(inputPath)) {
    return false;
  }
  fs.copyFileSync(inputPath, outputPath);
  return true;
}

export interface UpgradePrunedResult {
  /** `confirmed` wrote `outputPath`; the others left no output. */
  status: "confirmed" | "pending" | "already-confirmed" | "none";
  outputPath?: string;
  merkleRoot?: string;
  transactionHash?: string;
  network?: string;
  blockNumber?: number;
  tokenId?: string;
}

/**
 * Replace META-INF/TS-SUBMIT.NZIP with META-INF/TIMESTAMP.NZIP once the Token Service batch is
 * confirmed. Works on a copy at `outputPath` and leaves the input alone; the copy is removed
 * unless the upgrade succeeds.
 */
export async function upgradePrunedZip(
  inputPath: string,
  outputPath: string,
  config: NeoZipMcpConfig,
  options: { serverUrl?: string; wait?: boolean } = {}
): Promise<UpgradePrunedResult> {
  const sidecars = readSidecarsFromPath(inputPath);
  if (!sidecars.submit) {
    return { status: sidecars.timestamp || sidecars.token ? "already-confirmed" : "none" };
  }
  if (sidecars.timestamp) return { status: "already-confirmed" };

  const copied = prepareOutput(inputPath, outputPath);
  try {
    const res = await upgradePrunedTimestamp(outputPath, {
      wait: options.wait,
      serverUrl: options.serverUrl || config.tokenServiceUrl || sidecars.submit.serverUrl || undefined,
      debug: config.debug,
    });
    if (res.status !== "confirmed") {
      if (copied) fs.rmSync(outputPath, { force: true });
      return { status: res.status === "pending" ? "pending" : res.status, merkleRoot: res.merkleRoot };
    }
    const meta = (res.sidecar?.metadata ?? {}) as {
      transactionHash?: string;
      network?: string;
      blockNumber?: number;
      tokenId?: string;
    };
    return {
      status: "confirmed",
      outputPath,
      merkleRoot: res.merkleRoot,
      transactionHash: meta.transactionHash,
      network: meta.network,
      blockNumber: meta.blockNumber,
      tokenId: meta.tokenId === undefined ? undefined : String(meta.tokenId),
    };
  } catch (err) {
    if (copied) fs.rmSync(outputPath, { force: true });
    throw err;
  }
}

export interface MintPrunedResult {
  outputPath: string;
  merkleRoot: string;
  tokenId: string;
  transactionHash?: string;
  blockNumber?: number;
  network: string;
  contractAddress: string;
  alreadyMinted: boolean;
}

/**
 * Mint a TimestampProofNFT from a confirmed META-INF/TIMESTAMP.NZIP and add META-INF/TOKEN.NZIP.
 * Works on a copy at `outputPath` and leaves the input alone; the copy is removed on failure.
 */
export async function mintPrunedZip(
  inputPath: string,
  outputPath: string,
  auth: AuthGuard,
  config: NeoZipMcpConfig,
  options: { network?: string } = {}
): Promise<MintPrunedResult> {
  const walletKey = auth.requireWalletKey();
  const sidecars = readSidecarsFromPath(inputPath);
  const serverUrl = sidecars.timestamp?.serverUrl || config.tokenServiceUrl || undefined;
  const copied = prepareOutput(inputPath, outputPath);
  const restoreStdout = suppressMinterStdoutProgress();
  try {
    const res = await mintPrunedTimestampProof(outputPath, {
      walletPrivateKey: walletKey,
      accessToken: readActiveConnectionSecrets()?.accessToken?.trim() || undefined,
      network: resolveNetwork(config, options.network),
      serverUrl,
      debug: config.debug,
    });
    return {
      outputPath,
      merkleRoot: res.merkleRoot,
      tokenId: String(res.tokenId),
      transactionHash: res.alreadyMinted ? undefined : res.transactionHash || undefined,
      blockNumber: res.blockNumber > 0 ? res.blockNumber : undefined,
      network: res.metadata.network,
      contractAddress: res.metadata.contractAddress,
      alreadyMinted: res.alreadyMinted,
    };
  } catch (err) {
    if (copied) fs.rmSync(outputPath, { force: true });
    throw err;
  } finally {
    restoreStdout();
  }
}
