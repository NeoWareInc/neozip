import { z } from "zod";
import { ZipkitNode } from "../neozipkit-node.js";
import { closeArchive } from "../archive/open-archive.js";
import { computeMerkleRoot } from "../archive/merkle.js";
import { embedTimestampMetadata } from "../archive/embed-metadata.js";
import { readPruneManifest } from "../prune/detect.js";
import { timestampPrunedArchive } from "../prune/proofs.js";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { ensureTokenServiceConfigured } from "../token-service/require-configured.js";
import { formatCaughtTokenServiceError } from "../connection/core.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const stampParameters = z.object({
  input: z.string(),
  options: z
    .object({
      recipientEmail: z.string().optional(),
      serverUrl: z.string().optional(),
    })
    .optional(),
});

export async function executeStamp(
  args: z.infer<typeof stampParameters>,
  sandbox: PathSandbox,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig
): Promise<ToolResult> {
  try {
    const inputPath = await sandbox.validatePath(args.input);
    await resourceLimiter.checkFileSize(inputPath);

    const tsErr = await ensureTokenServiceConfigured("stamp", config);
    if (tsErr) return errorResult(tsErr);

    if (readPruneManifest(inputPath)) {
      const stamped = await resourceLimiter.withTimeout(
        () =>
          timestampPrunedArchive(inputPath, config, {
            recipientEmail: args.options?.recipientEmail,
            serverUrl: args.options?.serverUrl,
          }),
        "stamp"
      );
      const lines: string[] = [
        "Token Service timestamp submitted and embedded in pruned archive (META-INF/TS-SUBMIT.NZIP appended in place).",
        `Merkle root: ${stamped.merkleRoot}`,
        `Network: ${stamped.network}`,
      ];
      if (stamped.status) lines.push(`Status: ${stamped.status}`);
      if (stamped.batchId) lines.push(`Batch ID: ${stamped.batchId}`);
      lines.push("Run upgrade_timestamped once the batch is confirmed on-chain.");
      return successResult(lines.join("\n"));
    }

    const result = await resourceLimiter.withTimeout(async () => {
      const zip = new ZipkitNode();
      try {
        await zip.loadZipFile(inputPath);
        const entries = zip.getDirectory() || [];
        resourceLimiter.checkEntryCount(entries.length);

        const merkleRoot = await computeMerkleRoot(zip);
        if (!merkleRoot) {
          return "Could not compute archive Merkle root (APPNOTE v1). Create the ZIP with compress (options.timestamp, options.tokenize, or useSHA256: true).";
        }

        const stampResult = await embedTimestampMetadata(inputPath, config, {
          recipientEmail: args.options?.recipientEmail,
          serverUrl: args.options?.serverUrl,
        });

        const lines: string[] = [];
        lines.push("Token Service timestamp submitted and embedded in archive.");
        lines.push(`Merkle root: ${stampResult.merkleRoot}`);
        if (stampResult.status) lines.push(`Status: ${stampResult.status}`);
        if (stampResult.batchId) lines.push(`Batch ID: ${stampResult.batchId}`);

        return lines.join("\n");
      } finally {
        await closeArchive(zip);
      }
    }, "stamp");

    return successResult(result);
  } catch (err) {
    return errorResult(formatCaughtTokenServiceError(err, config.tokenServiceUrl));
  }
}
