import { detectTextSafety, isBufferTextSafe } from "./detect-text.js";
import { readEntryBuffer } from "./read-entry-buffer.js";
import { translateContent } from "../translators/index.js";
import type { NeoZipMcpConfig, ReadEntryResult } from "../types/index.js";

export interface ReadEntryOptions {
  entryPath: string;
  offset?: number;
  maxChars?: number;
  translate?: boolean;
}

export function paginateText(
  text: string,
  offset: number,
  maxChars: number
): Pick<ReadEntryResult, "content" | "has_more" | "next_offset" | "total_characters"> {
  const totalCharacters = text.length;
  const slice = text.slice(offset, offset + maxChars);
  const nextOffset = offset + maxChars;
  const hasMore = nextOffset < totalCharacters;

  return {
    total_characters: totalCharacters,
    has_more: hasMore,
    next_offset: hasMore ? nextOffset : null,
    content: slice,
  };
}

export async function readEntryContent(
  zip: any,
  entries: any[],
  config: Pick<NeoZipMcpConfig, "defaultMaxChars" | "maxReadChars">,
  options: ReadEntryOptions
): Promise<ReadEntryResult> {
  const offset = Math.max(0, options.offset ?? 0);
  let maxChars = options.maxChars ?? config.defaultMaxChars;
  maxChars = Math.min(maxChars, config.maxReadChars);

  const { buffer } = await readEntryBuffer(zip, entries, options.entryPath);
  const detection = detectTextSafety(options.entryPath, buffer);

  if (!detection.isTextSafe && !isBufferTextSafe(buffer)) {
    throw new Error(
      `Entry is not text-safe (${detection.contentType}). Use extract for binary files.`
    );
  }

  let text = buffer.toString("utf-8");
  const shouldTranslate = options.translate !== false;

  if (shouldTranslate) {
    const translated = translateContent(options.entryPath, text, {
      maxChars: config.maxReadChars,
    });
    text = translated.content;
  }

  const paginated = paginateText(text, offset, maxChars);

  const result: ReadEntryResult = {
    file_path: options.entryPath.replace(/\\/g, "/").replace(/^\/+/, ""),
    ...paginated,
    content: paginated.content,
  };

  if (shouldTranslate) {
    const ext = options.entryPath.includes(".")
      ? options.entryPath.slice(options.entryPath.lastIndexOf(".")).toLowerCase()
      : "";
    if (ext === ".json" || ext === ".csv") {
      result.translation = {
        format: ext === ".json" ? "json" : "csv-markdown",
      };
    }
  }

  return result;
}
