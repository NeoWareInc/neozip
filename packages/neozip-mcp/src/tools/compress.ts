import { z } from "zod";
import * as fs from "fs";
import * as path from "path";
import { encryptForRecipients } from "neozip-blockchain/encryption";
import type { ResolvedIdentity } from "neozip-blockchain/identity";
import { ZipkitNode } from "../neozipkit-node.js";
import {
  lookupRecipientByEmail,
  resolveRecipientsFromEmails,
} from "../connection/core.js";
import { ACCESS_NZIP_PATH } from "../archive/recipient-access.js";
import {
  embedTimestampMetadata,
  embedTokenMetadata,
} from "../archive/embed-metadata.js";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { AuthGuard } from "../security/auth.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import {
  resolveEncryptionOptions,
  encryptionMethodDisplayName,
  type PasswordEncryptionMethod,
} from "../archive/encryption.js";
import { assertNativeZstdAvailable } from "../archive/native-zstd.js";
import { requireAccountReady } from "../connection/core.js";
import { checkCompressBlockchainPreflight } from "../connection/setup-guidance.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const compressParameters = z.object({
  input: z.union([z.string(), z.array(z.string())]),
  output: z.string(),
  options: z
    .object({
      level: z.number().min(0).max(9).optional(),
      method: z.enum(["deflate", "zstd", "store"]).optional().default("zstd"),
      password: z.string().optional(),
      encryptionMethod: z
        .enum(["zipcrypto", "aes256", "neo-aes256"])
        .optional(),
      /** @deprecated Prefer encryptionMethod: 1=zipcrypto, 2=aes256, 3=neo-aes256 */
      encryptionStrength: z
        .union([z.literal(1), z.literal(2), z.literal(3)])
        .optional(),
      /** Explicit SHA-256 per-entry hashes. Auto-enabled when timestamp or tokenize is true. */
      useSHA256: z.boolean().optional(),
      /** Embed META-INF/TS-SUBMIT.NZIP via NeoZip Token Service (requires verified recipient email). Mutually exclusive with tokenize. */
      timestamp: z.boolean().optional(),
      /** Mint on-chain and embed META-INF/TOKEN.NZIP (requires wallet). Mutually exclusive with timestamp; supersedes the timestamp-only path. */
      tokenize: z.boolean().optional(),
      recipientEmail: z.string().optional(),
      /** Token Service emails; creates META-INF/ACCESS.NZIP (public-key encryption). */
      recipientEmails: z.array(z.string().email()).min(1).optional(),
      /** When true, add the neozip-connect profile email / options.recipientEmail as a recipient if provisioned. */
      includeSenderAsRecipient: z.boolean().optional(),
      serverUrl: z.string().optional(),
      network: z.string().optional(),
      comment: z.string().optional(),
      overwrite: z.boolean().optional(),
    })
    .optional(),
});

