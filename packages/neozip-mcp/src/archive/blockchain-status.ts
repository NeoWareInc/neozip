import { TOKENIZED_METADATA, ZipkitVerifier } from "neozip-blockchain";
import type { VerifyArchiveResult } from "neozip-blockchain/archive";
import {
  findMetadataEntry,
  verifyTimestamp,
  verifyTimestampedZip,
} from "neozip-blockchain/token-service";
import { getPruneContext } from "../prune/detect.js";
import { verifyPrunedProofs } from "../prune/proofs.js";
import { extractEntryToBuffer } from "./extract-entry-buffer.js";
import { findTokenMetadataEntry } from "./metadata-paths.js";
import { hasRecipientAccessMetadata } from "./recipient-access.js";
import { computeMerkleRoot, matchDeclaredMerkleRoot } from "./merkle.js";
import { enrichTimestampMetadata } from "./timestamp-network.js";
import { ensureTokenServiceConfigured } from "../token-service/require-configured.js";
import type { NeoZipMcpConfig } from "../types/index.js";

export { isMetadataEntryPath } from "./metadata-paths.js";

export type ArchiveKind =
  | "plain"
  | "recipient-encrypted"
  | "timestamped-pending"
  | "timestamped-confirmed"
  | "tokenized";

export interface BlockchainVerification {
  kind: ArchiveKind;
  metadataEntry?: string;
  status: "not_applicable" | "pending" | "verified" | "failed" | "error";
  verifiedOnChain: boolean;
  message: string;
  merkleRoot?: string;
  digest?: string;
  batchId?: string;
  tokenId?: string;
  transactionHash?: string;
  network?: string;
  blockNumber?: number;
}

/** Pending TS-SUBMIT archives require live Token Service checks; upgrade for standalone verification. */
export function timestampUpgradeWarningLines(): string[] {
  return [
    "WARNING: Archive has not been upgraded to META-INF/TIMESTAMP.NZIP.",
    "Blockchain verification depends on the NeoZip Token Service and cannot be verified independently.",
    "Run upgrade_timestamped once the batch is confirmed on-chain.",
  ];
}

/** Shown when the digest is queued at Token Service and not yet on-chain. */
export function timestampQueuedWarningLines(): string[] {
  return [
    "The digest has been submitted to NeoZip Token Service and is queued.",
    "The service will submit the batch to the blockchain; until then the timestamp stays pending.",
  ];
}

function isTimestampArchiveKind(kind: ArchiveKind): boolean {
  return kind === "timestamped-pending" || kind === "timestamped-confirmed";
}

export function formatBlockchainVerificationSummary(
  verification: BlockchainVerification
): string | null {
  if (verification.kind === "plain") return null;

  if (verification.status === "failed" || verification.status === "error") {
    return "Blockchain verification check: FAILED";
  }

  if (verification.verifiedOnChain) {
    if (verification.kind === "timestamped-pending") {
      return "Blockchain verification check: VERIFIED (via Token Service only — not independently verifiable)";
    }
    return "Blockchain verification check: VERIFIED";
  }

  return "Blockchain verification check: PENDING";
}


export function detectArchiveKind(entries: any[]): ArchiveKind {
  if (findTokenMetadataEntry(entries)) return "tokenized";

  const metadata = findMetadataEntry(entries);
  if (metadata?.type === "confirmed") return "timestamped-confirmed";
  if (metadata?.type === "pending") return "timestamped-pending";

  if (hasRecipientAccessMetadata(entries)) return "recipient-encrypted";

  return "plain";
}

function buildServiceOptions(config: NeoZipMcpConfig) {
  return config.tokenServiceUrl
    ? { serverUrl: config.tokenServiceUrl, debug: config.debug }
    : { debug: config.debug };
}

type ProofFields = {
  network?: string;
  batchId?: string | null;
  tokenId?: string | number | null;
  transactionHash?: string | null;
  blockNumber?: number | null;
};

function pickProofFields(...sources: unknown[]): ProofFields {
  const out: ProofFields = {};
  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    const s = source as ProofFields;
    out.network ??= s.network || undefined;
    out.batchId ??= s.batchId || undefined;
    out.tokenId ??= s.tokenId ?? undefined;
    out.transactionHash ??= s.transactionHash || undefined;
    out.blockNumber ??= s.blockNumber ?? undefined;
  }
  return out;
}

