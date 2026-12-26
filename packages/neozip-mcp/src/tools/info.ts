import { z } from "zod";
import * as fs from "fs";
import { closeArchive, openArchive } from "../archive/open-archive.js";
import {
  getEntryEncryptionLabel,
  isEntryEncrypted,
} from "../archive/encryption.js";
import { buildArchiveManifest, compressionMethodName } from "../archive/manifest.js";
import { getPruneContext, summarizePrune } from "../prune/detect.js";
import { computeMerkleRoot } from "../archive/merkle.js";
import {
  detectArchiveKind,
  verifyArchiveBlockchain,
} from "../archive/blockchain-status.js";
import { hasConfiguredIdentityKey } from "../connection/core.js";
import {
  parseRecipientAccessMetadata,
  recipientIdentitiesFromMetadata,
} from "../archive/recipient-access.js";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const infoParameters = z.object({
  input: z.string(),
  options: z
    .object({
      password: z.string().optional(),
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
  return `${v.toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

export async function executeInfo(
  args: z.infer<typeof infoParameters>,
  sandbox: PathSandbox,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig
): Promise<ToolResult> {
  try {
    const result = await resourceLimiter.withTimeout(async () => {
      const allowMetadataOnly =
        !args.options?.password && !hasConfiguredIdentityKey(config);

      const opened = await openArchive(
        args.input,
        sandbox,
        resourceLimiter,
        config,
        {
          password: args.options?.password,
          allowRecipientMetadataOnly: allowMetadataOnly,
        }
      );
      try {
        const { archivePath, zip, entries, recipientDecrypted } = opened;

        let recipientIdentities: string[] | undefined;
        if (detectArchiveKind(entries) === "recipient-encrypted") {
          const accessMeta = await parseRecipientAccessMetadata(zip, entries);
          if (accessMeta) {
            recipientIdentities = recipientIdentitiesFromMetadata(accessMeta);
          }
        }

        const stats = await fs.promises.stat(archivePath);
        const comment = zip.getZipComment?.() || "";
        const format = args.options?.format ?? "text";

        let encrypted = 0;
        const methods = new Set<string>();
        const encryptionSchemes = new Set<string>();

        for (const entry of entries) {
          const e = entry as any;
          if (isEntryEncrypted(e)) {
            encrypted++;
            const scheme = getEntryEncryptionLabel(e);
            if (scheme) encryptionSchemes.add(scheme);
          }
          methods.add(compressionMethodName(e.cmpMethod ?? -1));
        }

        const merkleRoot = await computeMerkleRoot(zip);
        const pruneCtx = getPruneContext(zip);
        const prune = pruneCtx ? summarizePrune(pruneCtx) : undefined;
        const detectedKind = detectArchiveKind(entries);
        const archiveKind = prune && detectedKind === "plain" ? "pruned" : detectedKind;
        const blockchain = await verifyArchiveBlockchain(zip, entries, config);

        if (format === "json") {
          const manifest = buildArchiveManifest(archivePath, entries, {
            comment: comment || undefined,
            merkleRoot,
            encryptedEntryCount: encrypted,
            compressionMethods: [...methods],
            fileSize: stats.size,
            archiveKind,
            recipientEncrypted: archiveKind === "recipient-encrypted",
            recipientIdentities,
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

        let totalSize = 0;
        let totalCompressed = 0;
        for (const entry of entries) {
          const e = entry as any;
          totalSize += e.uncompressedSize || 0;
          totalCompressed += e.compressedSize || 0;
        }

        const ratio =
          totalSize > 0
            ? ((1 - totalCompressed / totalSize) * 100).toFixed(2)
            : "0";

        const lines: string[] = [];
        lines.push(`Archive: ${archivePath}`);
        lines.push(`File size: ${formatBytes(stats.size)}`);
        lines.push(`Total entries: ${entries.length}`);
        lines.push(`Total uncompressed: ${formatBytes(totalSize)}`);
        lines.push(`Total compressed: ${formatBytes(totalCompressed)}`);
        lines.push(`Compression ratio: ${ratio}%`);
        lines.push(`Compression methods: ${[...methods].join(", ")}`);
        if (encrypted > 0) {
          lines.push(`Encrypted entries: ${encrypted}`);
          if (encryptionSchemes.size > 0) {
            lines.push(
              `Encryption schemes: ${[...encryptionSchemes].join(", ")}`
            );
          }
        }
        if (comment) lines.push(`Comment: ${comment}`);
        if (merkleRoot) lines.push(`Merkle root: ${merkleRoot}`);
        if (prune) {
          lines.push(`Archive kind: pruned (META-INF/PRUNE.NZIP v${prune.version})`);
          lines.push(
            `Pruned: ${prune.prunedEntries} documents, ${prune.prunedItems} shared parts, ${formatBytes(prune.totalSize)} when rebuilt`
          );
          lines.push(prune.note);
          if (args.options?.password) {
            lines.push("Note: options.password is ignored for pruned archives (entries are not encrypted).");
          }
        }
        if (archiveKind === "recipient-encrypted") {
          lines.push(`Archive kind: ${archiveKind}`);
          if (recipientIdentities?.length) {
            lines.push(`Recipients: ${recipientIdentities.join(", ")}`);
          }
          if (!recipientDecrypted) {
            lines.push(
              "Decrypt: configure NEOZIP_IDENTITY_PRIVATE_KEY_HEX or NEOZIP_TOKEN_SERVICE_ACCESS_TOKEN + NEOZIP_WALLET_PASSKEY in MCP env."
            );
          }
        } else if (archiveKind !== "plain" && archiveKind !== "pruned") {
          lines.push(`Archive kind: ${archiveKind}`);
          lines.push(
            `Blockchain: ${blockchain.verifiedOnChain ? "VERIFIED" : blockchain.status.toUpperCase()} — ${blockchain.message}`
          );
        }

        return lines.join("\n");
      } finally {
        await closeArchive(opened.zip);
      }
    }, "info");

    return successResult(result);
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
