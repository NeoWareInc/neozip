import * as path from "path";
import { fileURLToPath } from "url";
import { z } from "zod";
import type { PathSandbox } from "../security/sandbox.js";
import type { ResourceLimiter } from "../security/resource-limiter.js";
import type { NeoZipMcpConfig } from "../types/index.js";
import { successResult, errorResult, type ToolResult } from "../types/index.js";
import {
  WikiToolError,
  clampLimit,
  clampMaxBytes,
  formatWikiError,
  resolveWikiPackage,
  wiki,
} from "../wiki/adapter.js";

const packageArg = z
  .string()
  .optional()
  .describe("Path to a .zipwiki package. Defaults to wiki.zipwiki in a sandbox root.");

const formatArg = z
  .enum(["json", "text"])
  .optional()
  .describe("json (default) for structured output; text for human-readable output.");

const scopeArg = z
  .enum(["okf", "parsed", "okf,parsed"])
  .optional()
  .describe("Search OKF concept cards, parsed markdown, or both (default).");

interface WikiDeps {
  sandbox: PathSandbox;
  resourceLimiter: ResourceLimiter;
  config: NeoZipMcpConfig;
}

async function runWiki(
  label: string,
  deps: WikiDeps,
  operation: () => Promise<string>
): Promise<ToolResult> {
  try {
    const text = await deps.resourceLimiter.withTimeout(operation, label);
    return successResult(text);
  } catch (err) {
    return errorResult(formatWikiError(err));
  }
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

// --- wiki_open ---------------------------------------------------------------

export const wikiOpenParameters = z.object({
  package: packageArg,
  format: formatArg,
});

export function executeWikiOpen(
  args: z.infer<typeof wikiOpenParameters>,
  deps: WikiDeps
): Promise<ToolResult> {
  return runWiki("wiki_open", deps, async () => {
    const pkg = await resolveWikiPackage(args.package, deps.sandbox, deps.resourceLimiter, deps.config);
    const result = wiki.openPackage(pkg);
    if (args.format === "text") {
      return wiki.formatCatalogText(result.catalog, "neozip-mcp wiki_open");
    }
    return json(result);
  });
}

// --- wiki_search -------------------------------------------------------------

export const wikiSearchParameters = z.object({
  package: packageArg,
  query: z.string().min(1),
  in: scopeArg,
  limit: z.number().int().min(1).optional(),
  format: formatArg,
});

export function executeWikiSearch(
  args: z.infer<typeof wikiSearchParameters>,
  deps: WikiDeps
): Promise<ToolResult> {
  return runWiki("wiki_search", deps, async () => {
    const pkg = await resolveWikiPackage(args.package, deps.sandbox, deps.resourceLimiter, deps.config);
    const result = wiki.searchPackage({
      package: pkg,
      query: args.query,
      in: args.in,
      limit: clampLimit(args.limit),
    });
    if (args.format === "text") {
      return wiki.formatSearchText({
        package: result.package,
        query: result.query,
        hits: result.hits as Parameters<typeof wiki.formatSearchText>[0]["hits"],
      });
    }
    return json(result);
  });
}

// --- wiki_query --------------------------------------------------------------

export const wikiQueryParameters = z.object({
  package: packageArg,
  query: z.string().min(1),
  in: scopeArg,
  limit: z.number().int().min(1).optional(),
  readTopK: z
    .number()
    .int()
    .min(0)
    .max(10)
    .optional()
    .describe("How many top hits to read in full (default 3)."),
  maxBytes: z.number().int().min(1).optional(),
});

export function executeWikiQuery(
  args: z.infer<typeof wikiQueryParameters>,
  deps: WikiDeps
): Promise<ToolResult> {
  return runWiki("wiki_query", deps, async () => {
    const pkg = await resolveWikiPackage(args.package, deps.sandbox, deps.resourceLimiter, deps.config);
    const result = wiki.queryArchive({
      package: pkg,
      query: args.query,
      in: args.in,
      limit: clampLimit(args.limit),
      readTopK: args.readTopK,
      maxBytes: clampMaxBytes(args.maxBytes, deps.config),
    });
    return json(result);
  });
}

// --- wiki_read ---------------------------------------------------------------

export const wikiReadParameters = z.object({
  package: packageArg,
  manifest: z.boolean().optional().describe("Read META-INF/manifest.json."),
  okf: z.string().optional().describe("OKF concept card stem (e.g. 'contracts')."),
  parsed: z.string().optional().describe("Parsed document name under wiki/parsed/."),
  path: z.string().optional().describe("Any entry path inside the package."),
  offset: z.number().int().min(0).optional(),
  maxBytes: z.number().int().min(1).optional(),
  format: formatArg,
});

export function executeWikiRead(
  args: z.infer<typeof wikiReadParameters>,
  deps: WikiDeps
): Promise<ToolResult> {
  return runWiki("wiki_read", deps, async () => {
    const selectors = [args.manifest ? "manifest" : null, args.okf, args.parsed, args.path].filter(
      (v) => v != null && v !== ""
    );
    if (selectors.length !== 1) {
      throw new WikiToolError(
        "wiki_read requires exactly one of: manifest, okf, parsed, path"
      );
    }
    const pkg = await resolveWikiPackage(args.package, deps.sandbox, deps.resourceLimiter, deps.config);
    const maxBytes = clampMaxBytes(args.maxBytes, deps.config);
    let kind: string;
    let result;
    if (args.manifest) {
      kind = "manifest";
      result = wiki.readManifest({ package: pkg, maxBytes });
    } else if (args.okf) {
      kind = "okf";
      result = wiki.readOkf({ package: pkg, stem: args.okf, maxBytes, offset: args.offset });
    } else if (args.parsed) {
      kind = "parsed";
      result = wiki.readParsed({ package: pkg, name: args.parsed, maxBytes, offset: args.offset });
    } else {
      kind = "entry";
      result = wiki.readEntry({ package: pkg, path: args.path!, maxBytes, offset: args.offset });
    }
    if (args.format === "text") {
      return wiki.formatReadStdout([result]);
    }
    return json({ kind, ...result });
  });
}

// --- wiki_extract ------------------------------------------------------------

export const wikiExtractParameters = z.object({
  package: packageArg,
  dest: z.string().min(1).describe("Destination directory (must be inside the sandbox)."),
  paths: z
    .array(z.string())
    .optional()
    .describe("Entry paths to extract; omit for all entries."),
  overwrite: z.boolean().optional(),
});

export function executeWikiExtract(
  args: z.infer<typeof wikiExtractParameters>,
  deps: WikiDeps
): Promise<ToolResult> {
  return runWiki("wiki_extract", deps, async () => {
    const pkg = await resolveWikiPackage(args.package, deps.sandbox, deps.resourceLimiter, deps.config);
    const dest = await deps.sandbox.validatePath(args.dest, true);
    const result = wiki.extractEntries({
      package: pkg,
      dest,
      paths: args.paths && args.paths.length > 0 ? args.paths : undefined,
      overwrite: args.overwrite,
    });
    return json(result);
  });
}

// --- wiki_origin -------------------------------------------------------------

export const wikiOriginParameters = z.object({
  package: packageArg,
  parsed: z.string().optional().describe("Parsed document name whose original to resolve."),
  path: z.string().optional().describe("Parsed entry path or primary path."),
  fetch: z
    .boolean()
    .optional()
    .describe(
      "Download the original and verify CRC-32/SHA-256. Requires NEOZIP_MCP_WIKI_ALLOW_ORIGIN_FETCH=true."
    ),
  dest: z
    .string()
    .optional()
    .describe("With fetch: file or directory to write the verified original (inside the sandbox)."),
  overwrite: z.boolean().optional(),
});

export function executeWikiOrigin(
  args: z.infer<typeof wikiOriginParameters>,
  deps: WikiDeps
): Promise<ToolResult> {
  return runWiki("wiki_origin", deps, async () => {
    if (!args.parsed && !args.path) {
      throw new WikiToolError("wiki_origin requires `parsed` or `path`");
    }
    const pkg = await resolveWikiPackage(args.package, deps.sandbox, deps.resourceLimiter, deps.config);
    const lookup = wiki.lookupOrigin({ package: pkg, name: args.parsed, path: args.path });
    if (!args.fetch) {
      return json({ fetched: false, ...lookup });
    }
    if (!deps.config.wikiAllowOriginFetch) {
      throw new WikiToolError(
        "Origin fetch is disabled. Set NEOZIP_MCP_WIKI_ALLOW_ORIGIN_FETCH=true in the MCP server env to enable it."
      );
    }
    if (lookup.originUri?.startsWith("file:")) {
      await deps.sandbox.validatePath(fileURLToPath(lookup.originUri));
    }
    let dest = args.dest ? await deps.sandbox.validatePath(args.dest, true) : undefined;
    // fetchOrigin treats a trailing separator as "directory"; validatePath strips it.
    if (dest && /[\\/]$/.test(args.dest!)) dest += path.sep;
    const result = await wiki.fetchOrigin({
      package: pkg,
      name: args.parsed,
      path: args.path,
      dest,
      write: dest != null,
      overwrite: args.overwrite,
    });
    return json({ fetched: true, ...result });
  });
}

// --- wiki_verify -------------------------------------------------------------

export const wikiVerifyParameters = z.object({
  package: packageArg,
  format: formatArg,
});

export function executeWikiVerify(
  args: z.infer<typeof wikiVerifyParameters>,
  deps: WikiDeps
): Promise<ToolResult> {
  return runWiki("wiki_verify", deps, async () => {
    const pkg = await resolveWikiPackage(args.package, deps.sandbox, deps.resourceLimiter, deps.config);
    const result = wiki.verifyPackage(pkg);
    if (args.format === "text") {
      return wiki.formatVerifyText(result);
    }
    return json(result);
  });
}
