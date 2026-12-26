import { z } from "zod";
import { closeArchive, openArchive } from "../archive/open-archive.js";
import { grepArchiveEntries } from "../archive/grep-content.js";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const grepEntriesParameters = z.object({
  input: z.string(),
  pattern: z.string(),
  options: z
    .object({
      password: z.string().optional(),
      mode: z.enum(["keyword", "regex"]).optional(),
      caseSensitive: z.boolean().optional(),
      pathFilter: z.string().optional(),
      maxMatches: z.number().min(1).optional(),
      contextLines: z.number().min(0).optional(),
      maxSnippetChars: z.number().min(1).optional(),
    })
    .optional(),
});

export async function executeGrepEntries(
  args: z.infer<typeof grepEntriesParameters>,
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

        const grepResult = await grepArchiveEntries(archivePath, zip, entries, {
          pattern: args.pattern,
          mode: args.options?.mode ?? "keyword",
          caseSensitive: args.options?.caseSensitive ?? false,
          pathFilter: args.options?.pathFilter,
          maxMatches: Math.min(
            args.options?.maxMatches ?? config.grepMaxMatches,
            config.grepMaxMatches
          ),
          contextLines: args.options?.contextLines ?? 0,
          maxSnippetChars: Math.min(
            args.options?.maxSnippetChars ?? config.grepMaxSnippetChars,
            config.grepMaxSnippetChars
          ),
          maxFileBytes: config.grepMaxFileBytes,
        });

        return JSON.stringify(grepResult, null, 2);
      } finally {
        await closeArchive(opened.zip);
      }
    }, "grep_entries");

    return successResult(result);
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