/**
 * Translate a neozip-prune/blockchain proof check (verifyArchive result) into the status
 * shape the other tools report. `kind` comes from the archive's metadata entries.
 */
export function mapPrunedVerification(
  kind: ArchiveKind,
  result: VerifyArchiveResult,
  metadataEntry: string | undefined,
  merkleRoot?: string
): BlockchainVerification {
  const details = (result.details ?? {}) as {
    metadata?: unknown;
    online?: unknown;
    onlineError?: string;
    verification?: { message?: string; verificationDetails?: unknown };
    error?: string;
  };
  const root = result.merkle.root ?? merkleRoot ?? undefined;
  const fields = pickProofFields(
    details.metadata,
    details.online,
    details.verification?.verificationDetails
  );
  const base = {
    kind,
    metadataEntry,
    merkleRoot: root,
    network: fields.network,
    batchId: fields.batchId ?? undefined,
    tokenId: fields.tokenId == null ? undefined : String(fields.tokenId),
    transactionHash: fields.transactionHash ?? undefined,
    blockNumber: fields.blockNumber ?? undefined,
  };
  const fail = (
    status: BlockchainVerification["status"],
    message: string
  ): BlockchainVerification => ({
    ...base,
    status,
    verifiedOnChain: false,
    message,
  });
  const verified = (message: string): BlockchainVerification => ({
    ...base,
    status: "verified",
    verifiedOnChain: true,
    message,
  });

  switch (result.status) {
    case "none":
      return fail("not_applicable", "No timestamp or token metadata in archive.");
    case "merkle-mismatch":
      return fail(
        "failed",
        "Proof does not match the archive content (Merkle root changed). The proof is invalid for these files."
      );
    case "integrity-error":
      return fail(
        "error",
        `Archive content is damaged, so the Merkle root could not be calculated${details.error ? `: ${details.error}` : "."}`
      );
    case "pending":
      return fail(
        "pending",
        details.onlineError
          ? `Timestamp queued; Token Service not reachable (${details.onlineError}).`
          : "The digest has been submitted to NeoZip Token Service and is queued."
      );
    case "upgradable":
      return verified(
        "Timestamp batch is confirmed on-chain. Run upgrade_timestamped to embed the proof."
      );
    case "confirmed":
      return verified("Timestamp verified on blockchain.");
    case "confirmed-offline":
      return fail(
        "pending",
        details.onlineError
          ? `Timestamp proof is valid locally, but the Token Service could not be reached (${details.onlineError}).`
          : "Timestamp proof is valid locally; the Token Service was not asked."
      );
    case "unconfirmed":
      return fail(
        "failed",
        "Timestamp proof is valid locally, but the Token Service does not confirm it."
      );
    case "invalid-proof":
      return fail("failed", "Timestamp Merkle proof does not verify.");
    case "incomplete-proof":
      return fail("error", "Timestamp metadata lacks the Merkle proof fields.");
    case "token-unverified":
      return fail(
        "pending",
        "Token is bound to the archive content; the chain was not checked."
      );
    case "token-valid":
      return verified(details.verification?.message || "Token verified on-chain.");
    case "token-invalid":
      return fail(
        "failed",
        details.verification?.message || details.error || "Token verification failed."
      );
    default:
      return fail("error", `Unknown proof status: ${String(result.status)}`);
  }
}

/** Proof check for a pruned archive: neozip-prune rebuilds the content to bind the Merkle root. */
export async function verifyPrunedBlockchain(
  archivePath: string,
  kind: ArchiveKind,
  entries: any[],
  config: NeoZipMcpConfig,
  options: { online?: boolean; merkleRoot?: string } = {}
): Promise<BlockchainVerification> {
  const metadataEntry =
    kind === "tokenized"
      ? TOKENIZED_METADATA
      : (() => {
          const found = findMetadataEntry(entries);
          return found?.entry.filename || found?.entry.fileName;
        })();
  try {
    const result = await verifyPrunedProofs(archivePath, {
      online: options.online ?? true,
      merkleRoot: options.merkleRoot,
      serverUrl: config.tokenServiceUrl ?? undefined,
      debug: config.debug,
    });
    return mapPrunedVerification(kind, result, metadataEntry, options.merkleRoot);
  } catch (err) {
    return {
      kind,
      metadataEntry,
      status: "error",
      verifiedOnChain: false,
      message: err instanceof Error ? err.message : String(err),
      merkleRoot: options.merkleRoot,
    };
  }
}

