/**
 * Plug-in points. The library stores and searches text files as-is and builds
 * OKF from local rules; apps supply document parsers, AI OKF, a home directory, and
 * telemetry through these interfaces.
 */
import type { NeoZipParserUse } from "../archive/nzip.js";
import { buildOkfConcept, type OkfConceptInput, type OkfConceptResult } from "../okf/concept.js";
import type { OkfAdapter } from "../okf/build.js";
import type { OkfIndexEntry } from "../okf/render.js";
import type { UpdateIngestHooks, UpdateParsed, UpdateStageOptions } from "../access/update.js";

export type { OkfAdapter } from "../okf/build.js";
export type { HomeDirProvider } from "../access/home.js";
export { setHomeDirProvider, wikiHomeDir } from "../access/home.js";

/**
 * Turns one non-text input file (PDF, Office, image, …) into markdown
 * (LiteParse, LlamaParse, …). Text files are stored as-is and never reach it.
 * Files it does not accept are stored as plain primaries: compressed as
 * usual, listed in the manifest, but not indexed (no extract, no OKF card).
 */
export type ParserAdapter = {
  /** Engine name recorded in the manifest when `parse` does not return one. */
  name: string;
  /** Return false to store the file as a plain primary. Default: every non-text file. */
  accepts?: (abs: string) => boolean;
  parse: (abs: string, opts: UpdateStageOptions) => Promise<UpdateParsed>;
  /** Parser use recorded in the manifest. Default: `{ engine }`. */
  parserUse?: (engine: string | undefined, opts: UpdateStageOptions) => NeoZipParserUse;
};

/** Package `ai.digest` generator (AI). Default: the local rules digest. */
export type DigestAdapter = (input: {
  entries: OkfIndexEntry[];
  indexMarkdown?: string;
  useAi: boolean;
}) => Promise<string | undefined>;

export type WikiActivityEvent = {
  action: "create" | "update";
  package: string;
  documents: number;
  /** OKF cards built by an adapter (AI) versus local rules. */
  okf?: { ai: number; rules: number; skipped: number };
  warnings?: number;
};

/** Receives one event per package write. Failures are ignored. */
export type ActivityReporter = (event: WikiActivityEvent) => void | Promise<void>;

let reporter: ActivityReporter | undefined;

export function setActivityReporter(next: ActivityReporter | undefined): void {
  reporter = next;
}

/** Fire-and-forget; a reporter error never fails a pack. */
export function reportActivity(event: WikiActivityEvent): void {
  const current = reporter;
  if (!current) return;
  try {
    void Promise.resolve(current(event)).catch(() => undefined);
  } catch {
    // ignore
  }
}

export type WikiPlugins = {
  parser?: ParserAdapter;
  okf?: OkfAdapter;
  digest?: DigestAdapter;
};

/** Map plug-ins onto `updatePackage` ingest hooks. */
export function ingestHooksFromPlugins(plugins: WikiPlugins): UpdateIngestHooks {
  const { parser, okf, digest } = plugins;
  return {
    ...(parser
      ? {
          parse: async (abs: string, opts: UpdateStageOptions): Promise<UpdateParsed | null> => {
            if (parser.accepts && !parser.accepts(abs)) return null;
            const parsed = await parser.parse(abs, opts);
            return { ...parsed, parseEngine: parsed.parseEngine ?? parser.name };
          },
          ...(parser.parserUse ? { parserUse: parser.parserUse } : {}),
        }
      : {}),
    ...(okf
      ? {
          okf: (input: OkfConceptInput): Promise<OkfConceptResult> => buildOkfConcept(input, okf),
        }
      : {}),
    ...(digest ? { digest } : {}),
  };
}
