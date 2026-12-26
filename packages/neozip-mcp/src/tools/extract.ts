import { z } from "zod";
import * as fs from "fs";
import * as path from "path";
import { extractPrunedArchive } from "neozip-prune";
import { closeArchive, openArchive } from "../archive/open-archive.js";
import { getPruneContext, isPrunedEntry, isPruneSidecar } from "../prune/detect.js";
import { formatPruneError } from "../prune/errors.js";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const extractParameters = z.object({
  input: z.string(),
  output: z.string(),
  options: z
    .object({
      password: z.string().optional(),
      overwrite: z.boolean().optional(),
      createDirectories: z.boolean().optional(),
      preserveTimestamps: z.boolean().optional(),
    })
    .optional(),
});

export async function executeExtract(
  args: z.infer<typeof extractParameters>,
  sandbox: PathSandbox,
  resourceLimiter: ResourceLimiter,
  config: NeoZipMcpConfig
): Promise<ToolResult> {
  try {
    const outputPath = await sandbox.validatePath(args.output, true);

    const result = await resourceLimiter.withTimeout(async () => {
      const opened = await openArchive(
        args.input,
        sandbox,
        resourceLimiter,
        config,
        { password: args.options?.password }
      );
      try {
        const { zip, entries } = opened;

        const overwrite = args.options?.overwrite ?? false;
        const createDirs = args.options?.createDirectories ?? true;
        const preserveTimestamps = args.options?.preserveTimestamps ?? false;

        if (createDirs && !fs.existsSync(outputPath)) {
          await fs.promises.mkdir(outputPath, { recursive: true });
        }

        let extracted = 0;
        let skipped = 0;
        const prune = getPruneContext(zip);
        const prunedNames: string[] = [];

        for (const entry of entries) {
          if ((entry as any).isDirectory) continue;
          const name: string = (entry as any).fileName || (entry as any).filename;
          if (prune && isPruneSidecar(name)) continue;

          const entryOutputPath = path.join(outputPath, name);
          await sandbox.validatePath(entryOutputPath, true);

          const entryDir = path.dirname(entryOutputPath);
          if (!fs.existsSync(entryDir)) {
            await fs.promises.mkdir(entryDir, { recursive: true });
          }

          if (fs.existsSync(entryOutputPath) && !overwrite) {
            skipped++;
            continue;
          }

          if (prune && isPrunedEntry(entry)) {
            prunedNames.push(name);
            continue;
          }

          // File/chunked streaming extract (no in-memory archive mode).
          await zip.extractEntryToPath(entry, entryOutputPath, {
            skipHashCheck: false,
            preserveTimestamps,
          });
          extracted++;
        }

        if (prune && prunedNames.length > 0) {
          let report;
          try {
            report = await extractPrunedArchive(prune.archivePath, outputPath, {
              entries: prunedNames,
            });
          } catch (err) {
            throw new Error(formatPruneError(err));
          }
          const failures = report.entries.filter((e) => !e.ok);
          if (failures.length > 0) {
            throw new Error(
              `Integrity check failed [integrity_failed]: ${failures
                .map((f) => f.error ?? `${f.name}: failed`)
                .join("; ")}`
            );
          }
          extracted += report.entries.length;
        }

        return { extracted, skipped, total: entries.length };
      } finally {
        await closeArchive(opened.zip);
      }
    }, "extract");

    let msg = `Extraction completed. Extracted ${result.extracted} files to ${outputPath}.`;
    if (result.skipped > 0) {
      msg += ` Skipped ${result.skipped} existing files.`;
    }
    return successResult(msg);
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
