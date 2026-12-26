import { z } from "zod";
import { closeArchive, openArchive } from "../archive/open-archive.js";
import { extractEntryToBuffer } from "../archive/extract-entry-buffer.js";
import { findTokenMetadataEntry } from "../archive/metadata-paths.js";
import { computeMerkleRoot, matchDeclaredMerkleRoot } from "../archive/merkle.js";
import {
  detectArchiveKind,
  formatBlockchainVerification,
  verifyArchiveBlockchain,
} from "../archive/blockchain-status.js";
import { getPruneContext } from "../prune/detect.js";
import * as neoBlockchainNs from "neozip-blockchain";
const neoBlockchain = neoBlockchainNs as any;
const { ZipkitVerifier } = neoBlockchain as any;
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const verifyParameters = z.object({
  input: z.string(),
  options: z
    .object({
      password: z.string().optional(),
      network: z.string().optional(),
      skipHash: z.boolean().optional(),
    })
    .optional(),
});

export async function executeVerify(
  args: z.infer<typeof verifyParameters>,
  sandbox: PathSandbox,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig
): Promise<ToolResult> {
  try {
    const result = await resourceLimiter.withTimeout(async () => {
      const opened = await openArchive(
        args.input,
        sandbox,
        resourceLimiter,
        config,
        { password: args.options?.password }
      );
      try {
        const { archivePath, zip, entries } = opened;

        if (getPruneContext(zip)) {
          // Pruned archive: neozip-prune rebuilds the files to bind the proof to its Merkle root.
          const kind = detectArchiveKind(entries);
          if (kind === "plain" || kind === "recipient-encrypted") {
            return "No token or timestamp metadata (TOKEN.NZIP / TS-SUBMIT.NZIP / TIMESTAMP.NZIP) found in this pruned archive. It has not been tokenized or timestamped.";
          }
          const blockchain = await verifyArchiveBlockchain(zip, entries, config);
          const label = blockchain.verifiedOnChain
            ? "VERIFIED"
            : blockchain.status === "pending"
              ? "PENDING"
              : "FAILED";
          return [
            `Verification: ${archivePath}`,
            "Pruned archive (META-INF/PRUNE.NZIP): Merkle root calculated from the rebuilt files",
            `Status: ${label}`,
            ...formatBlockchainVerification(blockchain),
          ].join("\n");
        }

        const tokenEntry = findTokenMetadataEntry(entries);
        if (!tokenEntry) {
          return "No token metadata (TOKEN.NZIP) found in archive. This ZIP has not been tokenized.";
        }

        const tokenBuffer = await extractEntryToBuffer(zip, tokenEntry);
        if (!tokenBuffer) {
          return "Failed to extract token metadata from archive.";
        }

        const verifier = new ZipkitVerifier({
          debug: false,
          skipHash: args.options?.skipHash,
        });
        const metadataResult = await verifier.extractTokenMetadata(tokenBuffer);
        if (!metadataResult || !metadataResult.success || !metadataResult.metadata) {
          return "Failed to parse token metadata.";
        }

        const declared =
          (metadataResult.metadata as { merkleRoot?: string })?.merkleRoot;
        const matched = declared
          ? await matchDeclaredMerkleRoot(zip, declared)
          : null;
        const calculatedMerkleRoot =
          matched?.root ?? (await computeMerkleRoot(zip));

        const verificationResult = await verifier.verifyToken(
          metadataResult.metadata,
          calculatedMerkleRoot ?? null,
          { debug: false, skipHash: args.options?.skipHash }
        );

        const lines: string[] = [];
        lines.push(`Verification: ${archivePath}`);
        lines.push(
          `Status: ${verificationResult.success ? "VERIFIED" : "FAILED"}`
        );
        if (verificationResult.verificationDetails?.tokenId)
          lines.push(`Token ID: ${verificationResult.verificationDetails.tokenId}`);
        if (verificationResult.verificationDetails?.network)
          lines.push(`Network: ${verificationResult.verificationDetails.network}`);
        if (calculatedMerkleRoot)
          lines.push(`Calculated merkle root: ${calculatedMerkleRoot}`);
        if (verificationResult.message)
          lines.push(`Message: ${verificationResult.message}`);

        return lines.join("\n");
      } finally {
        await closeArchive(opened.zip);
      }
    }, "verify");

    return successResult(result);
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
