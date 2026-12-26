import type {
  MintDirectOptions,
  MintDirectResult,
  MintTimestampProofOptions,
  MintTimestampProofResult,
  StampArchiveOptions,
  StampArchiveResult,
  UpgradeTimestampOptions,
  UpgradeTimestampResult,
  VerifyArchiveOptions,
  VerifyArchiveResult,
} from 'neozip-blockchain/archive';
import { IntegrityError } from '../archive';
import { pruneMerkleRoot } from './merkle';
import { writeProofSidecars } from './sidecars';

const TS_SUBMIT = 'META-INF/TS-SUBMIT.NZIP';

/* neozip-blockchain is an optional peer: load it only when a proof flow runs. */
/* eslint-disable @typescript-eslint/no-require-imports */
function loadArchiveFlows(): typeof import('neozip-blockchain/archive') {
  return require('neozip-blockchain/archive');
}

function loadTokenService(): typeof import('neozip-blockchain/token-service') {
  return require('neozip-blockchain/token-service');
}

function loadSidecarBuilders(): typeof import('neozip-blockchain/sidecars') {
  return require('neozip-blockchain/sidecars');
}
/* eslint-enable @typescript-eslint/no-require-imports */

function normalizeRoot(root: string | null | undefined): string | null {
  if (typeof root !== 'string') return null;
  const hex = root.trim().replace(/^0x/i, '').toLowerCase();
  return /^[0-9a-f]{64}$/.test(hex) ? hex : null;
}

async function resolveRoot(archivePath: string, provided?: string): Promise<string> {
  if (provided !== undefined) {
    const root = normalizeRoot(provided);
    if (!root) throw new Error('merkleRoot must be a 64-character hex digest');
    return root;
  }
  const { root } = await pruneMerkleRoot(archivePath);
  if (!root) throw new Error('The archive has no content entries to bind a proof to');
  return root;
}

/**
 * Submit the archive's Merkle root to the Token Service and record the pending proof
 * as `META-INF/TS-SUBMIT.NZIP`. For pruned archives (and any other ZIP) the root is the
 * v1 root over the rebuilt bytes of every entry, calculated by streaming the archive,
 * and the sidecar is appended in place.
 *
 * Takes the options of neozip-blockchain's `stampArchive`. Pass `merkleRoot` when you
 * already hold it, to avoid a second rebuild of the archive.
 */
export async function stampPrunedArchive(
  archivePath: string,
  options: StampArchiveOptions
): Promise<StampArchiveResult> {
  const flows = loadArchiveFlows();
  const merkleRoot = await resolveRoot(archivePath, options.merkleRoot);
  const write = options.write !== false;
  if (write && options.force !== true) {
    let existing: ReturnType<typeof flows.readSidecarsFromPath> = {};
    try {
      existing = flows.readSidecarsFromPath(archivePath);
    } catch {
      existing = {};
    }
    const bound = [existing.timestamp?.digest, existing.token?.merkleRoot]
      .map((r) => normalizeRoot(r))
      .some((r) => r === merkleRoot);
    if (bound) {
      throw new Error(
        'Archive already has a TIMESTAMP/TOKEN proof for this Merkle root; pass force: true to re-stamp'
      );
    }
  }
  const result = await flows.stampArchive(archivePath, { ...options, merkleRoot, write: false });
  if (write) writeProofSidecars(archivePath, { add: [result.sidecar] });
  return { ...result, written: write };
}

/**
 * Mint a token for the archive's Merkle root straight from the wallet and record it as
 * `META-INF/TOKEN.NZIP`. The root is calculated the same way as for
 * {@link stampPrunedArchive}.
 *
 * Takes the options of neozip-blockchain's `mintDirect`.
 */
export async function mintPrunedArchive(
  archivePath: string,
  options: MintDirectOptions
): Promise<MintDirectResult> {
  const flows = loadArchiveFlows();
  const merkleRoot = await resolveRoot(archivePath, options.merkleRoot);
  const write = options.write !== false;
  const result = await flows.mintDirect(archivePath, { ...options, merkleRoot, write: false });
  if (write) writeProofSidecars(archivePath, { add: [result.sidecar] });
  return { ...result, written: write };
}

/**
 * Mint a TimestampProofNFT from a confirmed `META-INF/TIMESTAMP.NZIP` and record it as
 * `META-INF/TOKEN.NZIP`. The pending `TS-SUBMIT.NZIP` is dropped and `TIMESTAMP.NZIP`
 * stays.
 *
 * Takes the options of neozip-blockchain's `mintTimestampProof`.
 */
