const TEXT_EXTENSIONS = new Set([
  ".txt", ".md", ".markdown", ".json", ".csv", ".xml", ".yaml", ".yml",
  ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs",
  ".py", ".rb", ".go", ".rs", ".java", ".kt", ".swift",
  ".c", ".h", ".cpp", ".hpp", ".cs",
  ".html", ".htm", ".css", ".scss", ".less",
  ".sh", ".bash", ".zsh", ".fish",
  ".sql", ".toml", ".ini", ".cfg", ".conf", ".env",
  ".log", ".svg",
]);

/** Extensionless benchmark text files (e.g. Calgary corpus). */
const EXTENSIONLESS_TEXT_NAMES = new Set([
  "bib", "book1", "book2", "news", "trans",
  "paper1", "paper2", "paper3", "paper4", "paper5", "paper6",
  "progc", "progl", "progp",
]);

export interface TextDetectionResult {
  isTextSafe: boolean;
  contentType: string;
  recommendedTool: "read_entry" | "extract";
}

export function detectTextSafety(
  entryPath: string,
  buffer?: Buffer
): TextDetectionResult {
  const ext = entryPath.includes(".")
    ? entryPath.slice(entryPath.lastIndexOf(".")).toLowerCase()
    : "";

  const basename = entryPath.replace(/\\/g, "/").split("/").pop() ?? entryPath;
  if (EXTENSIONLESS_TEXT_NAMES.has(basename)) {
    return { isTextSafe: true, contentType: "text/plain", recommendedTool: "read_entry" };
  }

  if (TEXT_EXTENSIONS.has(ext)) {
    const contentType =
      ext === ".json"
        ? "application/json"
        : ext === ".csv"
          ? "text/csv"
          : ext === ".md" || ext === ".markdown"
            ? "text/markdown"
            : "text/plain";
    return { isTextSafe: true, contentType, recommendedTool: "read_entry" };
  }

  if (buffer) {
    const sample = buffer.subarray(0, Math.min(buffer.length, 8192));
    const nullIndex = sample.indexOf(0);
    if (nullIndex === -1) {
      return {
        isTextSafe: true,
        contentType: "text/plain",
        recommendedTool: "read_entry",
      };
    }
  }

  return {
    isTextSafe: false,
    contentType: "application/octet-stream",
    recommendedTool: "extract",
  };
}

export function isBufferTextSafe(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, Math.min(buffer.length, 8192));
  return sample.indexOf(0) === -1;
}
