/**
 * Text primaries: inputs of a known text type, stored as-is and searched
 * directly. They are never parsed, so they have no `{ai.root}/parsed/{P}.md`
 * member.
 */
import { isOmittableDocumentSource, posixBasename } from "./constants.js";

const TEXT_DOCUMENT_EXTENSIONS = new Set([
  ".txt",
  ".text",
  ".md",
  ".markdown",
  ".mdx",
  ".rst",
  ".adoc",
  ".asciidoc",
  ".org",
  ".tex",
  ".csv",
  ".tsv",
  ".json",
  ".jsonl",
  ".ndjson",
  ".geojson",
  ".yaml",
  ".yml",
  ".toml",
  ".ini",
  ".cfg",
  ".conf",
  ".properties",
  ".xml",
  ".html",
  ".htm",
  ".xhtml",
  ".svg",
  ".log",
  ".srt",
  ".vtt",
  ".ics",
  ".vcf",
  ".eml",
  ".sql",
  ".graphql",
  ".gql",
  ".css",
  ".scss",
  ".sass",
  ".less",
  ".js",
  ".mjs",
  ".cjs",
  ".jsx",
  ".ts",
  ".mts",
  ".cts",
  ".tsx",
  ".vue",
  ".svelte",
  ".py",
  ".rb",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".kts",
  ".scala",
  ".groovy",
  ".gradle",
  ".c",
  ".h",
  ".cc",
  ".cpp",
  ".cxx",
  ".hpp",
  ".hh",
  ".cs",
  ".fs",
  ".swift",
  ".m",
  ".mm",
  ".php",
  ".pl",
  ".pm",
  ".lua",
  ".r",
  ".jl",
  ".dart",
  ".ex",
  ".exs",
  ".erl",
  ".hs",
  ".clj",
  ".sh",
  ".bash",
  ".zsh",
  ".fish",
  ".ps1",
  ".bat",
  ".cmd",
  ".mk",
  ".cmake",
  ".dockerfile",
  ".tf",
  ".proto",
  ".diff",
  ".patch",
]);

const TEXT_DOCUMENT_BASENAMES = new Set([
  "readme",
  "license",
  "licence",
  "copying",
  "notice",
  "authors",
  "changelog",
  "contributing",
  "makefile",
  "dockerfile",
  "gemfile",
  "rakefile",
  "procfile",
  "vagrantfile",
]);

const TEXT_MIME_TYPES = new Set([
  "application/json",
  "application/ld+json",
  "application/x-ndjson",
  "application/xml",
  "application/xhtml+xml",
  "application/yaml",
  "application/x-yaml",
  "application/toml",
  "application/javascript",
  "application/typescript",
  "application/sql",
  "application/x-sh",
  "image/svg+xml",
]);

/** Bytes examined by {@link looksLikeText}. */
export const TEXT_SNIFF_BYTES = 64 * 1024;

/**
 * True when `name` is a text format by extension (or a well-known extensionless
 * name such as `README` or `Makefile`). Binary document formats that a parser
 * converts (PDF, Office, RTF, images) are never text primaries.
 */
export function isTextDocumentSource(name: string): boolean {
  if (isOmittableDocumentSource(name)) return false;
  const base = posixBasename(name).toLowerCase();
  const dot = base.lastIndexOf(".");
  if (dot > 0 && TEXT_DOCUMENT_EXTENSIONS.has(base.slice(dot))) return true;
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return TEXT_DOCUMENT_BASENAMES.has(base) || (dot < 0 && TEXT_DOCUMENT_BASENAMES.has(stem));
}

/** True for `text/*` and the structured-text application types (JSON, XML, YAML, …). */
export function isTextMimeType(mimeType: string | undefined): boolean {
  if (!mimeType) return false;
  const mime = mimeType.split(";")[0]!.trim().toLowerCase();
  return mime.startsWith("text/") || TEXT_MIME_TYPES.has(mime);
}

/**
 * Content check: no NUL bytes and valid UTF-8 in the first
 * {@link TEXT_SNIFF_BYTES}. Empty input is not text.
 */
export function looksLikeText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  const sample = bytes.subarray(0, TEXT_SNIFF_BYTES);
  if (sample.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(sample, {
      stream: sample.length < bytes.length,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Pack-time decision for one input: a searchable text primary (no parse) has
 * a known text name and UTF-8 bytes. A text extension on binary bytes (e.g.
 * an MPEG `.ts` stream) is not text. Unknown file types are never text: they
 * are stored as-is and left to the reader.
 */
export function isTextPrimary(name: string, bytes: Uint8Array): boolean {
  if (!isTextDocumentSource(name)) return false;
  return bytes.length === 0 || looksLikeText(bytes);
}
