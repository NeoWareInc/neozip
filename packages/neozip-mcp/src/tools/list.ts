import { z } from "zod";
import { closeArchive, openArchive } from "../archive/open-archive.js";
import { buildArchiveManifest, compressionMethodName } from "../archive/manifest.js";
import { getPruneContext, summarizePrune } from "../prune/detect.js";
import { computeMerkleRoot } from "../archive/merkle.js";
import {
  detectArchiveKind,
  verifyArchiveBlockchain,
} from "../archive/blockchain-status.js";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const listParameters = z.object({
  input: z.string(),
  options: z
    .object({
      password: z.string().optional(),
      verbose: z.boolean().optional(),
      format: z.enum(["text", "json"]).optional(),
    })
    .optional(),
});

function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export async function executeList(
  args: z.infer<typeof listParameters>,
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

        const format = args.options?.format ?? "text";
        const comment = zip.getZipComment?.() || "";
        const pruneCtx = getPruneContext(zip);
        const prune = pruneCtx ? summarizePrune(pruneCtx) : undefined;
        const detectedKind = detectArchiveKind(entries);
        const archiveKind = prune && detectedKind === "plain" ? "pruned" : detectedKind;
        const merkleRoot = await computeMerkleRoot(zip);
        const blockchain = await verifyArchiveBlockchain(zip, entries, config);

        if (format === "json") {
          const manifest = buildArchiveManifest(archivePath, entries, {
            comment: comment || undefined,
            merkleRoot,
            archiveKind,
            blockchain: {
              kind: blockchain.kind,
              metadataEntry: blockchain.metadataEntry,
              status: blockchain.status,
              verifiedOnChain: blockchain.verifiedOnChain,
              message: blockchain.message,
              merkleRoot: blockchain.merkleRoot,
              digest: blockchain.digest,
              batchId: blockchain.batchId,
              tokenId: blockchain.tokenId,
              transactionHash: blockchain.transactionHash,
              network: blockchain.network,
              blockNumber: blockchain.blockNumber,
            },
            prune,
          });
          return JSON.stringify(manifest, null, 2);
        }

        const verbose = args.options?.verbose ?? false;

        const lines: string[] = [];
        lines.push(`Archive: ${archivePath}`);
        if (comment) lines.push(`Comment: ${comment}`);
        lines.push(`Total entries: ${entries.length}`);
        if (archiveKind !== "plain") {
          lines.push(`Archive kind: ${archiveKind}`);
        }
        lines.push("");

        if (verbose) {
          lines.push(
            "  Size       Compressed  Method       Date        Name"
          );
          lines.push(
            "  ---------  ----------  -----------  ----------  ----"
          );
        } else {
          lines.push("  Size       Name");
          lines.push("  ---------  ----");
        }

        let totalSize = 0;
        let totalCompressed = 0;

        for (const entry of entries) {
          const e = entry as any;
          totalSize += e.uncompressedSize || 0;
          totalCompressed += e.compressedSize || 0;

          if (verbose) {
            const method = compressionMethodName(e.cmpMethod ?? -1);
            const date = e.lastModDate
              ? new Date(e.lastModDate).toISOString().split("T")[0]
              : "unknown";
            const name = e.fileName || e.filename || "";
            lines.push(
              `  ${String(e.uncompressedSize || 0).padStart(9)}  ${String(e.compressedSize || 0).padStart(10)}  ${method.padEnd(11)}  ${date}  ${name}`
            );
          } else {
            const name = e.fileName || e.filename || "";
            lines.push(
              `  ${String(e.uncompressedSize || 0).padStart(9)}  ${name}`
            );
          }
        }

        lines.push("");
        lines.push(
          `Total: ${formatBytes(totalSize)} uncompressed, ${formatBytes(totalCompressed)} compressed`
        );
        if (totalSize > 0) {
          const ratio = ((1 - totalCompressed / totalSize) * 100).toFixed(1);
          lines.push(`Compression ratio: ${ratio}%`);
        }
        if (prune) lines.push(prune.note);
        if (archiveKind !== "plain" && archiveKind !== "pruned") {
          lines.push(
            `Blockchain: ${blockchain.verifiedOnChain ? "VERIFIED" : blockchain.status.toUpperCase()} — ${blockchain.message}`
          );
        }

        return lines.join("\n");
      } finally {
        await closeArchive(opened.zip);
      }
    }, "list");

    return successResult(result);
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
