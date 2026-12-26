import { minimatch } from "minimatch";
import { buildEntrySummary } from "./manifest.js";
import { isBufferTextSafe } from "./detect-text.js";
import { extractEntryToBuffer } from "./extract-entry-buffer.js";
import type { GrepMatch, GrepResult } from "../types/index.js";

export interface GrepLineOptions {
  mode: "keyword" | "regex";
  caseSensitive: boolean;
  maxSnippetChars: number;
  contextLines: number;
}

export interface GrepLineMatch {
  line: number;
  column: number;
  snippet: string;
  contextBefore?: string[];
  contextAfter?: string[];
}

export interface GrepArchiveOptions extends GrepLineOptions {
  pattern: string;
  pathFilter?: string;
  maxMatches: number;
  maxFileBytes: number;
}

function truncateSnippet(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars) + "…";
}

function lineMatches(
  line: string,
  pattern: string,
  mode: "keyword" | "regex",
  caseSensitive: boolean
): { matched: boolean; column: number } {
  if (mode === "regex") {
    const flags = caseSensitive ? "g" : "gi";
    const regex = new RegExp(pattern, flags);
    const match = regex.exec(line);
    if (!match) return { matched: false, column: 0 };
    return { matched: true, column: (match.index ?? 0) + 1 };
  }

  const haystack = caseSensitive ? line : line.toLowerCase();
  const needle = caseSensitive ? pattern : pattern.toLowerCase();
  const index = haystack.indexOf(needle);
  if (index === -1) return { matched: false, column: 0 };
  return { matched: true, column: index + 1 };
}

export function grepTextLines(
  text: string,
  pattern: string,
  options: GrepLineOptions
): GrepLineMatch[] {
  if (options.mode === "regex") {
    try {
      new RegExp(pattern, options.caseSensitive ? "g" : "gi");
    } catch {
      throw new Error("Invalid regex pattern.");
    }
  }

  const lines = text.split(/\r?\n/);
  const results: GrepLineMatch[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const { matched, column } = lineMatches(
      line,
      pattern,
      options.mode,
      options.caseSensitive
    );
    if (!matched) continue;

    const match: GrepLineMatch = {
      line: i + 1,
      column,
      snippet: truncateSnippet(line, options.maxSnippetChars),
    };

    if (options.contextLines > 0) {
      const start = Math.max(0, i - options.contextLines);
      const end = Math.min(lines.length - 1, i + options.contextLines);
      match.contextBefore = lines.slice(start, i);
      match.contextAfter = lines.slice(i + 1, end + 1);
    }

    results.push(match);
  }

  return results;
}

function entryMatchesPathFilter(
  entryPath: string,
  pathFilter: string | undefined,
  caseSensitive: boolean
): boolean {
  if (!pathFilter) return true;

  const normalizedPath = entryPath.replace(/\\/g, "/");
  const normalizedFilter = pathFilter.replace(/\\/g, "/");

  if (normalizedFilter.includes("*") || normalizedFilter.includes("?")) {
    return minimatch(normalizedPath, normalizedFilter, {
      nocase: !caseSensitive,
      dot: true,
    });
  }

  if (normalizedPath === normalizedFilter) return true;
  if (normalizedPath.startsWith(`${normalizedFilter}/`)) return true;
  return normalizedPath.startsWith(normalizedFilter);
}

export async function grepArchiveEntries(
  archivePath: string,
  zip: any,
  entries: any[],
  options: GrepArchiveOptions
): Promise<GrepResult> {
  const matches: GrepMatch[] = [];
  let filesScanned = 0;
  let filesSkipped = 0;
  let truncated = false;

  for (const entry of entries) {
    if (matches.length >= options.maxMatches) {
      truncated = true;
      break;
    }

    const entryPath = entry.fileName || entry.filename || "";
    if (entry.isDirectory) {
      filesSkipped++;
      continue;
    }

    if (!entryMatchesPathFilter(entryPath, options.pathFilter, options.caseSensitive)) {
      filesSkipped++;
      continue;
    }

    const summary = buildEntrySummary(entry);
    if (!summary.isTextSafe) {
      filesSkipped++;
      continue;
    }

    const uncompressedSize = entry.uncompressedSize || 0;
    if (uncompressedSize > options.maxFileBytes) {
      filesSkipped++;
      continue;
    }

    const buffer = await extractEntryToBuffer(zip, entry);
    if (!buffer || !Buffer.isBuffer(buffer)) {
      filesSkipped++;
      continue;
    }

    if (!isBufferTextSafe(buffer)) {
      filesSkipped++;
      continue;
    }

    filesScanned++;
    const text = buffer.toString("utf-8");
    const lineMatches = grepTextLines(text, options.pattern, options);

    for (const lm of lineMatches) {
      if (matches.length >= options.maxMatches) {
        truncated = true;
        break;
      }
      matches.push({
        path: entryPath,
        line: lm.line,
        column: lm.column,
        snippet: lm.snippet,
        ...(lm.contextBefore?.length ? { contextBefore: lm.contextBefore } : {}),
        ...(lm.contextAfter?.length ? { contextAfter: lm.contextAfter } : {}),
      });
    }
  }

  return {
    archive: archivePath,
    pattern: options.pattern,
    mode: options.mode,
    filesScanned,
    filesSkipped,
    matchCount: matches.length,
    truncated,
    matches,
  };
}
