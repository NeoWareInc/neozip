import { z } from "zod";
import { minimatch } from "minimatch";
import { closeArchive, openArchive } from "../archive/open-archive.js";
import { buildEntrySummary } from "../archive/manifest.js";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const searchEntriesParameters = z.object({
  input: z.string(),
  query: z.string(),
  options: z
    .object({
      password: z.string().optional(),
      mode: z.enum(["keyword", "regex"]).optional(),
      caseSensitive: z.boolean().optional(),
    })
    .optional(),
});

export async function executeSearchEntries(
  args: z.infer<typeof searchEntriesParameters>,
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
        const { archivePath, entries } = opened;

        const mode = args.options?.mode ?? "keyword";
        const caseSensitive = args.options?.caseSensitive ?? false;
        const query = args.query;

        const matches = entries
          .filter((entry) => {
            const path = entry.fileName || entry.filename || "";
            if (entry.isDirectory) return false;

            if (mode === "regex") {
              try {
                const flags = caseSensitive ? "" : "i";
                return new RegExp(query, flags).test(path);
              } catch {
                throw new Error("Invalid regex pattern.");
              }
            }

            const pattern = caseSensitive ? query : query.toLowerCase();
            const target = caseSensitive ? path : path.toLowerCase();

            if (query.includes("*") || query.includes("?")) {
              return minimatch(target, pattern, {
                nocase: !caseSensitive,
                dot: true,
              });
            }

            return target.includes(pattern);
          })
          .map((entry) => {
            const summary = buildEntrySummary(entry);
            return {
              path: summary.path,
              uncompressedSize: summary.uncompressedSize,
              isTextSafe: summary.isTextSafe,
              contentType: summary.contentType,
            };
          });

        return JSON.stringify(
          {
            archive: archivePath,
            query,
            mode,
            matchCount: matches.length,
            matches,
          },
          null,
          2
        );
      } finally {
        await closeArchive(opened.zip);
      }
    }, "search_entries");

    return successResult(result);
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
