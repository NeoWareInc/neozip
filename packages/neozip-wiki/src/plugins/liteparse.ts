/**
 * Optional PDF parser backed by `@llamaindex/liteparse` (local, no network).
 * When the package is not installed, {@link liteParseAdapter} returns
 * undefined and PDFs are stored as plain primaries.
 */
import { createRequire } from "node:module";
import { extname } from "node:path";
import type { ParserAdapter } from "./index.js";

/** The slice of the LiteParse API this adapter uses. */
type LiteParseLike = {
  parse(input: string): Promise<{ text: string }>;
};

type LiteParseModule = {
  LiteParse: new (config: {
    outputFormat: "markdown";
    ocrEnabled: boolean;
    quiet: boolean;
  }) => LiteParseLike;
};

export const LITEPARSE_PACKAGE = "@llamaindex/liteparse";
export const LITEPARSE_ENGINE = "liteparse";

let loaded: LiteParseModule | null | undefined;

function loadLiteParse(): LiteParseModule | null {
  if (loaded !== undefined) return loaded;
  try {
    const mod = createRequire(__filename)(LITEPARSE_PACKAGE) as Partial<LiteParseModule>;
    loaded = typeof mod.LiteParse === "function" ? (mod as LiteParseModule) : null;
  } catch {
    loaded = null;
  }
  return loaded;
}

/** True when `@llamaindex/liteparse` can be loaded. */
export function liteParseAvailable(): boolean {
  return loadLiteParse() !== null;
}

/**
 * Parser adapter for `.pdf` inputs, or undefined when LiteParse is not
 * installed. Text layer only (no OCR); a PDF with no text layer is stored
 * without an extract.
 */
export function liteParseAdapter(): ParserAdapter | undefined {
  const mod = loadLiteParse();
  if (!mod) return undefined;
  let parser: LiteParseLike | undefined;
  return {
    name: LITEPARSE_ENGINE,
    accepts: (abs) => extname(abs).toLowerCase() === ".pdf",
    parse: async (abs) => {
      parser ??= new mod.LiteParse({ outputFormat: "markdown", ocrEnabled: false, quiet: true });
      const result = await parser.parse(abs);
      const markdown = result.text.trim();
      if (!markdown) throw new Error("LiteParse found no text layer");
      return { markdown: `${markdown}\n`, parseEngine: LITEPARSE_ENGINE };
    },
  };
}