export async function verifyArchiveBlockchain(
  zip: any,
  entries: any[],
  config: NeoZipMcpConfig
): Promise<BlockchainVerification> {
  const kind = detectArchiveKind(entries);
  const merkleRoot = (await computeMerkleRoot(zip)) ?? undefined;

  if (kind === "plain" || kind === "recipient-encrypted") {
    return {
      kind,
      status: "not_applicable",
      verifiedOnChain: false,
      message:
        kind === "recipient-encrypted"
          ? "Recipient-encrypted archive (META-INF/ACCESS.NZIP). Blockchain metadata not applicable."
          : "No timestamp or token metadata in archive.",
      merkleRoot,
    };
  }

  if (isTimestampArchiveKind(kind)) {
    const tsErr = await ensureTokenServiceConfigured(
      "Blockchain verification for timestamped archives",
      config
    );
    if (tsErr) {
      return {
        kind,
        status: "error",
        verifiedOnChain: false,
        message: tsErr,
        merkleRoot,
      };
    }
  }

  const prune = getPruneContext(zip);
  if (prune) {
    return verifyPrunedBlockchain(prune.archivePath, kind, entries, config, {
      merkleRoot,
    });
  }

  if (kind === "tokenized") {
    const tokenEntry = findTokenMetadataEntry(entries);
    if (!tokenEntry) {
      return {
        kind,
        status: "error",
        verifiedOnChain: false,
        message: "Token metadata entry missing.",
        merkleRoot,
      };
    }

    const tokenBuffer = await extractEntryToBuffer(zip, tokenEntry);
    const verifier = new ZipkitVerifier({ debug: config.debug });
    const metadataResult = await verifier.extractTokenMetadata(tokenBuffer);
    if (!metadataResult?.success || !metadataResult.metadata) {
      return {
        kind,
        metadataEntry: TOKENIZED_METADATA,
        status: "error",
        verifiedOnChain: false,
        message: "Failed to parse token metadata.",
        merkleRoot,
      };
    }

    const declared =
      (metadataResult.metadata as { merkleRoot?: string })?.merkleRoot ||
      merkleRoot;
    const matched = declared
      ? await matchDeclaredMerkleRoot(zip, declared)
      : null;
    const calculatedMerkleRoot = matched?.root ?? merkleRoot ?? null;

    const verificationResult = await verifier.verifyToken(
      metadataResult.metadata,
      calculatedMerkleRoot,
      { debug: config.debug }
    );

    const details = verificationResult.verificationDetails as
      | {
          tokenId?: string;
          network?: string;
          transactionHash?: string;
        }
      | undefined;

    const verified = Boolean(verificationResult.success);
    return {
      kind,
      metadataEntry: TOKENIZED_METADATA,
      status: verified ? "verified" : "failed",
      verifiedOnChain: verified,
      message: verificationResult.message || (verified ? "Token verified on-chain." : "Token verification failed."),
      merkleRoot: calculatedMerkleRoot ?? merkleRoot,
      tokenId: details?.tokenId,
      transactionHash: details?.transactionHash,
      network: details?.network,
    };
  }

  const metadata = findMetadataEntry(entries)!;
  const metadataPath = metadata.entry.filename || metadata.entry.fileName;

  let result = await verifyTimestampedZip(zip, buildServiceOptions(config));

  const verifyFromEmbeddedMetadata = async (): Promise<
    Awaited<ReturnType<typeof verifyTimestamp>> | BlockchainVerification
  > => {
    const metadataBuffer = await extractEntryToBuffer(zip, metadata.entry);
    const timestampData = JSON.parse(metadataBuffer.toString("utf-8")) as Record<
      string,
      unknown
    >;
    const enriched = enrichTimestampMetadata(timestampData, config.network);
    const digest =
      (enriched.digest as string | undefined) ||
      (enriched.merkleRoot as string | undefined) ||
      merkleRoot;
    if (
      digest &&
      merkleRoot &&
      digest.toLowerCase() !== merkleRoot.toLowerCase()
    ) {
      return {
        kind,
        metadataEntry: metadataPath,
        status: "error",
        verifiedOnChain: false,
        message: "Timestamp digest does not match archive merkle root.",
        merkleRoot,
        digest,
      };
    }
    return verifyTimestamp(
      (merkleRoot || digest)!,
      enriched as unknown as Parameters<typeof verifyTimestamp>[1],
      buildServiceOptions(config)
    );
  };

  const needsMetadataFallback =
    result.status === "error" &&
    (result.message?.includes("extract") ||
      result.message?.includes("Validation error") ||
      result.message?.includes("Digest not found"));

  if (needsMetadataFallback) {
    try {
      const fallbackResult = await verifyFromEmbeddedMetadata();
      if ("verifiedOnChain" in fallbackResult) {
        return fallbackResult;
      }
      result = fallbackResult;
    } catch (err) {
      return {
        kind,
        metadataEntry: metadataPath,
        status: "error",
        verifiedOnChain: false,
        message:
          err instanceof Error
            ? err.message
            : "Failed to extract timestamp metadata.",
        merkleRoot,
      };
    }
  }

  if (result.status === "none") {
    return {
      kind,
      metadataEntry: metadataPath,
      status: "error",
      verifiedOnChain: false,
      message: result.message || "Timestamp metadata not readable.",
      merkleRoot,
    };
  }

  if (result.status === "error") {
    return {
      kind,
      metadataEntry: metadataPath,
      status: "error",
      verifiedOnChain: false,
      message: result.message || "Timestamp verification error.",
      merkleRoot,
    };
  }

  if (result.status === "valid" && result.verified) {
    return {
      kind,
      metadataEntry: metadataPath,
      status: "verified",
      verifiedOnChain: true,
      message: "Timestamp verified on blockchain.",
      merkleRoot: result.digest || merkleRoot,
      digest: result.digest,
      batchId: (result as { batchId?: string }).batchId,
      tokenId: result.tokenId,
      transactionHash: result.transactionHash,
      network: result.network,
      blockNumber: result.blockNumber,
    };
  }

  return {
    kind,
    metadataEntry: metadataPath,
    status: "pending",
    verifiedOnChain: false,
    message:
      result.message ||
      "The digest has been submitted to NeoZip Token Service and is queued.",
    merkleRoot: result.digest || merkleRoot,
    digest: result.digest,
  };
}