export async function mintPrunedTimestampProof(
  archivePath: string,
  options: MintTimestampProofOptions
): Promise<MintTimestampProofResult> {
  const flows = loadArchiveFlows();
  const merkleRoot = await resolveRoot(archivePath, options.merkleRoot);
  const write = options.write !== false;
  const result = await flows.mintTimestampProof(archivePath, {
    ...options,
    merkleRoot,
    write: false,
  });
  if (write) writeProofSidecars(archivePath, { add: [result.sidecar] });
  return { ...result, written: write };
}

/**
 * Upgrade `META-INF/TS-SUBMIT.NZIP` (pending) to `META-INF/TIMESTAMP.NZIP` (confirmed,
 * with a Merkle proof) once the Token Service batch is on-chain. Unless
 * `skipMerkleCheck` is set, the archive is rebuilt to check that its content still
 * matches the submitted digest.
 *
 * Takes the options of neozip-blockchain's `upgradeTimestamp`.
 */
export async function upgradePrunedTimestamp(
  archivePath: string,
  options: UpgradeTimestampOptions = {}
): Promise<UpgradeTimestampResult> {
  const flows = loadArchiveFlows();
  const tokenService = loadTokenService();
  const sidecars = loadSidecarBuilders();

  const found = flows.readSidecarsFromPath(archivePath);
  const submit = found.submit;
  if (!submit) {
    return { status: found.timestamp || found.token ? 'already-confirmed' : 'none' };
  }
  if (found.timestamp) {
    writeProofSidecars(archivePath, { remove: [TS_SUBMIT] });
    return { status: 'already-confirmed' };
  }

  const digest = normalizeRoot(submit.digest);
  if (!digest) throw new Error('TS-SUBMIT.NZIP has no valid digest');
  let merkleRoot = digest;
  if (!options.skipMerkleCheck) {
    merkleRoot = await resolveRoot(archivePath, options.merkleRoot);
    if (merkleRoot !== digest) {
      throw new Error(
        'TS-SUBMIT.NZIP does not match the archive content (Merkle root changed); re-stamp the archive'
      );
    }
  }

  const chainId = submit.chainId && submit.chainId > 0 ? submit.chainId : undefined;
  const batchId = submit.batchId ?? undefined;
  const helperOptions = { serverUrl: options.serverUrl ?? submit.serverUrl, debug: options.debug };
  const verified = options.wait
    ? await tokenService.pollForConfirmation(
        digest,
        chainId,
        batchId,
        options.timeoutMs ?? 300000,
        options.pollIntervalMs ?? 5000,
        helperOptions
      )
    : await tokenService.verifyDigest(digest, chainId, batchId, undefined, helperOptions);

  if (!verified || !verified.verified) {
    return { status: 'pending', merkleRoot, response: verified };
  }

  const metadata = {
    ...submit,
    status: 'confirmed',
    merkleProof: verified.merkleProof ?? submit.merkleProof,
    merkleRoot: verified.merkleRoot ?? submit.merkleRoot,
    transactionHash: verified.transactionHash ?? submit.transactionHash,
    blockNumber: verified.blockNumber ?? submit.blockNumber,
    timestamp: verified.timestamp ?? submit.timestamp,
    contractAddress: verified.contractAddress ?? submit.contractAddress,
    tokenId: verified.tokenId ?? submit.tokenId,
    confirmedAt: new Date().toISOString(),
  };
  const built = sidecars.buildTimestampSidecar(metadata);
  writeProofSidecars(archivePath, { add: [built] });
  return {
    status: 'confirmed',
    merkleRoot,
    sidecar: { ...built, metadata } as UpgradeTimestampResult['sidecar'],
    response: verified,
  };
}

/**
 * Verify the Token Service proofs an archive carries: which sidecar is present and whether
 * it is bound to the archive's current content. The content root is calculated by
 * rebuilding the archive as a stream (not at all when there is no sidecar). Damaged
 * content yields status `integrity-error` instead of an exception.
 *
 * Takes the options of neozip-blockchain's `verifyArchive`. Named differently from
 * `verifyPrunedArchive`, which only checks the rebuilt files.
 */
export async function verifyPrunedProofs(
  archivePath: string,
  options: VerifyArchiveOptions = {}
): Promise<VerifyArchiveResult> {
  const flows = loadArchiveFlows();
  const kind = flows.sidecarKind(flows.readSidecarsFromPath(archivePath));
  if (kind === 'none') return { kind, merkle: { match: false }, status: 'none' };

  let merkleRoot: string;
  try {
    merkleRoot = await resolveRoot(archivePath, options.merkleRoot);
  } catch (err) {
    if (err instanceof IntegrityError) {
      return {
        kind,
        merkle: { match: false, root: null },
        status: 'integrity-error',
        details: { error: err.message },
      };
    }
    throw err;
  }
  return flows.verifyArchive(archivePath, { ...options, merkleRoot });
}