export async function executeCompress(
  args: z.infer<typeof compressParameters>,
  sandbox: PathSandbox,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig,
  auth: AuthGuard
): Promise<ToolResult> {
  try {
    const outputPath = path.resolve(args.output);
    await sandbox.validatePath(outputPath, true);

    const overwrite = args.options?.overwrite ?? false;
    if (fs.existsSync(outputPath) && !overwrite) {
      return errorResult(
        `Output file ${outputPath} already exists. Set overwrite: true to overwrite.`
      );
    }

    const outputDir = path.dirname(outputPath);
    if (!fs.existsSync(outputDir)) {
      await fs.promises.mkdir(outputDir, { recursive: true });
    }

    const recipientEmails = args.options?.recipientEmails;
    const hasRecipientEncrypt =
      Array.isArray(recipientEmails) && recipientEmails.length > 0;

    const timestamp = args.options?.timestamp ?? false;
    const tokenize = args.options?.tokenize ?? false;

    if (timestamp && tokenize) {
      return errorResult(
        "timestamp and tokenize are mutually exclusive. Use tokenize: true for on-chain proof (META-INF/TOKEN.NZIP); it supersedes the timestamp-only path."
      );
    }

    if (hasRecipientEncrypt && (timestamp || tokenize)) {
      return errorResult(
        "recipientEmails cannot be combined with timestamp or tokenize in one compress call."
      );
    }

    if (timestamp || tokenize || hasRecipientEncrypt) {
      const preflight = checkCompressBlockchainPreflight(
        {
          timestamp,
          tokenize,
          recipientEmails: hasRecipientEncrypt,
        },
        config,
        auth
      );
      if (preflight) return errorResult(preflight);
    }

    if (hasRecipientEncrypt) {
      const accountErr = await requireAccountReady(
        "Recipient encryption (options.recipientEmails)"
      );
      if (accountErr) return errorResult(accountErr);
    }
    const useSHA256 =
      args.options?.useSHA256 ?? (timestamp || tokenize);

    if (
      timestamp &&
      !args.options?.recipientEmail &&
      !config.recipientEmail
    ) {
      return errorResult(
        "Verified recipient email required for timestamped archives. Run neozip-connect verify, reload MCP, or pass options.recipientEmail."
      );
    }

    const inputPaths = Array.isArray(args.input) ? args.input : [args.input];
    const resolvedInputs = await sandbox.validatePaths(inputPaths);

    for (const inputPath of resolvedInputs) {
      await resourceLimiter.checkFileSize(inputPath);
    }

    let enc: ReturnType<typeof resolveEncryptionOptions>;
    try {
      enc = resolveEncryptionOptions({
        password: args.options?.password,
        encryptionMethod: args.options?.encryptionMethod as
          | PasswordEncryptionMethod
          | undefined,
        encryptionStrength: args.options?.encryptionStrength,
      });
    } catch (err) {
      return errorResult(err instanceof Error ? err.message : String(err));
    }

    if (hasRecipientEncrypt && enc.password) {
      return errorResult(
        "recipientEmails and password encryption are mutually exclusive."
      );
    }

    const result = await resourceLimiter.withTimeout(async () => {
      const zip = new ZipkitNode();
      let method = args.options?.method ?? "zstd";
      if (enc.password && method === "zstd") {
        method = "deflate";
      }
      if (method === "zstd") {
        assertNativeZstdAvailable("Zstd compression");
      }
      const useZstd = method === "zstd";
      const level = args.options?.level ?? 6;

      const allFiles: string[] = [];
      for (const inputPath of resolvedInputs) {
        const stats = await fs.promises.stat(inputPath);
        if (stats.isDirectory()) {
          allFiles.push(...(await getAllFiles(inputPath)));
        } else {
          allFiles.push(inputPath);
        }
      }

      if (hasRecipientEncrypt) {
        const lookupOpts = { serverUrl: args.options?.serverUrl };
        let recipients = await resolveRecipientsFromEmails(
          recipientEmails!,
          config,
          lookupOpts
        );

        const includeSender = args.options?.includeSenderAsRecipient !== false;
        if (includeSender) {
          const senderEmail = (
            args.options?.recipientEmail ||
            config.recipientEmail ||
            ""
          ).trim();
          if (senderEmail) {
            try {
              const { identity: self } = await lookupRecipientByEmail(
                senderEmail,
                config,
                lookupOpts
              );
              if (
                !recipients.some(
                  (r) =>
                    r.publicKeyHex.toLowerCase() ===
                    self.publicKeyHex.toLowerCase()
                )
              ) {
                recipients = [self, ...recipients];
              }
            } catch {
              // Sender not provisioned on Token Service — continue with explicit recipients only
            }
          }
        }

        if (recipients.length === 0) {
          throw new Error("At least one recipient with a provisioned public key is required.");
        }

        await encryptForRecipients(
          zip as any,
          allFiles,
          outputPath,
          recipients as ResolvedIdentity[],
          {
            level,
            useSHA256,
            useZstd: false,
            zipEncryptionMethod: "neo-aes256",
          }
        );

        return {
          totalFiles: allFiles.length,
          recipientIdentities: recipients.map((r) => r.identity),
        };
      }

      await zip.createZipFromFiles(allFiles, outputPath, {
        level,
        useZstd,
        useSHA256,
        ...(enc.password
          ? {
              password: enc.password,
              encryptionMethod: enc.encryptionMethod,
            }
          : {}),
      });

      return { totalFiles: allFiles.length, recipientIdentities: undefined as string[] | undefined };
    }, "compress");

    const blockchainOptions = {
      recipientEmail: args.options?.recipientEmail,
      serverUrl: args.options?.serverUrl,
      network: args.options?.network,
    };

    let timestampResult: Awaited<ReturnType<typeof embedTimestampMetadata>> | null =
      null;
    let tokenResult: Awaited<ReturnType<typeof embedTokenMetadata>> | null = null;

    if (timestamp) {
      timestampResult = await embedTimestampMetadata(
        outputPath,
        config,
        blockchainOptions
      );
    }

    if (tokenize) {
      tokenResult = await embedTokenMetadata(
        outputPath,
        auth,
        config,
        blockchainOptions
      );
    }

    const stats = await fs.promises.stat(outputPath);
    const sizeMB = (stats.size / 1024 / 1024).toFixed(2);

    const lines: string[] = [];
    lines.push(
      `Compression completed. Created ${outputPath} containing ${result.totalFiles} files (${sizeMB} MB).`
    );
    if (useSHA256) {
      lines.push("SHA-256 merkle hashes: enabled");
    }
    if (enc.password && enc.encryptionMethod) {
      lines.push(
        `Password encryption: ${encryptionMethodDisplayName(enc.encryptionMethod)}`
      );
    }
    if (result.recipientIdentities?.length) {
      lines.push("Archive type: recipient-encrypted (META-INF/ACCESS.NZIP)");
      lines.push(`Recipients: ${result.recipientIdentities.join(", ")}`);
      lines.push(`Access metadata: ${ACCESS_NZIP_PATH}`);
    }
    if (timestampResult) {
      lines.push("Archive type: timestamped (META-INF/TS-SUBMIT.NZIP embedded)");
      lines.push(`Merkle root: ${timestampResult.merkleRoot}`);
      if (timestampResult.batchId) {
        lines.push(`Token Service batch ID: ${timestampResult.batchId}`);
      }
    }
    if (tokenResult) {
      lines.push("Archive type: tokenized (META-INF/TOKEN.NZIP embedded)");
      lines.push(`Merkle root: ${tokenResult.merkleRoot}`);
      if (tokenResult.tokenId) lines.push(`Token ID: ${tokenResult.tokenId}`);
      if (tokenResult.transactionHash) {
        lines.push(`Transaction: ${tokenResult.transactionHash}`);
      }
    }

    return successResult(lines.join("\n"));
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}

async function getAllFiles(dirPath: string): Promise<string[]> {
  const results: string[] = [];
  const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await getAllFiles(fullPath)));
    } else {
      results.push(fullPath);
    }
  }
  return results;
}