export function formatBlockchainVerification(
  verification: BlockchainVerification
): string[] {
  const lines: string[] = [];
  lines.push("");
  lines.push("Blockchain verification:");

  if (verification.kind === "plain") {
    lines.push("  Archive type: plain (no timestamp/token metadata)");
    lines.push(`  Status: ${verification.status}`);
    return lines;
  }

  const kindLabel =
    verification.kind === "tokenized"
      ? "tokenized"
      : verification.kind === "timestamped-confirmed"
        ? "timestamped (confirmed)"
        : "timestamped (pending submission metadata)";

  lines.push(`  Archive type: ${kindLabel}`);
  if (verification.metadataEntry) {
    lines.push(`  Metadata entry: ${verification.metadataEntry}`);
  }
  if (verification.merkleRoot) {
    lines.push(`  Merkle root: ${verification.merkleRoot}`);
  }

  switch (verification.status) {
    case "verified":
      lines.push("  On-chain status: VERIFIED");
      break;
    case "pending":
      lines.push("  On-chain status: PENDING");
      break;
    case "failed":
      lines.push("  On-chain status: FAILED");
      break;
    case "error":
      lines.push("  On-chain status: ERROR");
      break;
    default:
      lines.push(`  On-chain status: ${verification.status}`);
  }

  lines.push(`  ${verification.message}`);

  if (verification.tokenId) lines.push(`  Token ID: ${verification.tokenId}`);
  if (verification.transactionHash) {
    lines.push(`  Transaction: ${verification.transactionHash}`);
  }
  if (verification.network) lines.push(`  Network: ${verification.network}`);
  if (verification.batchId) lines.push(`  Batch ID: ${verification.batchId}`);
  if (verification.blockNumber != null) {
    lines.push(`  Block: ${verification.blockNumber}`);
  }

  if (
    verification.kind === "timestamped-pending" &&
    verification.status !== "pending"
  ) {
    lines.push("");
    for (const warningLine of timestampUpgradeWarningLines()) {
      lines.push(`  ${warningLine}`);
    }
  }

  if (verification.status === "pending" && isTimestampArchiveKind(verification.kind)) {
    lines.push("");
    for (const warningLine of timestampQueuedWarningLines()) {
      lines.push(`  ${warningLine}`);
    }
  }

  return lines;
}
