import { z } from "zod";
import { closeArchive, openArchive } from "../archive/open-archive.js";
import { readEntryContent } from "../archive/read-entry-content.js";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";

export const readEntryParameters = z.object({
  input: z.string(),
  entryPath: z.string(),
  options: z
    .object({
      password: z.string().optional(),
    })
    .optional(),
  offset: z.number().min(0).optional(),
  maxChars: z.number().min(1).optional(),
  translate: z.boolean().optional(),
});

export async function executeReadEntry(
  args: z.infer<typeof readEntryParameters>,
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
        const { zip, entries } = opened;
        const readResult = await readEntryContent(zip, entries, config, {
          entryPath: args.entryPath,
          offset: args.offset,
          maxChars: args.maxChars,
          translate: args.translate,
        });
        return JSON.stringify(readResult, null, 2);
      } finally {
        await closeArchive(opened.zip);
      }
    }, "read_entry");

    return successResult(result);
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
