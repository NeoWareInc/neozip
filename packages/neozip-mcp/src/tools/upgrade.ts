import { z } from "zod";
import * as fs from "fs";
import * as path from "path";
import { upgradeTimestampArchive } from "../archive/embed-metadata.js";
import { readPruneManifest } from "../prune/detect.js";
import { readPrunedSidecars, upgradePrunedZip } from "../prune/proofs.js";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { ensureTokenServiceConfigured } from "../token-service/require-configured.js";
import { formatCaughtTokenServiceError } from "../connection/core.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const upgradeTimestampedParameters = z.object({
  input: z.string(),
  output: z.string().optional(),
  options: z
    .object({
      serverUrl: z.string().optional(),
      wait: z.boolean().optional(),
      overwrite: z.boolean().optional(),
    })
    .optional(),
});

export async function executeUpgradeTimestamped(
  args: z.infer<typeof upgradeTimestampedParameters>,
  sandbox: PathSandbox,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig
): Promise<ToolResult> {
  try {
    const inputPath = await sandbox.validatePath(args.input);
    await resourceLimiter.checkFileSize(inputPath);
    const pruned = readPruneManifest(inputPath) !== null;

    if (pruned) {
      // Cheap sidecar checks first: they need no Token Service access.
      const sidecars = readPrunedSidecars(inputPath);
      if (!sidecars.submit && !sidecars.timestamp && !sidecars.token) {
        return errorResult("No Token Service timestamp found in ZIP file.");
      }
      if (!sidecars.submit) {
        return errorResult("Timestamp is already confirmed. No upgrade needed.");
      }
    }

    const tsErr = await ensureTokenServiceConfigured("upgrade_timestamped", config);
    if (tsErr) return errorResult(tsErr);

    const overwrite = args.options?.overwrite ?? false;
    const outputPath = args.output
      ? await sandbox.validatePath(args.output, true)
      : inputPath.replace(/\.(nzip|zip)$/i, "-upgraded.$1");

    if (fs.existsSync(outputPath) && !overwrite) {
      return errorResult(
        `Output file ${outputPath} already exists. Set overwrite: true to overwrite.`
      );
    }

    if (pruned) {
      const upgraded = await resourceLimiter.withTimeout(
        () =>
          upgradePrunedZip(inputPath, outputPath, config, {
            serverUrl: args.options?.serverUrl,
            wait: args.options?.wait !== false,
          }),
        "upgrade_timestamped"
      );
      if (upgraded.status === "none") {
        return errorResult("No Token Service timestamp found in ZIP file.");
      }
      if (upgraded.status === "already-confirmed") {
        return errorResult("Timestamp is already confirmed. No upgrade needed.");
      }
      if (upgraded.status === "pending") {
        return errorResult(
          "Timestamp batch not yet confirmed. Try again later or set options.wait: true."
        );
      }

      const lines: string[] = [
        "Upgrade Timestamped archive completed (pruned archive).",
        `Input: ${inputPath}`,
        `Output: ${upgraded.outputPath}`,
        "Archive type: timestamped (META-INF/TIMESTAMP.NZIP embedded)",
      ];
      if (upgraded.merkleRoot) lines.push(`Merkle root: ${upgraded.merkleRoot}`);
      if (upgraded.transactionHash) lines.push(`Transaction: ${upgraded.transactionHash}`);
      if (upgraded.network) lines.push(`Network: ${upgraded.network}`);
      if (upgraded.blockNumber != null) lines.push(`Block: ${upgraded.blockNumber}`);
      if (upgraded.tokenId) lines.push(`Token ID: ${upgraded.tokenId}`);
      return successResult(lines.join("\n"));
    }

    const result = await resourceLimiter.withTimeout(async () => {
      const upgraded = await upgradeTimestampArchive(
        inputPath,
        outputPath,
        config,
        {
          serverUrl: args.options?.serverUrl,
          wait: args.options?.wait,
        }
      );

      const lines: string[] = [];
      lines.push("Upgrade Timestamped archive completed.");
      lines.push(`Input: ${upgraded.inputPath}`);
      lines.push(`Output: ${upgraded.outputPath}`);
      lines.push("Archive type: timestamped (META-INF/TIMESTAMP.NZIP embedded)");
      lines.push(`Merkle root: ${upgraded.merkleRoot}`);
      if (upgraded.transactionHash) {
        lines.push(`Transaction: ${upgraded.transactionHash}`);
      }
      if (upgraded.network) lines.push(`Network: ${upgraded.network}`);
      if (upgraded.blockNumber != null) {
        lines.push(`Block: ${upgraded.blockNumber}`);
      }
      if (upgraded.tokenId) lines.push(`Token ID: ${upgraded.tokenId}`);

      return lines.join("\n");
    }, "upgrade_timestamped");

    return successResult(result);
  } catch (err) {
    return errorResult(formatCaughtTokenServiceError(err, config.tokenServiceUrl));
  }
}
