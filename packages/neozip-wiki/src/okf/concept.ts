/**
 * One OKF concept card for one source file: classify, cite code-owned
 * sources, and build the frontmatter (rules fallback or an `OkfAdapter`).
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { isOmittableDocumentSource } from "../archive/index.js";
import { classifyDocument } from "../core/classify.js";
import { buildOkfDocument, type OkfAdapter } from "./build.js";
import { resolveOkfProfile, type OkfProfile } from "./profiles.js";
import { conceptFileNameFor } from "./render.js";
import { buildZipWikiOkfSources } from "./yaml.js";

export type OkfConceptInput = {
  /** Source file on disk. Never written into the card. */
  abs: string;
  /** Zip path of the primary (e.g. `report.pdf`). */
  originalName: string;
  parsedMarkdown: string;
  /** False when no text is available; the concept is built from filename and type. */
  parseAvailable?: boolean;
  /**
   * False when the text is the primary itself (a text primary), so no
   * `parsed/{P}.md` member exists to cite. Default: `parseAvailable`.
   */
  parseStored?: boolean;
  parseFailureReason?: string;
  useAi: boolean;
  provider?: string;
  model?: string;
  /** Omittable documents with a parse are not stored as primaries. */
  omitOriginalDocuments?: boolean;
  /** Origin URI of the source, cited when the original is not stored. */
  originUri?: string;
  /** Parse directory under the AI root. Default `parsed`. */
  parsedDir?: string;
  /** Hash original bytes for OKF `contentSha256`. */
  includeSha256?: boolean;
  okfProfile?: OkfProfile;
};

export type OkfConceptResult = {
  /** Concept file name relative to the OKF root (`{stem}.md`). */
  name: string;
  markdown: string;
  mode: "ai" | "fallback";
  aiError?: string;
};

export function stubMarkdownForFailedParse(
  originalName: string,
  reason: string,
): string {
  return [
    `# ${originalName}`,
    "",
    `${originalName} is included as an input document in this package.`,
    `Text extract was unavailable (${reason}).`,
    "",
  ].join("\n");
}

function sha256FileHex(path: string): string | undefined {
  if (!existsSync(path)) return undefined;
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

export async function buildOkfConcept(
  input: OkfConceptInput,
  adapter?: OkfAdapter,
): Promise<OkfConceptResult> {
  const conceptName = conceptFileNameFor(input.originalName);
  const parseAvailable = input.parseAvailable !== false;
  const parseStored = parseAvailable && input.parseStored !== false;
  const omitOriginal =
    input.omitOriginalDocuments === true &&
    parseStored &&
    isOmittableDocumentSource(input.originalName);
  const classification = classifyDocument({
    fileName: input.originalName,
    text: input.parsedMarkdown,
  });
  const sources = buildZipWikiOkfSources({
    originalName: input.originalName,
    parseAvailable: parseStored,
    primaryInPackage: !omitOriginal,
    ...(input.originUri ? { originUri: input.originUri } : {}),
    ...(input.parsedDir ? { parsedDir: input.parsedDir } : {}),
  });
  const digest = parseAvailable
    ? undefined
    : `${input.originalName} is included as an input document in this package (text extract unavailable).`;
  const contentSha256 = input.includeSha256 ? sha256FileHex(input.abs) : undefined;

  const result = await buildOkfDocument(
    {
      sourceName: input.originalName,
      sourcePath: input.abs,
      parsedMarkdown: parseAvailable
        ? input.parsedMarkdown
        : stubMarkdownForFailedParse(
            input.originalName,
            input.parseFailureReason ?? "LiteParse/extract failed or missing",
          ),
      documentType: classification.documentType,
      okfProfile:
        input.okfProfile ?? resolveOkfProfile({ fileName: input.originalName }),
      ...(contentSha256 ? { contentSha256 } : {}),
      digest,
      useAi: input.useAi,
      requireAi: false,
      provider: input.provider,
      model: input.model,
      sources,
    },
    adapter,
  );
  const concept =
    result.files.find((f) => f.name === conceptName) ?? result.files[0];
  if (!concept) throw new Error("buildOkfDocument returned no files");
  return {
    name: conceptName,
    markdown: concept.data,
    mode: result.mode,
    ...(result.aiError ? { aiError: result.aiError } : {}),
  };
}
