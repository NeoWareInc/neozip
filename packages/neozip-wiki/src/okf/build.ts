/**
 * OKF concept and bundle assembly. Enrichment comes from an injected
 * `OkfAdapter` (AI) when present; otherwise the deterministic rules fallback.
 */
import {
  conceptFileNameFor,
  fallbackEnrichment,
  fallbackTags,
  normalizeOkfTags,
  renderOkfFiles,
} from "./render.js";
import type {
  BuildOkfBundleInput,
  BuildOkfDocumentInput,
  OkfBuildResult,
  OkfEnrichment,
} from "./types.js";

/** AI enrichment supplier. zipwiki implements it with its LLM providers. */
export type OkfAdapter = {
  /** Recorded in `generated.by` when enrichment succeeds. */
  generatedBy?: (input: BuildOkfBundleInput) => string;
  enrich: (input: BuildOkfBundleInput) => Promise<OkfEnrichment>;
  /** Called when enrichment fails and the rules fallback is used. */
  onError?: (file: string, err: unknown) => void;
};

export const FALLBACK_GENERATED_BY = "process:zipwiki-okf-fallback";

function ensureEnrichmentTags(
  enrichment: OkfEnrichment,
  input: BuildOkfBundleInput,
): OkfEnrichment {
  const primary = input.primaries[0];
  const tags = normalizeOkfTags(
    enrichment.tags ?? [],
    fallbackTags({
      type: enrichment.type,
      documentType: input.documentType ?? primary?.documentType,
      primaryPath: primary?.path,
    }),
  );
  return { ...enrichment, tags };
}

async function resolveEnrichment(
  input: BuildOkfBundleInput,
  adapter: OkfAdapter | undefined,
): Promise<{
  enrichment: OkfEnrichment;
  mode: "ai" | "fallback";
  generatedBy: string;
  aiError?: string;
}> {
  if (input.enrichment) {
    return {
      enrichment: ensureEnrichmentTags(input.enrichment, input),
      mode: "ai",
      generatedBy:
        input.generatedBy ?? adapter?.generatedBy?.(input) ?? FALLBACK_GENERATED_BY,
    };
  }
  if (input.useAi !== false && adapter) {
    const file = input.primaries[0]?.path ?? "document";
    try {
      const enrichment = await adapter.enrich(input);
      return {
        enrichment,
        mode: "ai",
        generatedBy:
          input.generatedBy ?? adapter.generatedBy?.(input) ?? FALLBACK_GENERATED_BY,
      };
    } catch (err) {
      if (input.requireAi === true) throw err;
      adapter.onError?.(file, err);
      const msg = err instanceof Error ? err.message : String(err);
      return {
        enrichment: fallbackEnrichment(input),
        mode: "fallback",
        generatedBy: input.generatedBy ?? FALLBACK_GENERATED_BY,
        aiError: msg.length > 240 ? `${msg.slice(0, 240)}…` : msg,
      };
    }
  }
  if (input.useAi !== false && input.requireAi === true) {
    throw new Error("AI OKF was required but no OKF adapter is configured");
  }
  return {
    enrichment: fallbackEnrichment(input),
    mode: "fallback",
    generatedBy: input.generatedBy ?? FALLBACK_GENERATED_BY,
  };
}

/**
 * Build package-level OKF files. Uses the adapter when given and `useAi` is
 * not false; otherwise (or on failure) the deterministic rules fallback.
 */
export async function buildOkfBundle(
  input: BuildOkfBundleInput,
  adapter?: OkfAdapter,
): Promise<OkfBuildResult> {
  if (input.primaries.length === 0) {
    throw new Error("buildOkfBundle requires at least one primary");
  }

  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const { enrichment, mode, generatedBy, aiError } = await resolveEnrichment(
    input,
    adapter,
  );

  const files = renderOkfFiles({
    enrichment,
    primaries: input.primaries,
    generatedBy,
    generatedAt,
    sources: input.sources,
    logAction: input.logAction,
    conceptFileName: input.conceptFileName,
    includeIndex: input.includeIndex,
  });

  return {
    files,
    mode,
    digest: enrichment.description.slice(0, 240),
    title: enrichment.title,
    conceptType: enrichment.type,
    aiError,
  };
}

/**
 * Build a single-document OKF concept from parse markdown (or filename-only
 * context when parse failed).
 * Emits frontmatter-only `{stem}.md` — body stays in the parse artifact when present.
 */
export async function buildOkfDocument(
  input: BuildOkfDocumentInput,
  adapter?: OkfAdapter,
): Promise<OkfBuildResult> {
  if (!input.sources?.length) {
    throw new Error("buildOkfDocument requires code-owned sources");
  }

  const parsedMarkdown =
    input.parsedMarkdown?.trim() ||
    [
      `# ${input.sourceName}`,
      "",
      "Parse text unavailable. Infer OKF metadata from the filename and file type only;",
      "do not invent specific clause text, page content, or unverified figures.",
      "",
    ].join("\n");

  const digest =
    input.digest?.trim() ||
    input.parsedMarkdown
      ?.split("\n")
      .map((l) => l.trim())
      .find(
        (l) =>
          l.length > 40 &&
          !l.startsWith("#") &&
          !l.startsWith("|") &&
          !l.startsWith("---") &&
          !l.startsWith("```") &&
          !l.startsWith("Parse text unavailable") &&
          !l.startsWith("Parse unavailable"),
      )
      ?.slice(0, 200) ||
    input.sourceName;

  return buildOkfBundle(
    {
      title: input.title ?? input.sourceName,
      digest,
      documentType: input.documentType,
      okfProfile: input.okfProfile,
      primaries: [
        {
          path: input.sourceName,
          documentType: input.documentType,
          digest,
          contentSha256: input.contentSha256,
        },
      ],
      parsedMarkdown,
      conceptFileName: conceptFileNameFor(input.sourceName),
      // Multi-file okf CLI writes a combined index.md after all concepts.
      includeIndex: false,
      useAi: input.useAi,
      requireAi: input.requireAi,
      enrichment: input.enrichment,
      provider: input.provider,
      model: input.model,
      generatedBy: input.generatedBy,
      generatedAt: input.generatedAt,
      sources: input.sources,
    },
    adapter,
  );
}
