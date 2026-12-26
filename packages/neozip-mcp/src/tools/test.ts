import { z } from "zod";
import { verifyPrunedArchive } from "neozip-prune";
import { closeArchive, openArchive } from "../archive/open-archive.js";
import { getPruneContext, isPrunedEntry, isPruneSidecar } from "../prune/detect.js";
import { formatPruneError } from "../prune/errors.js";
import {
  formatBlockchainVerification,
  formatBlockchainVerificationSummary,
  isMetadataEntryPath,
  verifyArchiveBlockchain,
} from "../archive/blockchain-status.js";
import {
  formatPasswordDecryptVerification,
  verifyEncryptedArchivePassword,
} from "../archive/encryption.js";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const testParameters = z.object({
  input: z.string(),
  options: z
    .object({
      password: z.string().optional(),
      /** Decrypt encrypted entries and verify the password (requires options.password). */
      verifyPassword: z.boolean().optional(),
      skipHashCheck: z.boolean().optional(),
      skipBlockchainCheck: z.boolean().optional(),
    })
    .optional(),
});

export async function executeTest(
  args: z.infer<typeof testParameters>,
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

        const skipHashCheck = args.options?.skipHashCheck ?? false;
        const skipBlockchainCheck = args.options?.skipBlockchainCheck ?? false;
        const results: { name: string; status: string }[] = [];
        let passed = 0;
        let failed = 0;

        const prune = getPruneContext(zip);
        const prunedOutcomes = new Map<string, { ok: boolean; error?: string }>();
        if (prune) {
          const names = entries
            .filter((e: any) => isPrunedEntry(e))
            .map((e: any) => String(e.fileName || e.filename));
          if (names.length > 0) {
            try {
              const report = await verifyPrunedArchive(prune.archivePath, { entries: names });
              for (const o of report.entries) prunedOutcomes.set(o.name, o);
            } catch (err) {
              const msg = formatPruneError(err);
              for (const n of names) prunedOutcomes.set(n, { ok: false, error: msg });
            }
          }
        }

        for (const entry of entries) {
          const e = entry as any;
          if (e.isDirectory) continue;
          const name = e.fileName || e.filename || "";
          if (isMetadataEntryPath(name) || (prune && isPruneSidecar(name))) {
            results.push({ name, status: "META" });
            continue;
          }
          if (prune && isPrunedEntry(e)) {
            const o = prunedOutcomes.get(name);
            if (o?.ok) {
              results.push({ name, status: "OK" });
              passed++;
            } else {
              results.push({
                name,
                status: `FAIL: integrity_failed: ${o?.error ?? "not verified"}`,
              });
              failed++;
            }
            continue;
          }
          try {
            await zip.testEntry(entry, { skipHashCheck });
            results.push({ name, status: "OK" });
            passed++;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            results.push({ name, status: `FAIL: ${msg}` });
            failed++;
          }
        }

        const lines: string[] = [];
        lines.push(`Testing: ${archivePath}`);
        if (prune) {
          lines.push(
            "Pruned archive (META-INF/PRUNE.NZIP): method 208 entries rebuilt and checked (size, CRC-32, and SHA-256 when recorded)"
          );
        }
        lines.push("");

        for (const r of results) {
          lines.push(`  ${r.status.padEnd(8)} ${r.name}`);
        }

        lines.push("");
        lines.push(
          `Result: ${passed} passed, ${failed} failed out of ${passed + failed} payload entries`
        );

        if (failed > 0) {
          lines.push("Archive integrity check: FAILED");
        } else {
          lines.push("Archive integrity check: PASSED");
        }

        if (args.options?.verifyPassword) {
          const password = args.options?.password?.trim();
          if (!password) {
            lines.push("");
            lines.push(
              "Password verification: FAILED — options.password is required when verifyPassword is true"
            );
          } else {
            const pwdResult = await verifyEncryptedArchivePassword(
              archivePath,
              zip,
              entries,
              password,
              isMetadataEntryPath
            );
            lines.push("");
            lines.push(...formatPasswordDecryptVerification(pwdResult));
          }
        }

        if (!skipBlockchainCheck) {
          const blockchain = await verifyArchiveBlockchain(zip, entries, config);
          lines.push(...formatBlockchainVerification(blockchain));

          const summary = formatBlockchainVerificationSummary(blockchain);
          if (summary) {
            lines.push("");
            lines.push(summary);
          }
        }

        return lines.join("\n");
      } finally {
        await closeArchive(opened.zip);
      }
    }, "test");

    return successResult(result);
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
